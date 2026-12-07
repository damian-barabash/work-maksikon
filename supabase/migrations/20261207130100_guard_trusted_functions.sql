-- Fix: masters_guard / profiles_guard also blocked trusted SECURITY DEFINER functions.
-- submit_report() called by a master increments masters.jobs_done and failed with 'admin_only_stats'
-- (same for rating recalculation when a manager publishes a review).
-- The guards exist only for direct API writes (PostgREST runs them as role 'authenticated').
-- Make them SECURITY INVOKER so current_user is the role that executes the UPDATE:
--   'authenticated'/'anon'  → direct API write  → enforce
--   function owner (postgres) → inside a trusted SECURITY DEFINER function → allow

create or replace function public.masters_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.commission_pct is distinct from old.commission_pct then raise exception 'admin_only_commission'; end if;
  if new.rating_avg is distinct from old.rating_avg or new.rating_count is distinct from old.rating_count
     or new.jobs_done is distinct from old.jobs_done then raise exception 'admin_only_stats'; end if;
  return new;
end $$;

create or replace function public.profiles_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.role is distinct from old.role or new.is_active is distinct from old.is_active then raise exception 'admin_only_role'; end if;
  return new;
end $$;
