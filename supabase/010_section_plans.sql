-- =====================================================================
-- Giants Gym: separate Gents and Ladies plans
--   • Each plan is for Gents, Ladies, or both sections (blank = both).
--   • Receptionists see only their own section's plans (and "both"),
--     unless the administrator switches on "Receptionists can see both
--     Gents and Ladies plans" in Settings.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again. Existing plans start as "both sections".)
-- =====================================================================

alter table public.plans add column if not exists section public.gym_section;   -- null = both sections
alter table public.gyms  add column if not exists desk_sees_all_plans boolean not null default false;

create or replace function public.desk_sees_all_plans() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select desk_sees_all_plans from gyms where id = my_gym_id()), false)
$$;
grant execute on function public.desk_sees_all_plans() to authenticated;

drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select to authenticated
  using (gym_id = my_gym_id()
         and (coalesce(my_staff_role()::text, '') <> 'front_desk'
              or section is null or section = my_section() or desk_sees_all_plans()));

-- Gym settings: managers may change section hours and the admission fee; everything else is the administrator's
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'admission_fee', 'next_member_no'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;
drop trigger if exists gyms_guard on public.gyms;
create trigger gyms_guard before update on public.gyms for each row execute function public.guard_gym();

-- Done. You should see "Success. No rows returned".
