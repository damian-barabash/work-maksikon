-- Arrival windows on a fixed non-overlapping grid (QC 2026-12-07)
CREATE OR REPLACE FUNCTION public.available_slots(p_trade text, p_days integer DEFAULT 14, p_window_min integer DEFAULT 120, p_lead_min integer DEFAULT 120)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      -- non-overlapping windows on a fixed grid (8–10, 10–12, …) — clearer for clients
      ceil((extract(hour from (d.iv->>'from')::time) + extract(minute from (d.iv->>'from')::time) / 60.0) / ceil(p_window_min / 60.0))::int * ceil(p_window_min / 60.0)::int,
      extract(hour from (d.iv->>'to')::time)::int - ceil(p_window_min / 60.0)::int,
      ceil(p_window_min / 60.0)::int) h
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
$function$
;
