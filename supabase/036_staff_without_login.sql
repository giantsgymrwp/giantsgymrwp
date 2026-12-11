-- =====================================================================
-- Giants Gym: staff without an app login (cleaners, guards, helpers …)
--   • Add people who are paid a salary but don't use the app.
--   • They get a roster, attendance (marked by the administrator or a
--     manager), leave, pay and an HR page like everyone else. They can't
--     sign in.
--   • Add them in Staff → People → "+ Staff without login".
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 028 first. Safe to run again.)
-- =====================================================================

alter type public.staff_role add value if not exists 'worker';

-- A staff row no longer has to be a login
alter table public.staff drop constraint if exists staff_id_fkey;
alter table public.staff add column if not exists has_login boolean not null default true;
alter table public.staff add column if not exists job_title text check (length(job_title) <= 40);

-- Managers look after receptionists, trainers and support staff
create or replace function public.manages_staff(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff t
                  where t.id = p_staff and t.gym_id = my_gym_id()
                    and (is_owner() or (is_manager() and t.role::text in ('front_desk', 'trainer', 'worker'))))
$$;
drop policy if exists staff_manager on public.staff;
create policy staff_manager on public.staff for update to authenticated
  using (gym_id = my_gym_id() and is_manager() and role::text in ('front_desk', 'trainer', 'worker'))
  with check (gym_id = my_gym_id() and role::text in ('front_desk', 'trainer', 'worker'));

-- Add someone without a login (administrator or manager)
create or replace function public.add_staff_no_login(p_name text, p_job text default null, p_phone text default null, p_section text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid := gen_random_uuid();
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can add staff'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Write the name'; end if;
  insert into staff (id, gym_id, full_name, phone, role, section, active, has_login, job_title)
  values (nid, my_gym_id(), trim(p_name), nullif(trim(p_phone), ''), 'worker',
          case when p_section in ('gents', 'ladies') then p_section::gym_section end, true, false, nullif(trim(p_job), ''));
  return nid;
end $$;
grant execute on function public.add_staff_no_login(text, text, text, text) to authenticated;

-- Managers may remove support staff they added by mistake; the administrator anyone without a login
drop policy if exists staff_worker_delete on public.staff;
create policy staff_worker_delete on public.staff for delete to authenticated
  using (gym_id = my_gym_id() and not has_login and is_boss());

-- Done. You should see "Success. No rows returned".
