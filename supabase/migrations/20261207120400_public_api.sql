-- Server-side helpers for the Edge Function `api` (service role only)

create table if not exists public.rate_hits (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  kind text not null,
  at timestamptz not null default now()
);
create index if not exists rate_hits_idx on public.rate_hits(kind, ip_hash, at);
alter table public.rate_hits enable row level security;

create or replace function public.rate_check(p_ip text, p_kind text, p_limit int, p_window interval)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from public.rate_hits where kind = p_kind and ip_hash = p_ip and at > now() - p_window;
  if n >= p_limit then return false; end if;
  insert into public.rate_hits (ip_hash, kind) values (p_ip, p_kind);
  return true;
end $$;

-- creates a ticket, hashes the PIN, queues the client e-mail with number + PIN
create or replace function public.create_ticket(p jsonb, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare t public.tickets; num text;
begin
  num := 'MK-' || to_char(now() at time zone 'Europe/Warsaw', 'YYMM') || '-' || lpad(nextval('public.ticket_seq')::text, 4, '0');
  insert into public.tickets (number, pin_hash, status, urgent, source, lang, description, phone, email, client_name,
                              address, city_id, district, postal_code, preferred_time, trade, ai_estimate, consent_at)
  values (num, crypt(p_pin, gen_salt('bf', 8)), 'new', coalesce((p->>'urgent')::boolean, false), 'web',
          coalesce(p->>'lang','pl'), p->>'description', p->>'phone', lower(nullif(p->>'email','')), nullif(p->>'client_name',''),
          nullif(p->>'address',''), (select id from public.cities where slug = p->>'city'), nullif(p->>'district',''),
          nullif(p->>'postal_code',''), nullif(p->>'preferred_time',''), nullif(p->>'trade',''), p->'estimate', now())
  returning * into t;
  perform public.enqueue_mail(t.email, 'client_received', t.lang,
    public.ticket_mail_data(t) || jsonb_build_object('pin', p_pin));
  return jsonb_build_object('id', t.id, 'number', t.number);
end $$;

create or replace function public.ticket_set_photos(p_id uuid, p_photos text[]) returns void
language sql security definer set search_path = public as $$
  update public.tickets set photos = p_photos where id = p_id
$$;

-- staff can also create tickets by phone from the panel (PIN generated server-side, mailed if e-mail given)
create or replace function public.staff_create_ticket(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare pin text := lpad((floor(random()*1000000))::int::text, 6, '0'); r jsonb;
begin
  if not public.is_staff() then raise exception 'staff_only'; end if;
  r := public.create_ticket(p, pin);
  update public.tickets set source = 'phone', handled_by = auth.uid() where id = (r->>'id')::uuid;
  return r || jsonb_build_object('pin', pin);
end $$;

revoke execute on function public.rate_check(text, text, int, interval) from public, anon, authenticated;
revoke execute on function public.create_ticket(jsonb, text) from public, anon, authenticated;
revoke execute on function public.ticket_set_photos(uuid, text[]) from public, anon, authenticated;
grant execute on function public.staff_create_ticket(jsonb) to authenticated;

create or replace function public.housekeeping() returns void
language sql security definer set search_path = public as $$
  delete from public.estimate_log where at < now() - interval '30 days';
  delete from public.rate_hits where at < now() - interval '2 days';
  delete from public.estimate_cache where created_at < now() - interval '60 days' and hits < 2;
  update public.email_outbox set data = data - 'pin' where status = 'sent' and sent_at < now() - interval '1 day' and data ? 'pin';
$$;
revoke execute on function public.housekeeping() from public, anon, authenticated;
