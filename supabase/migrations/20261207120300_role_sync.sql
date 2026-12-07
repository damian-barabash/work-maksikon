-- GoTrue writes app_metadata after the INSERT → sync role on update too
create or replace function public.handle_user_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.user_role;
begin
  if new.raw_app_meta_data ? 'role' then
    r := (new.raw_app_meta_data->>'role')::public.user_role;
    update public.profiles set role = r where id = new.id and role is distinct from r;
    if r = 'master' then insert into public.masters (id) values (new.id) on conflict do nothing;
    else delete from public.masters m where m.id = new.id and not exists (select 1 from public.tickets t where t.master_id = m.id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_role on auth.users;
create trigger on_auth_user_role after update of raw_app_meta_data on auth.users for each row execute function public.handle_user_role();
revoke execute on function public.handle_user_role() from authenticated;

update public.profiles set role = 'admin' where email = 'dmytrii.barabash@gmail.com';
delete from public.masters where id in (select id from public.profiles where role <> 'master');
