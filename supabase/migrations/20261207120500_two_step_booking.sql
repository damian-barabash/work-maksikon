-- Two-step booking (user change 2026-12-07):
-- step 1 (description + phone) creates the ticket immediately; step 2 page lets the client add details,
-- choose a time slot built from masters' schedules and optionally a master. While the client is active,
-- the office sees "Klient wypełnia…"; after 60 s of inactivity / leaving the page it shows "Przyjęte".

alter table public.tickets
  add column if not exists client_token_hash text,
  add column if not exists client_active_at timestamptz,
  add column if not exists client_left_at timestamptz,
  add column if not exists form_completed_at timestamptz,
  add column if not exists requested_at timestamptz,          -- slot start chosen by the client (arrival window)
  add column if not exists requested_window_min int not null default 120,
  add column if not exists preferred_master_id uuid references public.masters(id) on delete set null,
  add column if not exists details jsonb not null default '{}'; -- property, floor, parking, access, materials, invoice, contact pref, source…

-- random 6-digit PIN (crypto)
create or replace function public.random_pin() returns text language sql volatile set search_path = public, extensions as $$
  select lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0')
$$;

drop function if exists public.create_ticket(jsonb, text);
create or replace function public.create_ticket(p jsonb, p_pin text, p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t public.tickets; num text;
begin
  num := 'MK-' || to_char(now() at time zone 'Europe/Warsaw', 'YYMM') || '-' || lpad(nextval('public.ticket_seq')::text, 4, '0');
  insert into public.tickets (number, pin_hash, client_token_hash, client_active_at, status, urgent, source, lang, description, phone, email,
                              client_name, address, city_id, district, postal_code, preferred_time, trade, ai_estimate, consent_at)
  values (num, crypt(p_pin, gen_salt('bf', 8)), encode(digest(p_token, 'sha256'), 'hex'), now(), 'new',
          coalesce((p->>'urgent')::boolean, false), coalesce(p->>'source', 'web'),
          coalesce(p->>'lang','pl'), p->>'description', p->>'phone', lower(nullif(p->>'email','')), nullif(p->>'client_name',''),
          nullif(p->>'address',''), (select id from public.cities where slug = p->>'city'), nullif(p->>'district',''),
          nullif(p->>'postal_code',''), nullif(p->>'preferred_time',''), nullif(p->>'trade',''), p->'estimate', now())
  returning * into t;
  if t.email is not null then
    perform public.enqueue_mail(t.email, 'client_received', t.lang, public.ticket_mail_data(t) || jsonb_build_object('pin', p_pin));
  end if;
  return jsonb_build_object('id', t.id, 'number', t.number);
end $$;

create or replace function public.staff_create_ticket(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare pin text := public.random_pin(); r jsonb;
begin
  if not public.is_staff() then raise exception 'staff_only'; end if;
  r := public.create_ticket(p || '{"source":"phone"}', pin, encode(gen_random_bytes(16), 'hex'));
  update public.tickets set handled_by = auth.uid(), client_active_at = null, form_completed_at = now() where id = (r->>'id')::uuid;
  return r || jsonb_build_object('pin', pin);
end $$;

-- step 2: the client (identified by number + token from step 1) updates his ticket.
-- p may contain: email, client_name, address, city (slug), district, postal_code, preferred_time, requested_at,
--                preferred_master_id, details (merged), description_more, items/estimate, complete (bool)
create or replace function public.ticket_client_update(p_number text, p_token text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t public.tickets; new_email text; pin text; sent_pin boolean := false;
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

  -- first e-mail (or changed e-mail) → new PIN by mail
  if new_email is not null
     and not exists (select 1 from public.email_outbox o where o.template = 'client_received' and o.to_email = new_email and o.data->>'number' = t.number) then
    pin := public.random_pin();
    update public.tickets set pin_hash = crypt(pin, gen_salt('bf', 8)), pin_attempts = 0 where id = t.id;
    perform public.enqueue_mail(new_email, 'client_received', t.lang, public.ticket_mail_data(t) || jsonb_build_object('pin', pin));
    sent_pin := true;
  end if;

  if (p->>'complete')::boolean then
    insert into public.ticket_events (ticket_id, kind, data)
      values (t.id, 'client_form', jsonb_build_object('requested_at', t.requested_at, 'preferred_master_id', t.preferred_master_id));
  end if;
  return jsonb_build_object('ok', true, 'pin_sent', sent_pin, 'email', t.email);
end $$;

-- heartbeat / leave (cheap): keeps "Klient wypełnia…" alive
create or replace function public.ticket_client_ping(p_number text, p_token text, p_left boolean)
returns void language sql security definer set search_path = public, extensions as $$
  update public.tickets set
    client_active_at = case when p_left then client_active_at else now() end,
    client_left_at = case when p_left then now() else null end
  where number = upper(trim(p_number)) and client_token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and status in ('new','contacted') and form_completed_at is null
$$;

-- available arrival windows from verified masters' schedules minus booked visits
-- returns {days:[{date, slots:[{start, end, masters:[uuid]}]}], masters:[…public info…]}
create or replace function public.available_slots(p_trade text, p_days int default 14, p_window_min int default 120, p_lead_min int default 120)
returns jsonb language sql stable security definer set search_path = public as $$
with m as (
  select ms.id, ms.trades, ms.languages, ms.title, ms.rating_avg, ms.rating_count, ms.jobs_done, ms.is_public, p.full_name, p.avatar_url
  from public.masters ms join public.profiles p on p.id = ms.id
  where ms.verified_at is not null and p.is_active
    and (p_trade is null or p_trade = '' or p_trade = any(ms.trades) or cardinality(ms.trades) = 0)
),
days as (
  select s.master_id, (s.week_start + (k.idx - 1))::date as d, iv
  from public.schedules s
  join m on m.id = s.master_id
  cross join lateral (values (1,'mon'),(2,'tue'),(3,'wed'),(4,'thu'),(5,'fri'),(6,'sat'),(7,'sun')) k(idx, key)
  cross join lateral jsonb_array_elements(coalesce(s.days->k.key, '[]'::jsonb)) iv
  where s.week_start between public.week_start(public.today_pl()) and public.today_pl() + p_days
),
win as (
  select d.master_id, d.d,
         ((d.d + (h || ' hours')::interval) at time zone 'Europe/Warsaw') as st
  from days d
  cross join lateral generate_series(
      extract(hour from (d.iv->>'from')::time)::int + case when extract(minute from (d.iv->>'from')::time) > 0 then 1 else 0 end,
      extract(hour from (d.iv->>'to')::time)::int - ceil(p_window_min / 60.0)::int) h
  where d.d between public.today_pl() and public.today_pl() + p_days
),
free as (
  select w.* from win w
  where w.st >= now() + (p_lead_min || ' minutes')::interval
    and not exists (
      select 1 from public.tickets t
      where t.status in ('scheduled','en_route','in_progress')
        and t.master_id = w.master_id
        and tstzrange(t.scheduled_at, t.scheduled_at + (t.duration_min || ' minutes')::interval)
            && tstzrange(w.st, w.st + (p_window_min || ' minutes')::interval))
    and not exists (
      select 1 from public.tickets t
      where t.status in ('new','contacted') and t.preferred_master_id = w.master_id and t.requested_at = w.st
        and t.created_at > now() - interval '2 days')
),
slots as (
  select d, st, array_agg(distinct master_id) ms from free group by d, st
)
select jsonb_build_object(
  'window_min', p_window_min,
  'days', coalesce((select jsonb_agg(jsonb_build_object('date', dd.d, 'slots', dd.sl) order by dd.d) from (
            select d, jsonb_agg(jsonb_build_object('start', st, 'end', st + (p_window_min || ' minutes')::interval, 'masters', to_jsonb(ms)) order by st) sl
            from slots group by d) dd), '[]'::jsonb),
  'masters', coalesce((select jsonb_agg(jsonb_build_object(
              'id', m.id, 'public', m.is_public,
              'name', case when m.is_public then m.full_name else null end,
              'avatar', case when m.is_public then m.avatar_url else null end,
              'title', case when m.is_public then m.title else null end,
              'languages', m.languages, 'trades', m.trades,
              'rating_avg', m.rating_avg, 'rating_count', m.rating_count, 'jobs_done', m.jobs_done)
            order by m.rating_avg desc nulls last) from m where exists (select 1 from free f where f.master_id = m.id)), '[]'::jsonb)
)
$$;

-- ticket_mail_data: add id + cancel reason + requested slot
create or replace function public.ticket_mail_data(t public.tickets) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', t.id, 'number', t.number, 'description', t.description, 'phone', t.phone, 'email', t.email,
    'client_name', t.client_name, 'address', t.address, 'district', t.district,
    'scheduled_at', t.scheduled_at, 'requested_at', t.requested_at, 'agreed_price', t.agreed_price, 'price_note', t.price_note,
    'urgent', t.urgent, 'estimate_low', t.ai_estimate->'low', 'estimate_high', t.ai_estimate->'high', 'cancel_reason', t.cancel_reason,
    'master_name', (select full_name from public.profiles where id = t.master_id),
    'master_phone', (select phone from public.profiles where id = t.master_id),
    'master_avatar', (select avatar_url from public.profiles where id = t.master_id),
    'master_title', (select title from public.masters where id = t.master_id)
  )
$$;

revoke execute on function public.create_ticket(jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.ticket_client_update(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.ticket_client_ping(text, text, boolean) from public, anon, authenticated;
revoke execute on function public.available_slots(text, int, int, int) from public, anon;
revoke execute on function public.random_pin() from public, anon, authenticated;
revoke execute on function public.ticket_mail_data(public.tickets) from public, anon, authenticated;
grant execute on function public.available_slots(text, int, int, int) to authenticated; -- panel can reuse it
