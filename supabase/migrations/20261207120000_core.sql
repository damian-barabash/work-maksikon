-- Maksikon — core schema (2026-12-07)
-- Roles: admin / manager / master. Public site never writes tables directly:
-- tickets, applications and estimates go through the Edge Function `api`.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ───────────────────────── enums ─────────────────────────
do $$ begin
  create type public.user_role as enum ('admin','manager','master');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.ticket_status as enum ('new','contacted','scheduled','en_route','in_progress','done','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.contract_status as enum ('missing','pending','approved','rejected');
exception when duplicate_object then null; end $$;

-- ───────────────────────── settings (singleton) ─────────────────────────
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  company jsonb not null default jsonb_build_object(
    'name','Maksym Yehorov Maksikon',
    'street','ul. Zamiany 18 lok. 46',
    'postal','02-786', 'city','Warszawa',
    'nip','9512594289', 'regon','528375783'),
  phone text,                       -- public phone (null until set)
  email text,                       -- public e-mail
  office_hours jsonb not null default '{"mon":["08:00","20:00"],"tue":["08:00","20:00"],"wed":["08:00","20:00"],"thu":["08:00","20:00"],"fri":["08:00","20:00"],"sat":["09:00","16:00"],"sun":null}',
  callback_minutes int not null default 15,
  default_commission_pct numeric(5,2) not null default 25 check (default_commission_pct between 0 and 100),
  travel_fee numeric(10,2) not null default 50,          -- dojazd included in estimates
  estimate_spread_pct numeric(5,2) not null default 35, -- "od X" → X … X*(1+spread)
  ai_enabled boolean not null default true,
  ai_daily_limit int not null default 1500,              -- max AI calls per day (budget guard)
  ai_ip_hourly_limit int not null default 20,
  contract_template_path text,                           -- storage: contracts/template/...
  notify_emails text[] not null default '{}',            -- office notifications
  site_url text not null default 'https://maksikon.pl',
  panel_url text not null default 'https://work.maksikon.pl',
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict do nothing;

-- ───────────────────────── geography ─────────────────────────
create table if not exists public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  kind text not null default 'city' check (kind in ('city','suburb')),
  is_active boolean not null default true,
  sort int not null default 0
);
create table if not exists public.districts (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities(id) on delete cascade,
  slug text not null,
  name text not null,
  is_active boolean not null default true,
  sort int not null default 0,
  unique (city_id, slug)
);

-- ───────────────────────── catalogue ─────────────────────────
create table if not exists public.service_categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name jsonb not null,          -- {pl,en,ru}
  description jsonb not null default '{}',
  trade text not null default 'zlota-raczka' check (trade in ('elektryk','hydraulik','zlota-raczka','remont')),
  icon text,
  sort int not null default 0,
  is_active boolean not null default true,
  is_test boolean not null default false
);
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  code int unique,                       -- № from owner's price list
  category_id uuid not null references public.service_categories(id) on delete cascade,
  name jsonb not null,                   -- {pl,en,ru}
  unit text not null default 'usluga' check (unit in ('usluga','szt','mb','m2','godz','punkt','wycena')),
  price_min numeric(10,2),               -- null → wycena indywidualna
  price_max numeric(10,2),               -- optional explicit upper bound
  price_from boolean not null default true,  -- "od X"
  extra_note jsonb not null default '{}',    -- e.g. "+ koszt części"
  market_price text,
  source text,
  recommendation text,
  owner_price text,
  confirmed boolean not null default false,  -- price confirmed by owner
  keywords text not null default '',         -- synonyms helping AI
  sort int not null default 0,
  is_active boolean not null default true,
  is_test boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists services_category_idx on public.services(category_id);

-- ───────────────────────── people ─────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'master',
  full_name text not null default '',
  phone text,
  email text,
  avatar_url text,
  is_active boolean not null default true,
  lang text not null default 'pl',
  created_at timestamptz not null default now()
);

create table if not exists public.masters (
  id uuid primary key references public.profiles(id) on delete cascade,
  title jsonb not null default '{}',            -- e.g. {"pl":"Elektryk SEP"}
  bio jsonb not null default '{}',
  trades text[] not null default '{}',          -- elektryk / hydraulik / zlota-raczka / remont
  category_ids uuid[] not null default '{}',
  qualifications text[] not null default '{}',  -- "SEP E do 1 kV", ...
  experience_years int,
  languages text[] not null default '{pl}',
  district_ids uuid[] not null default '{}',
  employment text check (employment in ('b2b','zlecenie')),
  commission_pct numeric(5,2) check (commission_pct between 0 and 100), -- null → default
  is_public boolean not null default false,
  contract_status public.contract_status not null default 'missing',
  contract_path text,
  contract_reject_reason text,
  contract_reviewed_by uuid references public.profiles(id),
  contract_reviewed_at timestamptz,
  first_schedule_at timestamptz,
  photo_at timestamptz,
  verified_at timestamptz,
  rating_avg numeric(3,2),
  rating_count int not null default 0,
  jobs_done int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null references public.masters(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  days jsonb not null,           -- {"mon":[{"from":"08:00","to":"16:00"}], ... "sun":[]}
  note text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (master_id, week_start)
);

-- ───────────────────────── tickets ─────────────────────────
create sequence if not exists public.ticket_seq;

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  number text unique not null,
  pin_hash text not null,
  pin_attempts int not null default 0,
  status public.ticket_status not null default 'new',
  urgent boolean not null default false,
  source text not null default 'web' check (source in ('web','phone','panel')),
  lang text not null default 'pl',
  description text not null,
  phone text not null,
  email text,
  client_name text,
  address text,
  city_id uuid references public.cities(id),
  district text,
  postal_code text,
  preferred_time text,
  photos text[] not null default '{}',      -- storage paths in ticket-photos
  trade text,
  ai_estimate jsonb,                         -- {items:[{service_id,code,name,qty,unit}],low,high,urgent,trade,summary}
  agreed_price numeric(10,2),
  price_note text,
  master_id uuid references public.masters(id),
  scheduled_at timestamptz,
  duration_min int not null default 90,
  office_note text,
  cancel_reason text,
  handled_by uuid references public.profiles(id),
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists tickets_status_idx on public.tickets(status);
create index if not exists tickets_master_idx on public.tickets(master_id, scheduled_at);
create index if not exists tickets_created_idx on public.tickets(created_at desc);

create table if not exists public.ticket_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid references public.profiles(id),
  kind text not null,          -- created / status / assigned / price / note / report / ...
  data jsonb not null default '{}'
);
create index if not exists ticket_events_ticket_idx on public.ticket_events(ticket_id, at);

-- report written by master after the job (money)
create table if not exists public.job_reports (
  ticket_id uuid primary key references public.tickets(id) on delete cascade,
  master_id uuid not null references public.masters(id),
  cash_amount numeric(10,2) not null default 0 check (cash_amount >= 0),
  card_amount numeric(10,2) not null default 0 check (card_amount >= 0),
  materials_amount numeric(10,2) not null default 0 check (materials_amount >= 0),
  total numeric(10,2) generated always as (cash_amount + card_amount) stored,
  commission_pct numeric(5,2) not null,
  company_share numeric(10,2) not null,   -- (total - materials) * pct
  master_share numeric(10,2) not null,    -- total - company_share (materials returned to master)
  receipt_path text,
  note text,
  created_at timestamptz not null default now(),
  corrected_by uuid references public.profiles(id),
  corrected_at timestamptz
);
create index if not exists job_reports_master_idx on public.job_reports(master_id, created_at);

-- money moving between master and company
-- handover: master gives company cash  → master balance +amount
-- payout:   company pays master        → master balance −amount
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null references public.masters(id) on delete cascade,
  kind text not null check (kind in ('handover','payout','correction')),
  amount numeric(10,2) not null check (amount <> 0),
  method text check (method in ('cash','transfer')),
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists settlements_master_idx on public.settlements(master_id, created_at);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid unique references public.tickets(id) on delete set null,
  master_id uuid not null references public.masters(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  author_name text,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

-- recruitment (form on the site)
create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text not null,
  email text not null,
  city text,
  districts text[] not null default '{}',
  trades text[] not null default '{}',
  services text[] not null default '{}',
  experience_years int,
  qualifications text[] not null default '{}',
  employment text[] not null default '{}',
  has_car boolean,
  has_tools boolean,
  work_status text,
  languages text[] not null default '{}',
  hours_per_week text,
  start_date text,
  about text,
  files text[] not null default '{}',
  lang text not null default 'pl',
  status text not null default 'new' check (status in ('new','contacted','interview','hired','rejected')),
  office_note text,
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- outgoing mail queue (Resend)
create table if not exists public.email_outbox (
  id bigint generated always as identity primary key,
  to_email text not null,
  template text not null,
  lang text not null default 'pl',
  data jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  attempts int not null default 0,
  error text,
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists email_outbox_status_idx on public.email_outbox(status, created_at);

-- AI estimate cache + rate limit log
create table if not exists public.estimate_cache (
  hash text primary key,
  input text not null,
  result jsonb not null,
  hits int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.estimate_log (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  cached boolean not null default false,
  input_tokens int, output_tokens int, cache_read_tokens int,
  at timestamptz not null default now()
);
create index if not exists estimate_log_ip_idx on public.estimate_log(ip_hash, at);

-- private config for pg_net hooks (not exposed through API)
create schema if not exists private;
create table if not exists private.hook (
  id int primary key default 1 check (id = 1),
  url text not null,
  secret text not null
);
revoke all on schema private from anon, authenticated;

-- ───────────────────────── helpers ─────────────────────────
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin','manager') from public.profiles where id = auth.uid() and is_active), false)
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid() and is_active), false)
$$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists tickets_touch on public.tickets;
create trigger tickets_touch before update on public.tickets for each row execute function public.touch_updated_at();
drop trigger if exists services_touch on public.services;
create trigger services_touch before update on public.services for each row execute function public.touch_updated_at();
drop trigger if exists schedules_touch on public.schedules;
create trigger schedules_touch before update on public.schedules for each row execute function public.touch_updated_at();
drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();

-- Monday of the week (Europe/Warsaw)
create or replace function public.week_start(d date) returns date language sql immutable as $$
  select d - (extract(isodow from d)::int - 1)
$$;
create or replace function public.today_pl() returns date language sql stable as $$
  select (now() at time zone 'Europe/Warsaw')::date
$$;

create or replace function public.master_commission(m uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select commission_pct from public.masters where id = m),
                  (select default_commission_pct from public.settings where id = 1))
$$;

-- mail helper
create or replace function public.enqueue_mail(p_to text, p_template text, p_lang text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_to is null or p_to = '' then return; end if;
  insert into public.email_outbox (to_email, template, lang, data) values (lower(p_to), p_template, coalesce(p_lang,'pl'), coalesce(p_data,'{}'));
end $$;

create or replace function public.notify_office(p_template text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare e text;
begin
  for e in select unnest(notify_emails) from public.settings where id = 1 loop
    perform public.enqueue_mail(e, p_template, 'pl', p_data);
  end loop;
end $$;

-- ticket payload for e-mails
create or replace function public.ticket_mail_data(t public.tickets) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'number', t.number, 'description', t.description, 'phone', t.phone, 'email', t.email,
    'client_name', t.client_name, 'address', t.address, 'district', t.district,
    'scheduled_at', t.scheduled_at, 'agreed_price', t.agreed_price, 'price_note', t.price_note,
    'urgent', t.urgent, 'estimate_low', t.ai_estimate->'low', 'estimate_high', t.ai_estimate->'high',
    'master_name', (select full_name from public.profiles where id = t.master_id),
    'master_phone', (select phone from public.profiles where id = t.master_id),
    'master_avatar', (select avatar_url from public.profiles where id = t.master_id),
    'master_title', (select title from public.masters where id = t.master_id)
  )
$$;

-- ───────────────────────── ticket lifecycle ─────────────────────────
create or replace function public.tickets_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare d jsonb; mail jsonb; mlang text; memail text;
begin
  if tg_op = 'INSERT' then
    insert into public.ticket_events (ticket_id, actor_id, kind, data)
      values (new.id, auth.uid(), 'created', jsonb_build_object('source', new.source));
    return new;
  end if;

  mail := public.ticket_mail_data(new);

  if new.status is distinct from old.status then
    insert into public.ticket_events (ticket_id, actor_id, kind, data)
      values (new.id, auth.uid(), 'status', jsonb_build_object('from', old.status, 'to', new.status, 'reason', new.cancel_reason));
    if new.status = 'en_route' then
      perform public.enqueue_mail(new.email, 'client_en_route', new.lang, mail);
    elsif new.status = 'done' then
      new.done_at := now();
      perform public.enqueue_mail(new.email, 'client_done', new.lang, mail);
    elsif new.status = 'cancelled' then
      perform public.enqueue_mail(new.email, 'client_cancelled', new.lang, mail);
      if old.master_id is not null then
        select email, lang into memail, mlang from public.profiles where id = old.master_id;
        perform public.enqueue_mail(memail, 'master_cancelled', mlang, mail);
      end if;
    end if;
  end if;

  if new.master_id is distinct from old.master_id
     or (new.scheduled_at is distinct from old.scheduled_at and new.master_id is not null) then
    insert into public.ticket_events (ticket_id, actor_id, kind, data)
      values (new.id, auth.uid(), 'assigned', jsonb_build_object('master_id', new.master_id, 'scheduled_at', new.scheduled_at, 'previous_master', old.master_id));
    if new.master_id is not null then
      select email, lang into memail, mlang from public.profiles where id = new.master_id;
      perform public.enqueue_mail(memail,
        case when old.master_id is distinct from new.master_id then 'master_assigned' else 'master_rescheduled' end,
        mlang, mail);
      if new.status in ('scheduled','contacted','new') and new.scheduled_at is not null then
        perform public.enqueue_mail(new.email,
          case when old.scheduled_at is null or old.master_id is null then 'client_scheduled' else 'client_rescheduled' end,
          new.lang, mail);
      end if;
    end if;
    if old.master_id is not null and new.master_id is distinct from old.master_id then
      select email, lang into memail, mlang from public.profiles where id = old.master_id;
      perform public.enqueue_mail(memail, 'master_unassigned', mlang, mail);
    end if;
  end if;

  if new.agreed_price is distinct from old.agreed_price then
    insert into public.ticket_events (ticket_id, actor_id, kind, data)
      values (new.id, auth.uid(), 'price', jsonb_build_object('from', old.agreed_price, 'to', new.agreed_price));
  end if;
  return new;
end $$;
drop trigger if exists tickets_audit_ins on public.tickets;
create trigger tickets_audit_ins after insert on public.tickets for each row execute function public.tickets_audit();
drop trigger if exists tickets_audit_upd on public.tickets;
create trigger tickets_audit_upd before update on public.tickets for each row execute function public.tickets_audit();

-- master moves his own ticket forward
create or replace function public.master_set_status(p_ticket uuid, p_status public.ticket_status)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null or t.master_id is distinct from auth.uid() then raise exception 'not_your_ticket'; end if;
  if p_status not in ('en_route','in_progress') then raise exception 'status_not_allowed'; end if;
  if t.status in ('done','cancelled') then raise exception 'ticket_closed'; end if;
  update public.tickets set status = p_status where id = p_ticket;
end $$;

-- master (or admin correction) submits the money report → ticket done
create or replace function public.submit_report(p_ticket uuid, p_cash numeric, p_card numeric, p_materials numeric, p_note text, p_receipt text)
returns public.job_reports language plpgsql security definer set search_path = public as $$
declare t public.tickets; pct numeric; base numeric; comp numeric; r public.job_reports; staff boolean := public.is_staff();
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null then raise exception 'not_found'; end if;
  if not staff and t.master_id is distinct from auth.uid() then raise exception 'not_your_ticket'; end if;
  if t.master_id is null then raise exception 'no_master'; end if;
  if coalesce(p_cash,0) + coalesce(p_card,0) <= 0 then raise exception 'amount_required'; end if;
  if coalesce(p_materials,0) > coalesce(p_cash,0) + coalesce(p_card,0) then raise exception 'materials_too_high'; end if;
  if exists (select 1 from public.job_reports where ticket_id = p_ticket) and not public.is_admin() then
    raise exception 'report_exists';
  end if;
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
  insert into public.ticket_events (ticket_id, actor_id, kind, data)
    values (p_ticket, auth.uid(), 'report', jsonb_build_object('cash', r.cash_amount, 'card', r.card_amount, 'materials', r.materials_amount));
  if t.status <> 'done' then
    update public.tickets set status = 'done' where id = p_ticket;
    update public.masters set jobs_done = jobs_done + 1 where id = t.master_id;
  end if;
  return r;
end $$;

-- ───────────────────────── finances ─────────────────────────
-- balance > 0 → company owes master; balance < 0 → master owes company
create or replace view public.master_balances with (security_invoker = true) as
select m.id as master_id,
       p.full_name,
       p.avatar_url,
       coalesce(r.jobs,0) as jobs,
       coalesce(r.gross,0) as gross,
       coalesce(r.cash,0) as cash,
       coalesce(r.card,0) as card,
       coalesce(r.materials,0) as materials,
       coalesce(r.company,0) as company_share,
       coalesce(r.master,0) as master_share,
       coalesce(s.handover,0) as handed_over,
       coalesce(s.payout,0) as paid_out,
       coalesce(s.correction,0) as corrections,
       coalesce(r.cash,0) - coalesce(s.handover,0) as cash_on_hand,
       coalesce(r.master,0) - coalesce(r.cash,0) + coalesce(s.handover,0) - coalesce(s.payout,0) + coalesce(s.correction,0) as balance
from public.masters m
join public.profiles p on p.id = m.id
left join (
  select master_id, count(*) jobs, sum(total) gross, sum(cash_amount) cash, sum(card_amount) card,
         sum(materials_amount) materials, sum(company_share) company, sum(master_share) master
  from public.job_reports group by master_id) r on r.master_id = m.id
left join (
  select master_id,
         sum(amount) filter (where kind='handover') handover,
         sum(amount) filter (where kind='payout') payout,
         sum(amount) filter (where kind='correction') correction
  from public.settlements group by master_id) s on s.master_id = m.id;

-- ───────────────────────── verification ─────────────────────────
create or replace function public.master_refresh_verification(m uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.masters; was_verified boolean; e text; l text;
begin
  select * into r from public.masters where id = m;
  was_verified := r.verified_at is not null;
  if r.contract_status = 'approved' and r.first_schedule_at is not null and r.photo_at is not null then
    if not was_verified then
      update public.masters set verified_at = now() where id = m;
      select email, lang into e, l from public.profiles where id = m;
      perform public.enqueue_mail(e, 'master_verified', l, jsonb_build_object('name', (select full_name from public.profiles where id = m)));
    end if;
  elsif was_verified and r.contract_status <> 'approved' then
    update public.masters set verified_at = null where id = m;
  end if;
end $$;

create or replace function public.submit_contract(p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() <> 'master' then raise exception 'masters_only'; end if;
  if p_path is null or p_path not like 'signed/' || auth.uid()::text || '/%' then raise exception 'bad_path'; end if;
  update public.masters set contract_path = p_path, contract_status = 'pending', contract_reject_reason = null where id = auth.uid();
  perform public.notify_office('office_contract_uploaded', jsonb_build_object('name', (select full_name from public.profiles where id = auth.uid())));
end $$;

create or replace function public.review_contract(p_master uuid, p_approve boolean, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e text; l text; n text;
begin
  if not public.is_staff() then raise exception 'staff_only'; end if;
  update public.masters set
    contract_status = case when p_approve then 'approved'::public.contract_status else 'rejected'::public.contract_status end,
    contract_reject_reason = case when p_approve then null else p_reason end,
    contract_reviewed_by = auth.uid(), contract_reviewed_at = now()
  where id = p_master;
  select email, lang, full_name into e, l, n from public.profiles where id = p_master;
  perform public.enqueue_mail(e, case when p_approve then 'master_contract_approved' else 'master_contract_rejected' end, l,
    jsonb_build_object('name', n, 'reason', p_reason));
  perform public.master_refresh_verification(p_master);
end $$;

create or replace function public.submit_schedule(p_week date, p_days jsonb, p_note text)
returns public.schedules language plpgsql security definer set search_path = public as $$
declare s public.schedules; wk date := public.week_start(p_week);
begin
  if public.my_role() <> 'master' then raise exception 'masters_only'; end if;
  if wk < public.week_start(public.today_pl()) then raise exception 'past_week'; end if;
  insert into public.schedules (master_id, week_start, days, note) values (auth.uid(), wk, p_days, p_note)
  on conflict (master_id, week_start) do update set days = excluded.days, note = excluded.note, submitted_at = now()
  returning * into s;
  update public.masters set first_schedule_at = coalesce(first_schedule_at, now()) where id = auth.uid();
  perform public.master_refresh_verification(auth.uid());
  return s;
end $$;

-- master edits his own profile (limited fields)
create or replace function public.master_update_profile(p_full_name text, p_phone text, p_avatar text, p_bio jsonb, p_lang text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'auth'; end if;
  update public.profiles set
    full_name = coalesce(nullif(trim(p_full_name),''), full_name),
    phone = coalesce(p_phone, phone),
    avatar_url = coalesce(p_avatar, avatar_url),
    lang = coalesce(p_lang, lang)
  where id = auth.uid();
  if public.my_role() = 'master' then
    update public.masters set bio = coalesce(p_bio, bio),
      photo_at = case when p_avatar is not null then now() else photo_at end
    where id = auth.uid();
    perform public.master_refresh_verification(auth.uid());
  end if;
end $$;

-- state the master panel needs on login (verification + Wednesday gate)
create or replace function public.master_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m public.masters; today date := public.today_pl(); next_wk date; dow int;
begin
  select * into m from public.masters where id = auth.uid();
  if m.id is null then return null; end if;
  dow := extract(isodow from today)::int;
  next_wk := public.week_start(today) + 7;
  return jsonb_build_object(
    'contract_status', m.contract_status,
    'contract_reject_reason', m.contract_reject_reason,
    'has_first_schedule', m.first_schedule_at is not null,
    'has_photo', m.photo_at is not null,
    'verified', m.verified_at is not null,
    'today', today,
    'next_week_start', next_wk,
    'schedule_window_open', dow >= 3,
    'next_week_filled', exists (select 1 from public.schedules where master_id = m.id and week_start = next_wk),
    'must_fill_schedule', m.verified_at is not null and dow >= 3
        and not exists (select 1 from public.schedules where master_id = m.id and week_start = next_wk),
    'commission_pct', public.master_commission(m.id),
    'contract_template_path', (select contract_template_path from public.settings where id = 1)
  );
end $$;

-- ───────────────────────── public (anon) RPCs ─────────────────────────
create or replace function public.public_site() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'company', s.company, 'phone', s.phone, 'email', s.email,
    'office_hours', s.office_hours, 'callback_minutes', s.callback_minutes, 'travel_fee', s.travel_fee,
    'cities', (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'kind',c.kind,
                 'districts',(select coalesce(jsonb_agg(jsonb_build_object('slug',d.slug,'name',d.name) order by d.sort, d.name),'[]') from public.districts d where d.city_id=c.id and d.is_active))
               order by c.sort, c.name),'[]') from public.cities c where c.is_active),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'description',c.description,'trade',c.trade,'icon',c.icon,'is_test',c.is_test,
                 'services',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'code',v.code,'name',v.name,'unit',v.unit,'price_min',v.price_min,'price_max',v.price_max,'price_from',v.price_from,'extra_note',v.extra_note) order by v.sort, v.code),'[]')
                             from public.services v where v.category_id=c.id and v.is_active))
               order by c.sort),'[]') from public.service_categories c where c.is_active)
  ) from public.settings s where s.id = 1
$$;

create or replace function public.public_masters() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'name', p.full_name, 'avatar', p.avatar_url, 'title', m.title, 'bio', m.bio,
    'trades', m.trades, 'qualifications', m.qualifications, 'experience_years', m.experience_years,
    'languages', m.languages, 'rating_avg', m.rating_avg, 'rating_count', m.rating_count, 'jobs_done', m.jobs_done,
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('rating',r.rating,'comment',r.comment,'author',r.author_name,'at',r.created_at) order by r.created_at desc),'[]')
                from (select * from public.reviews where master_id = m.id and is_published and comment is not null order by created_at desc limit 3) r)
  ) order by m.rating_avg desc nulls last, m.jobs_done desc), '[]')
  from public.masters m join public.profiles p on p.id = m.id
  where m.is_public and m.verified_at is not null and p.is_active
$$;

-- status page: number + PIN (brute-force lock after 8 wrong PINs)
create or replace function public.public_ticket_status(p_number text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare t public.tickets;
begin
  select * into t from public.tickets where number = upper(trim(p_number));
  if t.id is null then return jsonb_build_object('error','not_found'); end if;
  if t.pin_attempts >= 8 then return jsonb_build_object('error','locked'); end if;
  if t.pin_hash <> crypt(trim(p_pin), t.pin_hash) then
    update public.tickets set pin_attempts = pin_attempts + 1 where id = t.id;
    return jsonb_build_object('error','bad_pin');
  end if;
  if t.pin_attempts > 0 then update public.tickets set pin_attempts = 0 where id = t.id; end if;
  return jsonb_build_object(
    'number', t.number, 'status', t.status, 'urgent', t.urgent, 'created_at', t.created_at,
    'description', t.description, 'scheduled_at', t.scheduled_at, 'agreed_price', t.agreed_price,
    'estimate', jsonb_build_object('low', t.ai_estimate->'low', 'high', t.ai_estimate->'high'),
    'address', t.address,
    'master', case when t.master_id is null then null else (
      select jsonb_build_object('name', p.full_name, 'avatar', p.avatar_url, 'title', m.title, 'rating_avg', m.rating_avg, 'rating_count', m.rating_count)
      from public.profiles p join public.masters m on m.id = p.id where p.id = t.master_id) end,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'to', e.data->>'to') order by e.at), '[]')
                from public.ticket_events e where e.ticket_id = t.id and e.kind = 'status'),
    'can_cancel', t.status in ('new','contacted','scheduled')
  );
end $$;

create or replace function public.public_ticket_cancel(p_number text, p_pin text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare t public.tickets;
begin
  select * into t from public.tickets where number = upper(trim(p_number));
  if t.id is null or t.pin_attempts >= 8 or t.pin_hash <> crypt(trim(p_pin), t.pin_hash) then
    return jsonb_build_object('error','denied');
  end if;
  if t.status not in ('new','contacted','scheduled') then return jsonb_build_object('error','too_late'); end if;
  update public.tickets set status = 'cancelled', cancel_reason = coalesce(nullif(trim(p_reason),''), 'Anulowane przez klienta') where id = t.id;
  perform public.notify_office('office_ticket_cancelled', public.ticket_mail_data(t));
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── RLS ─────────────────────────
alter table public.settings enable row level security;
alter table public.cities enable row level security;
alter table public.districts enable row level security;
alter table public.service_categories enable row level security;
alter table public.services enable row level security;
alter table public.profiles enable row level security;
alter table public.masters enable row level security;
alter table public.schedules enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_events enable row level security;
alter table public.job_reports enable row level security;
alter table public.settlements enable row level security;
alter table public.reviews enable row level security;
alter table public.applications enable row level security;
alter table public.email_outbox enable row level security;
alter table public.estimate_cache enable row level security;
alter table public.estimate_log enable row level security;

-- settings
drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (true);
drop policy if exists settings_write on public.settings;
create policy settings_write on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- catalogue & geography: public read of active rows, admin writes
do $$ declare t text; begin
  foreach t in array array['cities','districts','service_categories','services'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select to anon, authenticated using (is_active or public.is_staff())', t);
    execute format('drop policy if exists %1$s_admin on public.%1$s', t);
    execute format('create policy %1$s_admin on public.%1$s for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- profiles
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_staff());
drop policy if exists profiles_admin on public.profiles;
create policy profiles_admin on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists profiles_manager_masters on public.profiles;
create policy profiles_manager_masters on public.profiles for update to authenticated
  using (public.is_staff() and role = 'master') with check (public.is_staff() and role = 'master');

-- masters
drop policy if exists masters_read on public.masters;
create policy masters_read on public.masters for select to authenticated using (id = auth.uid() or public.is_staff());
drop policy if exists masters_staff on public.masters;
create policy masters_staff on public.masters for update to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists masters_admin on public.masters;
create policy masters_admin on public.masters for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- schedules
drop policy if exists schedules_read on public.schedules;
create policy schedules_read on public.schedules for select to authenticated using (master_id = auth.uid() or public.is_staff());
drop policy if exists schedules_staff on public.schedules;
create policy schedules_staff on public.schedules for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- tickets
drop policy if exists tickets_staff on public.tickets;
create policy tickets_staff on public.tickets for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists tickets_master on public.tickets;
create policy tickets_master on public.tickets for select to authenticated using (master_id = auth.uid());

drop policy if exists ticket_events_read on public.ticket_events;
create policy ticket_events_read on public.ticket_events for select to authenticated
  using (public.is_staff() or exists (select 1 from public.tickets t where t.id = ticket_id and t.master_id = auth.uid()));
drop policy if exists ticket_events_staff on public.ticket_events;
create policy ticket_events_staff on public.ticket_events for insert to authenticated with check (public.is_staff());

-- money: admin sees everything, master sees his own, manager none
drop policy if exists job_reports_read on public.job_reports;
create policy job_reports_read on public.job_reports for select to authenticated using (master_id = auth.uid() or public.is_admin());
drop policy if exists job_reports_admin on public.job_reports;
create policy job_reports_admin on public.job_reports for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists settlements_read on public.settlements;
create policy settlements_read on public.settlements for select to authenticated using (master_id = auth.uid() or public.is_admin());
drop policy if exists settlements_admin on public.settlements;
create policy settlements_admin on public.settlements for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- reviews
drop policy if exists reviews_read on public.reviews;
create policy reviews_read on public.reviews for select to authenticated using (master_id = auth.uid() or public.is_staff());
drop policy if exists reviews_admin on public.reviews;
create policy reviews_admin on public.reviews for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- applications (staff)
drop policy if exists applications_staff on public.applications;
create policy applications_staff on public.applications for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- outbox (admin read only)
drop policy if exists outbox_admin on public.email_outbox;
create policy outbox_admin on public.email_outbox for select to authenticated using (public.is_admin());
-- estimate_cache / estimate_log: service role only (no policies)

-- grants for RPCs
revoke execute on all functions in schema public from anon;
grant execute on function public.public_site() to anon, authenticated;
grant execute on function public.public_masters() to anon, authenticated;
grant execute on function public.public_ticket_status(text, text) to anon, authenticated;
grant execute on function public.public_ticket_cancel(text, text, text) to anon, authenticated;
grant execute on function public.week_start(date) to anon, authenticated;
grant select on public.master_balances to authenticated;

-- ───────────────────────── storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit) values
  ('avatars','avatars', true, 5242880),
  ('contracts','contracts', false, 15728640),
  ('receipts','receipts', false, 10485760),
  ('ticket-photos','ticket-photos', false, 10485760),
  ('applications','applications', false, 15728640)
on conflict (id) do nothing;

drop policy if exists "avatars own write" on storage.objects;
create policy "avatars own write" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()));
drop policy if exists "avatars own update" on storage.objects;
create policy "avatars own update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()));
drop policy if exists "avatars read" on storage.objects;
create policy "avatars read" on storage.objects for select to anon, authenticated using (bucket_id = 'avatars');

drop policy if exists "contracts master upload" on storage.objects;
create policy "contracts master upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'contracts' and (
    ((storage.foldername(name))[1] = 'signed' and (storage.foldername(name))[2] = auth.uid()::text)
    or ((storage.foldername(name))[1] = 'template' and public.is_admin())));
drop policy if exists "contracts read" on storage.objects;
create policy "contracts read" on storage.objects for select to authenticated
  using (bucket_id = 'contracts' and (
    (storage.foldername(name))[1] = 'template'
    or (storage.foldername(name))[2] = auth.uid()::text
    or public.is_staff()));

drop policy if exists "receipts master upload" on storage.objects;
create policy "receipts master upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "receipts read" on storage.objects;
create policy "receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "ticket photos read" on storage.objects;
create policy "ticket photos read" on storage.objects for select to authenticated
  using (bucket_id = 'ticket-photos' and (public.is_staff() or exists (
    select 1 from public.tickets t where t.master_id = auth.uid() and name = any (t.photos))));

drop policy if exists "applications read" on storage.objects;
create policy "applications read" on storage.objects for select to authenticated
  using (bucket_id = 'applications' and public.is_staff());

-- ───────────────────────── realtime ─────────────────────────
do $$ begin
  alter publication supabase_realtime add table public.tickets;
exception when others then null; end $$;
