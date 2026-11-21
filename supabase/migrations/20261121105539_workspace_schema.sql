-- Organizations live in Clerk. This table exists so every row can hold a real
-- foreign key and cascade; its id is the Clerk organization id.
create table public.organizations (
  id text primary key,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  repo_url text not null,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, repo_url)
);

-- Child foreign keys include org_id, so a row cannot point at a parent that
-- belongs to another organization.
create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  project_id uuid not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'complete', 'failed')),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade
);
create index analyses_org_created_idx on public.analyses (org_id, created_at desc);
create index analyses_project_idx on public.analyses (org_id, project_id);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  path text not null,
  unique (org_id, analysis_id, id),
  unique (org_id, analysis_id, path),
  foreign key (org_id, analysis_id) references public.analyses (org_id, id) on delete cascade
);

-- Both ends must be files in the same analysis.
create table public.edges (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  source_file_id uuid not null,
  target_file_id uuid not null,
  kind text not null check (kind in ('import', 're_export', 'dynamic_import', 'require')),
  unique (org_id, analysis_id, source_file_id, target_file_id, kind),
  foreign key (org_id, analysis_id, source_file_id)
    references public.files (org_id, analysis_id, id) on delete cascade,
  foreign key (org_id, analysis_id, target_file_id)
    references public.files (org_id, analysis_id, id) on delete cascade
);
create index edges_target_idx on public.edges (org_id, analysis_id, target_file_id);

-- Method and path are both required: a route that can't be fully recovered is
-- not stored.
create table public.routes (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  method text not null,
  path text not null,
  unique (org_id, analysis_id, file_id, method, path),
  foreign key (org_id, analysis_id, file_id)
    references public.files (org_id, analysis_id, id) on delete cascade
);

create table public.explanations (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  content text not null,
  created_at timestamptz not null default now(),
  unique (org_id, analysis_id, file_id),
  foreign key (org_id, analysis_id, file_id)
    references public.files (org_id, analysis_id, id) on delete cascade
);

create table public.file_roles (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_id uuid not null,
  role text not null,
  source text not null check (source in ('convention', 'ai')),
  unique (org_id, analysis_id, file_id),
  foreign key (org_id, analysis_id, file_id)
    references public.files (org_id, analysis_id, id) on delete cascade
);

create table public.insights (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  kind text not null,
  content text not null,
  created_at timestamptz not null default now(),
  foreign key (org_id, analysis_id) references public.analyses (org_id, id) on delete cascade
);
create index insights_analysis_idx on public.insights (org_id, analysis_id);

-- Explicit even though this project has an auto-enable trigger: that trigger
-- isn't in version control, so a fresh database wouldn't have it.
alter table public.organizations enable row level security;
alter table public.projects enable row level security;
alter table public.analyses enable row level security;
alter table public.files enable row level security;
alter table public.edges enable row level security;
alter table public.routes enable row level security;
alter table public.explanations enable row level security;
alter table public.file_roles enable row level security;
alter table public.insights enable row level security;

-- Supabase's default privileges grant anon and authenticated everything.
-- Nothing writes as a user yet, so signed-in users get read and anon gets nothing.
revoke all on public.organizations, public.projects, public.analyses, public.files,
  public.edges, public.routes, public.explanations, public.file_roles, public.insights
  from anon, authenticated;
grant select on public.organizations, public.projects, public.analyses, public.files,
  public.edges, public.routes, public.explanations, public.file_roles, public.insights
  to authenticated;

-- Clerk v2 session tokens carry the active organization at o.id.
create policy "read own organization" on public.organizations for select to authenticated
  using (id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.projects for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.analyses for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.files for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.edges for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.routes for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.explanations for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.file_roles for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
create policy "read own organization rows" on public.insights for select to authenticated
  using (org_id = (select auth.jwt() -> 'o' ->> 'id'));
