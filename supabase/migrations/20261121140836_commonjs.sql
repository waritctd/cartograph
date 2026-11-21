-- require() becomes a fourth edge kind.
alter table public.edges drop constraint edges_kinds_check;
alter table public.edges add constraint edges_kinds_check
  check (cardinality(kinds) > 0 and kinds <@ array['import', 'reexport', 'dynamic', 'require']::text[]);

alter table public.files add column commonjs_exports text[] not null default '{}';

-- Replacing a function drops its SET clauses, so enable_nestloop is restated.
create or replace function public.store_analysis(p_analysis_id uuid, p_commit_sha text, p_result jsonb)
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
  select org_id into strict v_org from public.analyses where id = p_analysis_id for update;

  -- Routes and roles cascade from files.
  delete from public.files where org_id = v_org and analysis_id = p_analysis_id;
  delete from public.insights where org_id = v_org and analysis_id = p_analysis_id;

  insert into public.files (org_id, analysis_id, path, module, lines, sha256, fan_in, fan_out, commonjs_exports)
  select v_org, p_analysis_id, f.path, f.module, f.lines, f.sha256, f."fanIn", f."fanOut", f."commonjsExports"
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
