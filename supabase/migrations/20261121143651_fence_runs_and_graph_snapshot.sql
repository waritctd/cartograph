-- Each claim writes a new token. A paused run that lost its claim can no longer
-- change progress or replace the graph of the run that took over.
alter table public.analyses add column run_id uuid;

drop function public.store_analysis(uuid, text, jsonb);

create function public.store_analysis(p_analysis_id uuid, p_run_id uuid, p_commit_sha text, p_result jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
set enable_nestloop = off
as $$
declare
  v_org text;
  v_edges integer;
  v_routes integer;
begin
  -- The lock re-checks run_id after waiting, so a takeover that commits first wins.
  select org_id into v_org from public.analyses
  where id = p_analysis_id and run_id = p_run_id
  for update;
  if not found then
    raise exception 'run % no longer holds analysis %', p_run_id, p_analysis_id;
  end if;

  -- Routes and roles cascade from files.
  delete from public.files where org_id = v_org and analysis_id = p_analysis_id;
  delete from public.insights where org_id = v_org and analysis_id = p_analysis_id;

  insert into public.files (org_id, analysis_id, path, module, lines, sha256, fan_in, fan_out, commonjs_exports)
  select v_org, p_analysis_id, f.path, f.module, f.lines, f.sha256, f."fanIn", f."fanOut",
    coalesce(f."commonjsExports", '{}')
  from jsonb_to_recordset(p_result -> 'files')
    as f(path text, module text, lines integer, sha256 text, "fanIn" integer, "fanOut" integer, "commonjsExports" text[]);

  insert into public.file_roles (org_id, analysis_id, file_id, role, units, source)
  select v_org, p_analysis_id, stored.id, f.role, f."roleUnits", 'convention'
  from jsonb_to_recordset(p_result -> 'files') as f(path text, role text, "roleUnits" integer)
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

  insert into public.routes (org_id, analysis_id, file_id, method, path)
  select v_org, p_analysis_id, stored.id, r.method, r.path
  from jsonb_to_recordset(p_result -> 'routes') as r(method text, path text, file text)
  join public.files stored
    on stored.org_id = v_org and stored.analysis_id = p_analysis_id and stored.path = r.file;

  get diagnostics v_routes = row_count;
  if v_routes <> jsonb_array_length(p_result -> 'routes') then
    raise exception 'stored % of % routes', v_routes, jsonb_array_length(p_result -> 'routes');
  end if;

  update public.analyses
  set status = 'complete', stage = null, message = null, commit_sha = p_commit_sha,
      adapter = p_result ->> 'adapter', coverage = p_result -> 'coverage', updated_at = now()
  where id = p_analysis_id;
end;
$$;

revoke all on function public.store_analysis(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.store_analysis(uuid, uuid, text, jsonb) to service_role;

-- One statement reads one snapshot, so a re-run committing mid-read can't mix
-- two graphs. Invoker, so the table policies still decide which rows come back.
create function public.get_analysis_graph(p_analysis_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'version', 1,
    'adapter', a.adapter,
    'coverage', a.coverage,
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'path', f.path,
        'module', f.module,
        'lines', f.lines,
        'sha256', f.sha256,
        'fanIn', f.fan_in,
        'fanOut', f.fan_out,
        'role', r.role,
        'roleUnits', coalesce(r.units, 0),
        'commonjsExports', to_jsonb(f.commonjs_exports)
      ))
      from public.files f
      left join public.file_roles r on r.file_id = f.id
      where f.analysis_id = a.id
    ), '[]'::jsonb),
    'edges', coalesce((
      select jsonb_agg(jsonb_build_object(
        'source', s.path,
        'target', t.path,
        'kinds', to_jsonb(e.kinds),
        'typeOnly', e.type_only
      ))
      from public.edges e
      join public.files s on s.id = e.source_file_id
      join public.files t on t.id = e.target_file_id
      where e.analysis_id = a.id
    ), '[]'::jsonb),
    'routes', coalesce((
      select jsonb_agg(jsonb_build_object('method', ro.method, 'path', ro.path, 'file', f.path))
      from public.routes ro
      join public.files f on f.id = ro.file_id
      where ro.analysis_id = a.id
    ), '[]'::jsonb)
  )
  from public.analyses a
  where a.id = p_analysis_id;
$$;

revoke all on function public.get_analysis_graph(uuid) from public, anon;
grant execute on function public.get_analysis_graph(uuid) to authenticated, service_role;
