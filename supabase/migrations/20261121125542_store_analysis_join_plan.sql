-- The files were inserted moments earlier in the same transaction, so the
-- planner has no statistics for them and picks nested loops. That cost grows
-- with files times edges and hit the statement timeout on a 5,000-file repository.
alter function public.store_analysis(uuid, text, jsonb) set enable_nestloop = off;
