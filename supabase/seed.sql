-- Organizations only: analyses are created by running the pipeline. Safe to re-run.
insert into public.organizations (id) values
  ('org_3MPga2Qk2rEZFnjylCtfdTf7rCo'),
  ('org_3MPiqWO0vmGhDsvOngYyDRrHQb7')
on conflict do nothing;
