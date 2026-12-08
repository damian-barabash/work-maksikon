-- 2026-12-08 (user change)
-- 1) Owner ("główny administrator") — cannot be deleted/demoted; only the owner deletes admins and tickets.
-- 2) Exact prices: service price covers `included_min` (default 90) of work; each started overtime step
--    is billed at the service `hourly_rate` (default 100 zł/h). Dojazd up to settings.travel_fee (30, master may lower).
--    Materials trip: +materials_trip_fee (70 zł) and +materials_trip_min (70) of included time (client pays materials).
-- 3) No PIN: the client gets the number + a private link (view_token) to the order page.
-- 4) Master closes the job only with "after" photos (bucket job-photos, public) → last 10 jobs on the site.

-- ───────────────────────── 1. owner ─────────────────────────
alter table public.profiles
  add column if not exists is_owner boolean not null default false,
  add column if not exists deleted_at timestamptz;
update public.profiles set is_owner = true where email = 'dmytrii.barabash@gmail.com';
create unique index if not exists profiles_single_owner on public.profiles (is_owner) where is_owner;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from public.profiles where id = auth.uid() and is_active and role = 'admin'), false)
$$;
grant execute on function public.is_owner() to authenticated;

create or replace function public.profiles_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  -- owner protection applies to everyone (also service role / definer functions)
  if new.is_owner is distinct from old.is_owner and current_user in ('authenticated', 'anon') then raise exception 'owner_protected'; end if;
  if old.is_owner and (new.role <> 'admin' or not new.is_active or new.deleted_at is not null) then raise exception 'owner_protected'; end if;
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if auth.uid() is null then return new; end if;
  if public.is_admin() then
    -- only the owner changes another admin's role / activity
    if old.role = 'admin' and old.id <> auth.uid() and not public.is_owner()
       and (new.role is distinct from old.role or new.is_active is distinct from old.is_active) then raise exception 'owner_only'; end if;
    if new.role = 'admin' and old.role <> 'admin' and not public.is_owner() then raise exception 'owner_only'; end if;
    return new;
  end if;
  if new.role is distinct from old.role or new.is_active is distinct from old.is_active then raise exception 'admin_only_role'; end if;
  return new;
end $$;

create or replace function public.profiles_no_owner_delete() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.is_owner then raise exception 'owner_protected'; end if;
  return old;
end $$;
drop trigger if exists profiles_no_owner_delete on public.profiles;
create trigger profiles_no_owner_delete before delete on public.profiles for each row execute function public.profiles_no_owner_delete();

-- tickets: staff may read/insert/update, only the owner deletes
drop policy if exists tickets_staff on public.tickets;
drop policy if exists tickets_staff_read on public.tickets;
drop policy if exists tickets_staff_insert on public.tickets;
drop policy if exists tickets_staff_update on public.tickets;
drop policy if exists tickets_owner_delete on public.tickets;
create policy tickets_staff_read on public.tickets for select to authenticated using (public.is_staff());
create policy tickets_staff_insert on public.tickets for insert to authenticated with check (public.is_staff());
create policy tickets_staff_update on public.tickets for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy tickets_owner_delete on public.tickets for delete to authenticated using (public.is_owner());

-- ───────────────────────── 2. pricing ─────────────────────────
alter table public.services
  add column if not exists included_min int not null default 90 check (included_min between 15 and 1440),
  add column if not exists hourly_rate numeric(10,2) not null default 100 check (hourly_rate >= 0);

alter table public.settings
  add column if not exists materials_trip_fee numeric(10,2) not null default 70 check (materials_trip_fee >= 0),
  add column if not exists materials_trip_min int not null default 70 check (materials_trip_min between 0 and 600),
  add column if not exists overtime_step_min int not null default 60 check (overtime_step_min in (15, 30, 60)),
  add column if not exists default_included_min int not null default 90 check (default_included_min between 15 and 1440),
  add column if not exists default_hourly_rate numeric(10,2) not null default 100 check (default_hourly_rate >= 0);
comment on column public.settings.travel_fee is 'Maximum dojazd fee (master may charge less, never more)';
update public.settings set travel_fee = 30 where id = 1;

alter table public.tickets
  alter column pin_hash drop not null,
  add column if not exists view_token text,
  add column if not exists work_started_at timestamptz,
  add column if not exists work_finished_at timestamptz,
  add column if not exists materials_trip boolean not null default false,
  add column if not exists materials_trip_at timestamptz,
  add column if not exists travel_fee numeric(10,2),
  add column if not exists final_price numeric(10,2),
  add column if not exists price_breakdown jsonb,
  add column if not exists after_photos text[] not null default '{}';
update public.tickets set view_token = encode(extensions.gen_random_bytes(16), 'hex') where view_token is null;
alter table public.tickets alter column view_token set default encode(extensions.gen_random_bytes(16), 'hex');
alter table public.tickets alter column view_token set not null;
create unique index if not exists tickets_view_token_idx on public.tickets (view_token);

-- price of a ticket right now (or at p_finish). agreed_price (office) overrides the estimate's service price.
create or replace function public.ticket_price(t public.tickets, p_travel numeric default null, p_finish timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.settings;
  base numeric; included int; rate numeric; travel numeric; trip numeric; allowed int; worked int := 0;
  extra int; units int; overtime numeric; step int;
begin
  select * into s from public.settings where id = 1;
  base := coalesce(t.agreed_price, (t.ai_estimate->>'price')::numeric, (t.ai_estimate->>'low')::numeric, 0);
  included := coalesce((t.ai_estimate->>'included_min')::int, s.default_included_min);
  rate := coalesce((t.ai_estimate->>'hourly_rate')::numeric, s.default_hourly_rate);
  step := s.overtime_step_min;
  travel := greatest(0, least(coalesce(p_travel, t.travel_fee, s.travel_fee), s.travel_fee));
  trip := case when t.materials_trip then s.materials_trip_fee else 0 end;
  allowed := included + case when t.materials_trip then s.materials_trip_min else 0 end;
  if t.work_started_at is not null then
    worked := ceil(extract(epoch from (coalesce(p_finish, t.work_finished_at, now()) - t.work_started_at)) / 60.0)::int;
  end if;
  extra := greatest(0, worked - allowed);
  units := ceil(extra::numeric / step)::int;
  overtime := round(units * rate * step / 60.0, 2);
  return jsonb_build_object(
    'base', base, 'base_source', case when t.agreed_price is not null then 'agreed' else 'estimate' end,
    'travel', travel, 'travel_max', s.travel_fee,
    'materials_trip', t.materials_trip, 'trip', trip, 'trip_fee', s.materials_trip_fee, 'trip_min', s.materials_trip_min,
    'included_min', included, 'allowed_min', allowed, 'worked_min', worked, 'extra_min', extra,
    'overtime_step_min', step, 'overtime_units', units, 'hourly_rate', rate, 'overtime', overtime,
    'total', base + travel + trip + overtime);
end $$;
revoke execute on function public.ticket_price(public.tickets, numeric, timestamptz) from public, anon, authenticated;

-- panel helper: price preview for a ticket (staff or its master)
create or replace function public.ticket_price_preview(p_ticket uuid, p_travel numeric default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = p_ticket;
  if t.id is null then raise exception 'not_found'; end if;
  if not public.is_staff() and t.master_id is distinct from auth.uid() then raise exception 'not_your_ticket'; end if;
  if t.final_price is not null and p_travel is null then return t.price_breakdown; end if;
  return public.ticket_price(t, p_travel);
end $$;
grant execute on function public.ticket_price_preview(uuid, numeric) to authenticated;

-- ───────────────────────── 3. master job flow ─────────────────────────
-- en_route ("Wyjeżdżam") · in_progress ("Zaczynam pracę" → timer starts)
create or replace function public.master_set_status(p_ticket uuid, p_status public.ticket_status)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null or t.master_id is distinct from auth.uid() then raise exception 'not_your_ticket'; end if;
  if p_status not in ('en_route','in_progress') then raise exception 'status_not_allowed'; end if;
  if t.status in ('done','cancelled') then raise exception 'ticket_closed'; end if;
  update public.tickets set status = p_status,
    work_started_at = case when p_status = 'in_progress' then coalesce(work_started_at, now()) else work_started_at end
  where id = p_ticket;
end $$;

-- "Jadę po materiały": +materials_trip_min of included time and +materials_trip_fee (toggle until the job is closed)
create or replace function public.master_materials_trip(p_ticket uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null or t.master_id is distinct from auth.uid() then raise exception 'not_your_ticket'; end if;
  if t.status <> 'in_progress' then raise exception 'not_in_progress'; end if;
  update public.tickets set materials_trip = p_on, materials_trip_at = case when p_on then coalesce(materials_trip_at, now()) else null end
  where id = p_ticket returning * into t;
  insert into public.ticket_events (ticket_id, actor_id, kind, data) values (t.id, auth.uid(), 'materials_trip', jsonb_build_object('on', p_on));
  return public.ticket_price(t);
end $$;

-- "Zakończ pracę": stops the timer (p_undo → resume)
create or replace function public.master_finish_work(p_ticket uuid, p_undo boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null or t.master_id is distinct from auth.uid() then raise exception 'not_your_ticket'; end if;
  if t.status <> 'in_progress' then raise exception 'not_in_progress'; end if;
  update public.tickets set work_finished_at = case when p_undo then null else coalesce(work_finished_at, now()) end
  where id = p_ticket returning * into t;
  return public.ticket_price(t);
end $$;

-- closes the job: after-photos (1–10, required), dojazd (≤ max), payment method → final price, report, done
create or replace function public.master_complete(p_ticket uuid, p_travel numeric, p_method text, p_photos text[],
                                                  p_materials numeric default 0, p_note text default null, p_receipt text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.tickets; pr jsonb; total numeric; pct numeric; comp numeric; ph text; staff boolean := public.is_staff();
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null then raise exception 'not_found'; end if;
  if not staff and t.master_id is distinct from auth.uid() then raise exception 'not_your_ticket'; end if;
  if t.master_id is null then raise exception 'no_master'; end if;
  if t.status in ('done','cancelled') then raise exception 'ticket_closed'; end if;
  if p_method not in ('cash','card') then raise exception 'bad_method'; end if;
  if coalesce(cardinality(p_photos), 0) < 1 then raise exception 'photos_required'; end if;
  if cardinality(p_photos) > 10 then raise exception 'too_many_photos'; end if;
  foreach ph in array p_photos loop
    if ph not like t.master_id::text || '/' || t.id::text || '/%' then raise exception 'bad_photo_path'; end if;
  end loop;
  if p_travel is null or p_travel < 0 then raise exception 'bad_travel'; end if;
  if p_travel > (select travel_fee from public.settings where id = 1) then raise exception 'travel_too_high'; end if;

  update public.tickets set work_started_at = coalesce(work_started_at, now()), work_finished_at = coalesce(work_finished_at, now())
  where id = t.id returning * into t;
  pr := public.ticket_price(t, p_travel) || jsonb_build_object('method', p_method, 'materials_client', coalesce(p_materials, 0));
  total := (pr->>'total')::numeric;
  if total <= 0 then raise exception 'amount_required'; end if;
  pct := public.master_commission(t.master_id);
  comp := round(total * pct / 100, 2);

  insert into public.job_reports (ticket_id, master_id, cash_amount, card_amount, materials_amount, commission_pct, company_share, master_share, receipt_path, note)
  values (t.id, t.master_id, case when p_method = 'cash' then total else 0 end, case when p_method = 'card' then total else 0 end,
          0, pct, comp, total - comp, p_receipt, p_note)
  on conflict (ticket_id) do update set
    cash_amount = excluded.cash_amount, card_amount = excluded.card_amount, materials_amount = 0,
    commission_pct = excluded.commission_pct, company_share = excluded.company_share, master_share = excluded.master_share,
    receipt_path = coalesce(excluded.receipt_path, public.job_reports.receipt_path), note = excluded.note,
    corrected_by = case when staff then auth.uid() end, corrected_at = case when staff then now() end;

  update public.tickets set travel_fee = (pr->>'travel')::numeric, final_price = total, price_breakdown = pr,
    after_photos = p_photos, status = 'done'
  where id = t.id;
  update public.masters set jobs_done = jobs_done + 1 where id = t.master_id;
  insert into public.ticket_events (ticket_id, actor_id, kind, data)
    values (t.id, auth.uid(), 'report', jsonb_build_object('corrected', false));
  return pr;
end $$;
grant execute on function public.master_materials_trip(uuid, boolean) to authenticated;
grant execute on function public.master_finish_work(uuid, boolean) to authenticated;
grant execute on function public.master_complete(uuid, numeric, text, text[], numeric, text, text) to authenticated;

-- old money report stays for admin corrections only (masters must close with photos)
create or replace function public.submit_report(p_ticket uuid, p_cash numeric, p_card numeric, p_materials numeric, p_note text, p_receipt text)
returns public.job_reports language plpgsql security definer set search_path = public as $$
declare t public.tickets; pct numeric; base numeric; comp numeric; r public.job_reports;
begin
  if not public.is_admin() then raise exception 'use_master_complete'; end if;
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null then raise exception 'not_found'; end if;
  if t.master_id is null then raise exception 'no_master'; end if;
  if coalesce(p_cash,0) + coalesce(p_card,0) <= 0 then raise exception 'amount_required'; end if;
  if coalesce(p_materials,0) > coalesce(p_cash,0) + coalesce(p_card,0) then raise exception 'materials_too_high'; end if;
  pct := public.master_commission(t.master_id);
  base := coalesce(p_cash,0) + coalesce(p_card,0) - coalesce(p_materials,0);
  comp := round(base * pct / 100, 2);
  insert into public.job_reports (ticket_id, master_id, cash_amount, card_amount, materials_amount, commission_pct, company_share, master_share, receipt_path, note)
  values (p_ticket, t.master_id, coalesce(p_cash,0), coalesce(p_card,0), coalesce(p_materials,0), pct, comp,
          coalesce(p_cash,0) + coalesce(p_card,0) - comp, p_receipt, p_note)
  on conflict (ticket_id) do update set
    cash_amount = excluded.cash_amount, card_amount = excluded.card_amount, materials_amount = excluded.materials_amount,
    commission_pct = excluded.commission_pct, company_share = excluded.company_share, master_share = excluded.master_share,
    receipt_path = coalesce(excluded.receipt_path, public.job_reports.receipt_path), note = excluded.note,
    corrected_by = auth.uid(), corrected_at = now()
  returning * into r;
  insert into public.ticket_events (ticket_id, actor_id, kind, data) values (p_ticket, auth.uid(), 'report', jsonb_build_object('corrected', true));
  if t.status <> 'done' then
    update public.tickets set status = 'done', final_price = coalesce(final_price, r.total) where id = p_ticket;
    update public.masters set jobs_done = jobs_done + 1 where id = t.master_id;
  end if;
  return r;
end $$;

-- job photos: public bucket, master writes into <uid>/<ticket>/…
insert into storage.buckets (id, name, public, file_size_limit) values ('job-photos', 'job-photos', true, 10485760)
on conflict (id) do update set public = true;
drop policy if exists "job photos write" on storage.objects;
create policy "job photos write" on storage.objects for insert to authenticated
  with check (bucket_id = 'job-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()));
drop policy if exists "job photos read" on storage.objects;
create policy "job photos read" on storage.objects for select to anon, authenticated using (bucket_id = 'job-photos');
drop policy if exists "job photos delete own" on storage.objects;
create policy "job photos delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'job-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ───────────────────────── 4. client link instead of PIN ─────────────────────────
drop function if exists public.create_ticket(jsonb, text, text);
create or replace function public.create_ticket(p jsonb, p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t public.tickets; num text;
begin
  num := 'MK-' || to_char(now() at time zone 'Europe/Warsaw', 'YYMM') || '-' || lpad(nextval('public.ticket_seq')::text, 4, '0');
  insert into public.tickets (number, client_token_hash, client_active_at, status, urgent, source, lang, description, phone, email,
                              client_name, address, city_id, district, postal_code, preferred_time, trade, ai_estimate, consent_at)
  values (num, encode(digest(p_token, 'sha256'), 'hex'), now(), 'new',
          coalesce((p->>'urgent')::boolean, false), coalesce(p->>'source', 'web'),
          coalesce(p->>'lang','pl'), p->>'description', p->>'phone', lower(nullif(p->>'email','')), nullif(p->>'client_name',''),
          nullif(p->>'address',''), (select id from public.cities where slug = p->>'city'), nullif(p->>'district',''),
          nullif(p->>'postal_code',''), nullif(p->>'preferred_time',''), nullif(p->>'trade',''), p->'estimate', now())
  returning * into t;
  if t.email is not null then
    perform public.enqueue_mail(t.email, 'client_received', t.lang, public.ticket_mail_data(t));
  end if;
  return jsonb_build_object('id', t.id, 'number', t.number, 'view_token', t.view_token);
end $$;
revoke execute on function public.create_ticket(jsonb, text) from public, anon, authenticated;

drop function if exists public.staff_create_ticket(jsonb);
create or replace function public.staff_create_ticket(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb;
begin
  if not public.is_staff() then raise exception 'staff_only'; end if;
  r := public.create_ticket(p || '{"source":"phone"}', encode(gen_random_bytes(16), 'hex'));
  update public.tickets set handled_by = auth.uid(), client_active_at = null, form_completed_at = now() where id = (r->>'id')::uuid;
  return r;
end $$;
grant execute on function public.staff_create_ticket(jsonb) to authenticated;

create or replace function public.ticket_client_update(p_number text, p_token text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t public.tickets; new_email text; sent boolean := false;
begin
  select * into t from public.tickets where number = upper(trim(p_number)) for update;
  if t.id is null or t.client_token_hash is distinct from encode(digest(p_token, 'sha256'), 'hex') then
    return jsonb_build_object('error', 'denied');
  end if;
  if t.status not in ('new','contacted') or t.created_at < now() - interval '3 days' then
    return jsonb_build_object('error', 'locked');
  end if;

  new_email := lower(nullif(trim(p->>'email'), ''));
  update public.tickets set
    email = coalesce(new_email, email),
    client_name = coalesce(nullif(trim(p->>'client_name'),''), client_name),
    address = coalesce(nullif(trim(p->>'address'),''), address),
    city_id = coalesce((select id from public.cities where slug = p->>'city'), city_id),
    district = coalesce(nullif(p->>'district',''), district),
    postal_code = coalesce(nullif(p->>'postal_code',''), postal_code),
    preferred_time = coalesce(nullif(p->>'preferred_time',''), preferred_time),
    requested_at = case when p ? 'requested_at' then nullif(p->>'requested_at','')::timestamptz else requested_at end,
    preferred_master_id = case when p ? 'preferred_master_id' then nullif(p->>'preferred_master_id','')::uuid else preferred_master_id end,
    details = details || coalesce(p->'details', '{}'::jsonb),
    description = case when nullif(trim(p->>'description_more'),'') is not null
                       then t.description || E'\n\n' || trim(p->>'description_more') else description end,
    ai_estimate = coalesce(p->'estimate', ai_estimate),
    client_active_at = now(),
    client_left_at = null,
    form_completed_at = case when (p->>'complete')::boolean then now() else form_completed_at end
  where id = t.id
  returning * into t;

  -- first (or changed) e-mail → number + private link
  if new_email is not null
     and not exists (select 1 from public.email_outbox o where o.template = 'client_received' and o.to_email = new_email and o.data->>'number' = t.number) then
    perform public.enqueue_mail(new_email, 'client_received', t.lang, public.ticket_mail_data(t));
    sent := true;
  end if;

  if (p->>'complete')::boolean then
    insert into public.ticket_events (ticket_id, kind, data)
      values (t.id, 'client_form', jsonb_build_object('requested_at', t.requested_at, 'preferred_master_id', t.preferred_master_id));
  end if;
  return jsonb_build_object('ok', true, 'link_sent', sent, 'pin_sent', sent, 'email', t.email, 'view_token', t.view_token);
end $$;

-- e-mail payload: + private link token, prices, after photos
create or replace function public.ticket_mail_data(t public.tickets) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', t.id, 'number', t.number, 'token', t.view_token, 'description', t.description, 'phone', t.phone, 'email', t.email,
    'client_name', t.client_name, 'address', t.address, 'district', t.district,
    'scheduled_at', t.scheduled_at, 'requested_at', t.requested_at, 'agreed_price', t.agreed_price, 'price_note', t.price_note,
    'urgent', t.urgent, 'price', coalesce(t.agreed_price, (t.ai_estimate->>'price')::numeric, (t.ai_estimate->>'low')::numeric),
    'estimate_low', t.ai_estimate->'low', 'estimate_high', t.ai_estimate->'high', 'cancel_reason', t.cancel_reason,
    'final_price', t.final_price, 'breakdown', t.price_breakdown,
    'terms', (select jsonb_build_object('travel_max', s.travel_fee, 'trip_fee', s.materials_trip_fee, 'trip_min', s.materials_trip_min,
                     'included_min', coalesce((t.ai_estimate->>'included_min')::int, s.default_included_min),
                     'hourly_rate', coalesce((t.ai_estimate->>'hourly_rate')::numeric, s.default_hourly_rate),
                     'step_min', s.overtime_step_min) from public.settings s where s.id = 1),
    'master_id', t.master_id,
    'master_name', (select full_name from public.profiles where id = t.master_id),
    'master_phone', (select phone from public.profiles where id = t.master_id),
    'master_avatar', (select avatar_url from public.profiles where id = t.master_id),
    'master_title', (select title from public.masters where id = t.master_id)
  )
$$;
revoke execute on function public.ticket_mail_data(public.tickets) from public, anon, authenticated;

-- client order page (number + token from the e-mail link)
drop function if exists public.public_ticket_status(text, text);
drop function if exists public.public_ticket_cancel(text, text, text);
create or replace function public.public_ticket_view(p_number text, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t public.tickets; s public.settings; rv public.reviews;
begin
  select * into t from public.tickets where number = upper(trim(p_number)) and view_token = trim(p_token);
  if t.id is null then return jsonb_build_object('error', 'not_found'); end if;
  select * into s from public.settings where id = 1;
  select * into rv from public.reviews where ticket_id = t.id;
  return jsonb_build_object(
    'number', t.number, 'status', t.status, 'urgent', t.urgent, 'created_at', t.created_at, 'lang', t.lang,
    'description', t.description, 'client_name', t.client_name, 'address', t.address, 'district', t.district,
    'requested_at', t.requested_at, 'scheduled_at', t.scheduled_at,
    'items', coalesce(t.ai_estimate->'items', '[]'::jsonb), 'summary', t.ai_estimate->'summary',
    'price', coalesce(t.agreed_price, (t.ai_estimate->>'price')::numeric, (t.ai_estimate->>'low')::numeric),
    'price_source', case when t.agreed_price is not null then 'agreed' else 'estimate' end,
    'terms', jsonb_build_object('travel_max', s.travel_fee, 'trip_fee', s.materials_trip_fee, 'trip_min', s.materials_trip_min,
               'included_min', coalesce((t.ai_estimate->>'included_min')::int, s.default_included_min),
               'hourly_rate', coalesce((t.ai_estimate->>'hourly_rate')::numeric, s.default_hourly_rate),
               'step_min', s.overtime_step_min),
    'work', jsonb_build_object('started_at', t.work_started_at, 'finished_at', t.work_finished_at,
               'materials_trip', t.materials_trip, 'materials_trip_at', t.materials_trip_at),
    'live_price', case when t.status = 'in_progress' then public.ticket_price(t) end,
    'final_price', t.final_price, 'breakdown', t.price_breakdown,
    'after_photos', to_jsonb(t.after_photos),
    'master', case when t.master_id is null then null else (
      select jsonb_build_object('id', m.id, 'name', p.full_name, 'avatar', p.avatar_url, 'title', m.title, 'phone',
                                case when t.status in ('scheduled','en_route','in_progress') then p.phone end,
                                'languages', m.languages, 'rating_avg', m.rating_avg, 'rating_count', m.rating_count,
                                'jobs_done', m.jobs_done, 'public', m.is_public)
      from public.profiles p join public.masters m on m.id = p.id where p.id = t.master_id) end,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'to', e.data->>'to') order by e.at), '[]')
                from public.ticket_events e where e.ticket_id = t.id and e.kind = 'status'),
    'can_cancel', t.status in ('new','contacted','scheduled'),
    'can_review', t.status = 'done' and t.master_id is not null and rv.id is null,
    'review', case when rv.id is null then null else jsonb_build_object('rating', rv.rating, 'comment', rv.comment, 'at', rv.created_at) end
  );
end $$;

create or replace function public.public_ticket_cancel(p_number text, p_token text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where number = upper(trim(p_number)) and view_token = trim(p_token);
  if t.id is null then return jsonb_build_object('error','denied'); end if;
  if t.status not in ('new','contacted','scheduled') then return jsonb_build_object('error','too_late'); end if;
  update public.tickets set status = 'cancelled', cancel_reason = coalesce(nullif(trim(p_reason),''), 'Anulowane przez klienta') where id = t.id;
  perform public.notify_office('office_ticket_cancelled', public.ticket_mail_data(t));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.public_ticket_review(p_number text, p_token text, p_rating int, p_comment text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where number = upper(trim(p_number)) and view_token = trim(p_token);
  if t.id is null then return jsonb_build_object('error','denied'); end if;
  if t.status <> 'done' or t.master_id is null then return jsonb_build_object('error','not_done'); end if;
  if p_rating is null or p_rating not between 1 and 5 then return jsonb_build_object('error','validation'); end if;
  if exists (select 1 from public.reviews where ticket_id = t.id) then return jsonb_build_object('error','exists'); end if;
  insert into public.reviews (ticket_id, master_id, rating, comment, author_name)
  values (t.id, t.master_id, p_rating, nullif(left(trim(coalesce(p_comment,'')), 1000), ''),
          nullif(split_part(trim(coalesce(t.client_name,'')), ' ', 1), ''));
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.public_ticket_view(text, text) to anon, authenticated;
grant execute on function public.public_ticket_cancel(text, text, text) to anon, authenticated;
grant execute on function public.public_ticket_review(text, text, int, text) to anon, authenticated;

-- ───────────────────────── 5. site data ─────────────────────────
create or replace function public.public_site() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'company', s.company, 'phone', s.phone, 'email', s.email,
    'office_hours', s.office_hours, 'callback_minutes', s.callback_minutes,
    'travel_fee', s.travel_fee, 'materials_trip_fee', s.materials_trip_fee, 'materials_trip_min', s.materials_trip_min,
    'overtime_step_min', s.overtime_step_min, 'default_included_min', s.default_included_min, 'default_hourly_rate', s.default_hourly_rate,
    'cities', (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'kind',c.kind,
                 'districts',(select coalesce(jsonb_agg(jsonb_build_object('slug',d.slug,'name',d.name) order by d.sort, d.name),'[]') from public.districts d where d.city_id=c.id and d.is_active))
               order by c.sort, c.name),'[]') from public.cities c where c.is_active),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'description',c.description,'trade',c.trade,'icon',c.icon,'is_test',c.is_test,
                 'services',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'code',v.code,'name',v.name,'unit',v.unit,'price_min',v.price_min,'price_max',v.price_max,'price_from',v.price_from,
                                     'extra_note',v.extra_note,'included_min',v.included_min,'hourly_rate',v.hourly_rate) order by v.sort, v.code),'[]')
                             from public.services v where v.category_id=c.id and v.is_active))
               order by c.sort),'[]') from public.service_categories c where c.is_active)
  ) from public.settings s where s.id = 1
$$;

-- masters for the site + last 10 finished jobs with "after" photos and ratings
create or replace function public.public_masters() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'name', p.full_name, 'avatar', p.avatar_url, 'title', m.title, 'bio', m.bio,
    'trades', m.trades, 'qualifications', m.qualifications, 'experience_years', m.experience_years,
    'languages', m.languages, 'rating_avg', m.rating_avg, 'rating_count', m.rating_count, 'jobs_done', m.jobs_done,
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('rating',r.rating,'comment',r.comment,'author',r.author_name,'at',r.created_at) order by r.created_at desc),'[]')
                from (select * from public.reviews where master_id = m.id and is_published and comment is not null order by created_at desc limit 3) r),
    'jobs', (select coalesce(jsonb_agg(j.o order by j.at desc), '[]') from (
               select t.done_at as at, jsonb_build_object(
                 'at', t.done_at, 'trade', t.trade,
                 'title', coalesce(t.ai_estimate->>'summary', t.ai_estimate->'items'->0->>'name'),
                 'services', (select coalesce(jsonb_agg(i->>'name'), '[]') from jsonb_array_elements(coalesce(t.ai_estimate->'items','[]')) i),
                 'district', coalesce(t.district, c.name),
                 'photos', to_jsonb(t.after_photos),
                 'rating', r.rating, 'comment', case when r.is_published then r.comment end) as o
               from public.tickets t
               left join public.cities c on c.id = t.city_id
               left join public.reviews r on r.ticket_id = t.id and r.is_published
               where t.master_id = m.id and t.status = 'done' and cardinality(t.after_photos) > 0
               order by t.done_at desc nulls last limit 10) j)
  ) order by m.rating_avg desc nulls last, m.jobs_done desc), '[]')
  from public.masters m join public.profiles p on p.id = m.id
  where m.is_public and m.verified_at is not null and p.is_active
$$;

-- ───────────────────────── 6. cleanup of test tickets ─────────────────────────
delete from public.email_outbox where data->>'number' in (select number from public.tickets);
delete from public.reviews where ticket_id in (select id from public.tickets);
delete from public.tickets;
alter sequence public.ticket_seq restart with 1;

-- service role (Edge Functions) needs explicit execute after the revokes above
grant execute on function public.create_ticket(jsonb, text) to service_role;
grant execute on function public.ticket_price(public.tickets, numeric, timestamptz) to service_role;
grant execute on function public.ticket_mail_data(public.tickets) to service_role;
grant execute on function public.ticket_client_update(text, text, jsonb) to service_role;
