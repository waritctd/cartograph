-- rls_auto_enable is a SECURITY DEFINER event trigger function that Supabase
-- installs outside version control, so a fresh database may not have it.
-- Only the event trigger should run it, never an API caller.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
