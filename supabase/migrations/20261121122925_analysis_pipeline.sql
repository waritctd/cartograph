-- The seed placeholders include two analyses for one repository, which the
-- one-analysis-per-repository constraint below cannot hold. Analyses cascade.
delete from public.projects where id in (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004'
);

drop index public.analyses_project_idx;

-- commit_sha, adapter and coverage describe the stored graph, so a re-run only
-- changes them in the same transaction that replaces the files and edges.
alter table public.analyses
  add column stage text check (stage in ('fetching', 'selecting', 'parsing', 'storing')),
  add column message text,
  add column commit_sha text check (commit_sha ~ '^[0-9a-f]{40}$'),
  add column adapter text,
  add column coverage jsonb,
  add column updated_at timestamptz not null default now(),
  add constraint analyses_one_per_project unique (org_id, project_id),
  add constraint analyses_failed_says_why
    check (status <> 'failed' or (stage is not null and message is not null)),
  add constraint analyses_complete_has_result
    check (status <> 'complete' or (commit_sha is not null and adapter is not null and coverage is not null));

alter table public.files
  add column module text not null,
  add column lines integer not null check (lines >= 0),
  add column sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  add column fan_in integer not null check (fan_in >= 0),
  add column fan_out integer not null check (fan_out >= 0);

-- One row per connected pair, matching the parser's contract. Dropping kind
-- also drops the old per-kind unique and check constraints.
alter table public.edges
  drop column kind,
  add column kinds text[] not null
    check (cardinality(kinds) > 0 and kinds <@ array['import', 'reexport', 'dynamic']::text[]),
  add column type_only boolean not null,
  add constraint edges_one_per_pair unique (org_id, analysis_id, source_file_id, target_file_id);

-- One transaction: a re-run that fails while storing keeps the previous graph.
create function public.store_analysis(p_analysis_id uuid, p_commit_sha text, p_result jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org text;
  v_edges integer;
begin
  select org_id into strict v_org from public.analyses where id = p_analysis_id for update;

  delete from public.files where org_id = v_org and analysis_id = p_analysis_id;
  delete from public.insights where org_id = v_org and analysis_id = p_analysis_id;

  insert into public.files (org_id, analysis_id, path, module, lines, sha256, fan_in, fan_out)
  select v_org, p_analysis_id, f.path, f.module, f.lines, f.sha256, f."fanIn", f."fanOut"
  from jsonb_to_recordset(p_result -> 'files')
    as f(path text, module text, lines integer, sha256 text, "fanIn" integer, "fanOut" integer);

  insert into public.file_roles (org_id, analysis_id, file_id, role, source)
  select v_org, p_analysis_id, stored.id, f.role, 'convention'
  from jsonb_to_recordset(p_result -> 'files') as f(path text, role text)
  join public.files stored
    on stored.org_id = v_org and stored.analysis_id = p_analysis_id and stored.path = f.path
  where f.role is not null;

  insert into public.edges (org_id, analysis_id, source_file_id, target_file_id, kinds, type_only)
  select v_org, p_analysis_id, s.id, t.id, e.kinds, e."typeOnly"
  from jsonb_to_recordset(p_result -> 'edges')
    as e(source text, target text, kinds text[], "typeOnly" boolean)
  join public.files s on s.org_id = v_org and s.analysis_id = p_analysis_id and s.path = e.source
  join public.files t on t.org_id = v_org and t.analysis_id = p_analysis_id and t.path = e.target;

  -- A join that lost an edge would make the map quietly wrong.
  get diagnostics v_edges = row_count;
  if v_edges <> jsonb_array_length(p_result -> 'edges') then
    raise exception 'stored % of % edges', v_edges, jsonb_array_length(p_result -> 'edges');
  end if;

  update public.analyses
  set status = 'complete', stage = null, message = null, commit_sha = p_commit_sha,
      adapter = p_result ->> 'adapter', coverage = p_result -> 'coverage', updated_at = now()
  where id = p_analysis_id;
end;
$$;

revoke all on function public.store_analysis(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.store_analysis(uuid, text, jsonb) to service_role;

-- Only the fields the progress UI shows are published, never the whole row.
-- Definer because the run's role has no direct write access to realtime.messages.
create function public.publish_analysis_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'status', new.status,
      'stage', new.stage,
      'message', new.message,
      'updatedAt', new.updated_at
    ),
    'progress',
    'analysis:' || new.id::text || ':progress',
    true
  );
  return null;
end;
$$;

revoke all on function public.publish_analysis_progress() from public, anon, authenticated;

create trigger analyses_publish_progress
  after update on public.analyses
  for each row
  when (
    old.status is distinct from new.status
    or old.stage is distinct from new.stage
    or old.message is distinct from new.message
  )
  execute function public.publish_analysis_progress();

-- This policy is what declares the analysis:<uuid>:progress channel pattern.
-- The subquery runs under the analyses policy, so another organization's
-- channel finds no row. CASE guarantees the uuid cast only sees a valid topic.
-- There is no insert policy: browsers can listen but cannot publish.
create policy "subscribe to own organization analysis progress"
  on realtime.messages for select to authenticated
  using (
    extension = 'broadcast'
    and case
      when (select realtime.topic()) ~ '^analysis:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:progress$'
      then exists (
        select 1 from public.analyses a
        where a.id = split_part((select realtime.topic()), ':', 2)::uuid
      )
      else false
    end
  );
