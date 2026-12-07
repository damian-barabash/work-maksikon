-- New Supabase projects don't auto-grant table privileges to API roles → explicit grants (RLS still applies)
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on public.estimate_cache, public.estimate_log, public.rate_hits from authenticated;
grant select on public.cities, public.districts, public.service_categories, public.services to anon;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on sequences to service_role;
grant execute on all functions in schema public to service_role;
