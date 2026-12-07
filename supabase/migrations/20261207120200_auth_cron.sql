-- Profiles for new auth users, guards, cron jobs (2026-12-07)

-- new auth user → profile (+ masters row). Role comes from app_metadata.role (set by Edge Function `users`).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.user_role := coalesce((new.raw_app_meta_data->>'role')::public.user_role, 'master');
begin
  insert into public.profiles (id, role, full_name, phone, email, lang)
  values (new.id, r, coalesce(new.raw_user_meta_data->>'full_name',''), new.raw_user_meta_data->>'phone', new.email,
          coalesce(new.raw_user_meta_data->>'lang','pl'))
  on conflict (id) do nothing;
  if r = 'master' then
    insert into public.masters (id) values (new.id) on conflict (id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- keep profiles.email in sync
create or replace function public.handle_user_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;
drop trigger if exists on_auth_user_email on auth.users;
create trigger on_auth_user_email after update of email on auth.users for each row execute function public.handle_user_email();

-- managers may edit masters, but not money / publication-critical fields reserved for admin
create or replace function public.masters_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.commission_pct is distinct from old.commission_pct then raise exception 'admin_only_commission'; end if;
  if new.rating_avg is distinct from old.rating_avg or new.rating_count is distinct from old.rating_count
     or new.jobs_done is distinct from old.jobs_done then raise exception 'admin_only_stats'; end if;
  return new;
end $$;
drop trigger if exists masters_guard on public.masters;
create trigger masters_guard before update on public.masters for each row execute function public.masters_guard();

-- profiles: nobody but admin changes role / activity
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.role is distinct from old.role or new.is_active is distinct from old.is_active then raise exception 'admin_only_role'; end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.profiles_guard();

-- review → rating on master
create or replace function public.reviews_rating() returns trigger
language plpgsql security definer set search_path = public as $$
declare m uuid := coalesce(new.master_id, old.master_id);
begin
  update public.masters set
    rating_avg = (select round(avg(rating)::numeric, 2) from public.reviews where master_id = m and is_published),
    rating_count = (select count(*) from public.reviews where master_id = m and is_published)
  where id = m;
  return null;
end $$;
drop trigger if exists reviews_rating on public.reviews;
create trigger reviews_rating after insert or update or delete on public.reviews for each row execute function public.reviews_rating();

-- new ticket → office notification (client mail with PIN is queued by the Edge Function, it knows the PIN)
create or replace function public.tickets_notify_office() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_office('office_new_ticket', public.ticket_mail_data(new));
  return new;
end $$;
drop trigger if exists tickets_notify_office on public.tickets;
create trigger tickets_notify_office after insert on public.tickets for each row execute function public.tickets_notify_office();

create or replace function public.applications_notify_office() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_office('office_new_application', jsonb_build_object('name', new.full_name, 'phone', new.phone, 'email', new.email, 'trades', new.trades));
  perform public.enqueue_mail(new.email, 'candidate_received', new.lang, jsonb_build_object('name', new.full_name));
  return new;
end $$;
drop trigger if exists applications_notify_office on public.applications;
create trigger applications_notify_office after insert on public.applications for each row execute function public.applications_notify_office();

-- ───────── mail dispatch: outbox insert → pg_net → Edge Function `mailer` ─────────
create or replace function public.kick_mailer() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare h record;
begin
  select * into h from private.hook where id = 1;
  if h.url is null then return; end if;
  perform net.http_post(url := h.url, headers := jsonb_build_object('Content-Type','application/json','x-hook-secret', h.secret), body := '{}'::jsonb);
end $$;

create or replace function public.outbox_kick() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.kick_mailer(); return null; end $$;
drop trigger if exists outbox_kick on public.email_outbox;
create trigger outbox_kick after insert on public.email_outbox for each statement execute function public.outbox_kick();

-- Wednesday reminder: verified masters without next week's schedule (08:00 and 18:00 Warsaw)
create or replace function public.schedule_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; nw date := public.week_start(public.today_pl()) + 7;
begin
  for r in select p.email, p.lang, p.full_name from public.masters m join public.profiles p on p.id = m.id
           where p.is_active and m.verified_at is not null
             and not exists (select 1 from public.schedules s where s.master_id = m.id and s.week_start = nw) loop
    perform public.enqueue_mail(r.email, 'master_schedule_reminder', r.lang, jsonb_build_object('name', r.full_name, 'week_start', nw));
    n := n + 1;
  end loop;
  return n;
end $$;

-- tomorrow's visits → reminder for client + master (every day 18:00 Warsaw)
create or replace function public.visit_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; t public.tickets; d date := public.today_pl() + 1; me text; ml text;
begin
  for t in select * from public.tickets where status = 'scheduled' and master_id is not null
           and (scheduled_at at time zone 'Europe/Warsaw')::date = d loop
    perform public.enqueue_mail(t.email, 'client_reminder', t.lang, public.ticket_mail_data(t));
    select email, lang into me, ml from public.profiles where id = t.master_id;
    perform public.enqueue_mail(me, 'master_reminder', ml, public.ticket_mail_data(t));
    n := n + 1;
  end loop;
  return n;
end $$;

-- housekeeping: old estimate log + cache
create or replace function public.housekeeping() returns void
language sql security definer set search_path = public as $$
  delete from public.estimate_log where at < now() - interval '30 days';
  delete from public.estimate_cache where created_at < now() - interval '60 days' and hits < 2;
  update public.email_outbox set data = data - 'pin' where status = 'sent' and sent_at < now() - interval '1 day' and data ? 'pin';
$$;

select cron.unschedule(jobname) from cron.job where jobname in ('mk-mailer','mk-schedule-am','mk-schedule-pm','mk-visit-reminders','mk-housekeeping');
-- pg_cron runs in UTC; Warsaw is UTC+1 (winter) / UTC+2 (summer) → 07:00 UTC ≈ 08:00/09:00
select cron.schedule('mk-mailer', '* * * * *', $$ select public.kick_mailer() where exists (select 1 from public.email_outbox where status = 'queued') $$);
select cron.schedule('mk-schedule-am', '0 7 * * 3', $$ select public.schedule_reminders() $$);
select cron.schedule('mk-schedule-pm', '0 17 * * 3', $$ select public.schedule_reminders() $$);
select cron.schedule('mk-visit-reminders', '0 17 * * *', $$ select public.visit_reminders() $$);
select cron.schedule('mk-housekeeping', '30 3 * * *', $$ select public.housekeeping() $$);

revoke execute on function public.kick_mailer() from public, anon, authenticated;
revoke execute on function public.schedule_reminders() from public, anon, authenticated;
revoke execute on function public.visit_reminders() from public, anon, authenticated;
revoke execute on function public.housekeeping() from public, anon, authenticated;
revoke execute on function public.enqueue_mail(text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.notify_office(text, jsonb) from public, anon, authenticated;

-- ───────── function privileges ─────────
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.public_site() to anon;
grant execute on function public.public_masters() to anon;
grant execute on function public.public_ticket_status(text, text) to anon;
grant execute on function public.public_ticket_cancel(text, text, text) to anon;
grant execute on function public.is_staff() to anon;
grant execute on function public.is_admin() to anon;
grant execute on function public.my_role() to anon;
grant execute on function public.week_start(date) to anon;
revoke execute on function public.kick_mailer() from authenticated;
revoke execute on function public.schedule_reminders() from authenticated;
revoke execute on function public.visit_reminders() from authenticated;
revoke execute on function public.housekeeping() from authenticated;
revoke execute on function public.enqueue_mail(text, text, text, jsonb) from authenticated;
revoke execute on function public.notify_office(text, jsonb) from authenticated;
revoke execute on function public.master_refresh_verification(uuid) from authenticated;
revoke execute on function public.ticket_mail_data(public.tickets) from authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
