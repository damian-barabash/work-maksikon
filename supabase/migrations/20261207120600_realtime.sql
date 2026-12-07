-- Live updates in the panel without reloading (RLS still filters what each role receives)
do $$ declare t text; begin
  foreach t in array array['ticket_events','masters','schedules','applications','job_reports','settlements','profiles'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;
alter table public.tickets replica identity full;  -- old values in UPDATE events (status/master changes)
