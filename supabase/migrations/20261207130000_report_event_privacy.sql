-- Panel (2026-12-07): managers can read ticket_events, but money is admin-only.
-- submit_report() writes {cash, card, materials} into the 'report' event → strip amounts.
-- Admin reads the amounts from job_reports (RLS: admin / own master only).

create or replace function public.ticket_events_report_privacy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'report' then
    new.data := jsonb_build_object(
      'corrected', coalesce((select corrected_at is not null from public.job_reports where ticket_id = new.ticket_id), false));
  end if;
  return new;
end $$;
revoke execute on function public.ticket_events_report_privacy() from public, anon, authenticated;

drop trigger if exists ticket_events_report_privacy on public.ticket_events;
create trigger ticket_events_report_privacy before insert on public.ticket_events
  for each row execute function public.ticket_events_report_privacy();

update public.ticket_events set data = jsonb_build_object('corrected', false)
 where kind = 'report' and (data ? 'cash' or data ? 'card' or data ? 'materials');
