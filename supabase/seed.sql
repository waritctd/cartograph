-- Placeholder rows until analyses can be created for real. Safe to re-run.
-- To seed another organization, copy this block with its Clerk id and new uuids.
insert into public.organizations (id) values ('org_3MPga2Qk2rEZFnjylCtfdTf7rCo')
on conflict do nothing;

insert into public.projects (id, org_id, repo_url) values
  ('00000000-0000-4000-8000-000000000001', 'org_3MPga2Qk2rEZFnjylCtfdTf7rCo', 'https://github.com/example/seed-web'),
  ('00000000-0000-4000-8000-000000000002', 'org_3MPga2Qk2rEZFnjylCtfdTf7rCo', 'https://github.com/example/seed-api')
on conflict do nothing;

insert into public.analyses (id, org_id, project_id, status, created_at) values
  ('00000000-0000-4000-8000-000000000101', 'org_3MPga2Qk2rEZFnjylCtfdTf7rCo', '00000000-0000-4000-8000-000000000001', 'complete', '2026-11-21 09:00:00+00'),
  ('00000000-0000-4000-8000-000000000102', 'org_3MPga2Qk2rEZFnjylCtfdTf7rCo', '00000000-0000-4000-8000-000000000002', 'running', '2026-11-21 10:00:00+00'),
  ('00000000-0000-4000-8000-000000000103', 'org_3MPga2Qk2rEZFnjylCtfdTf7rCo', '00000000-0000-4000-8000-000000000002', 'failed', '2026-11-21 08:00:00+00')
on conflict do nothing;

-- Second organization, with different repositories so a switch is obvious.
insert into public.organizations (id) values ('org_3MPiqWO0vmGhDsvOngYyDRrHQb7')
on conflict do nothing;

insert into public.projects (id, org_id, repo_url) values
  ('00000000-0000-4000-8000-000000000003', 'org_3MPiqWO0vmGhDsvOngYyDRrHQb7', 'https://github.com/example/seed-docs'),
  ('00000000-0000-4000-8000-000000000004', 'org_3MPiqWO0vmGhDsvOngYyDRrHQb7', 'https://github.com/example/seed-cli')
on conflict do nothing;

insert into public.analyses (id, org_id, project_id, status, created_at) values
  ('00000000-0000-4000-8000-000000000201', 'org_3MPiqWO0vmGhDsvOngYyDRrHQb7', '00000000-0000-4000-8000-000000000003', 'complete', '2026-11-21 07:00:00+00'),
  ('00000000-0000-4000-8000-000000000202', 'org_3MPiqWO0vmGhDsvOngYyDRrHQb7', '00000000-0000-4000-8000-000000000004', 'queued', '2026-11-21 11:00:00+00')
on conflict do nothing;
