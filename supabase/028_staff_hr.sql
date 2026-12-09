-- =====================================================================
-- Giants Gym: staff HR records (Staff → People)
--   Private personal details for each staff member: joining date, CNIC,
--   date of birth, address, emergency contact, qualifications, HR notes.
--   • Administrator: everyone.  • Manager: receptionists and trainers.
--   • Each staff member can see (not change) their own.
--   Other staff never see them.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 006 first. Safe to run again.)
-- =====================================================================

create table if not exists public.staff_hr (
  staff_id        uuid primary key references public.staff(id) on delete cascade,
  gym_id          uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  joined_on       date,
  date_of_birth   date,
  cnic            text,
  address         text,
  emergency_name  text,
  emergency_phone text,
  qualifications  text,
  notes           text,          -- HR notes: warnings, appraisals … (not shown to the staff member)
  updated_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now()
);
alter table public.staff_hr enable row level security;

drop policy if exists shr_read on public.staff_hr;  drop policy if exists shr_self on public.staff_hr;
drop policy if exists shr_write on public.staff_hr;
create policy shr_read  on public.staff_hr for select to authenticated using (gym_id = my_gym_id() and manages_staff(staff_id));
create policy shr_write on public.staff_hr for all    to authenticated using (gym_id = my_gym_id() and manages_staff(staff_id))
  with check (gym_id = my_gym_id() and manages_staff(staff_id));

-- Own record, without the HR notes
create or replace function public.my_hr() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(h) - 'notes' - 'updated_by' from staff_hr h where h.staff_id = auth.uid()
$$;
grant execute on function public.my_hr() to authenticated;

create or replace function public.touch_staff_hr() returns trigger
language plpgsql as $$ begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists staff_hr_touch on public.staff_hr;
create trigger staff_hr_touch before insert or update on public.staff_hr for each row execute function public.touch_staff_hr();

-- Done. You should see "Success. No rows returned".
