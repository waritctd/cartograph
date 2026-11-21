-- Keyed on content and model rather than on a file row, because store_analysis
-- replaces file rows on every re-run and a cache tied to them would empty itself.
create table public.ai_cache (
  org_id text not null references public.organizations (id) on delete cascade,
  key text not null check (key ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('file', 'folder', 'role')),
  model text not null,
  content text not null,
  created_at timestamptz not null default now(),
  primary key (org_id, key)
);

alter table public.ai_cache enable row level security;
revoke all on public.ai_cache from anon, authenticated;
grant select on public.ai_cache to authenticated;
create policy "read own organization rows" on public.ai_cache for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));

-- The last line of defence: structural roles belong to convention, whatever a model replies.
alter table public.file_roles add constraint file_roles_ai_not_structural
  check (source <> 'ai' or role in ('service', 'repository', 'model', 'util', 'config', 'component', 'hook'));

-- Fenced like store_analysis, so a replaced run can't label the newer graph.
create function public.store_ai_roles(p_analysis_id uuid, p_run_id uuid, p_roles jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org text;
begin
  select org_id into v_org from public.analyses
  where id = p_analysis_id and run_id = p_run_id
  for share;
  if not found then
    raise exception 'run % no longer holds analysis %', p_run_id, p_analysis_id;
  end if;

  -- A convention role always wins.
  insert into public.file_roles (org_id, analysis_id, file_id, role, units, source)
  select v_org, p_analysis_id, f.id, x.role, 1, 'ai'
  from jsonb_to_recordset(p_roles) as x(path text, role text)
  join public.files f on f.org_id = v_org and f.analysis_id = p_analysis_id and f.path = x.path
  on conflict (org_id, analysis_id, file_id) do nothing;
end;
$$;

revoke all on function public.store_ai_roles(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.store_ai_roles(uuid, uuid, jsonb) to service_role;

-- AI roles travel separately from `role`, so the rail, entry-point logic and
-- insights can only ever read what convention established.
create or replace function public.get_analysis_graph(p_analysis_id uuid)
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
      left join public.file_roles r on r.file_id = f.id and r.source = 'convention'
      where f.analysis_id = a.id
    ), '[]'::jsonb),
    'aiRoles', coalesce((
      select jsonb_object_agg(f.path, r.role)
      from public.file_roles r
      join public.files f on f.id = r.file_id
      where r.analysis_id = a.id and r.source = 'ai'
    ), '{}'::jsonb),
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
