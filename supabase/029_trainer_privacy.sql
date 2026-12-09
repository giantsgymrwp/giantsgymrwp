-- =====================================================================
-- Giants Gym: trainers see only their own members, and no money
--   • A trainer sees only the members the administrator has given them
--     (Personal training → Trainer). No other members.
--   • Trainers can't see fees, prices, payments or dues of anyone.
--     Their member list comes from my_trainees(): name, contact, plan
--     name and dates, but no prices.
--   • Workout plans: a trainer works only on their own members' plans.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 027 first. Safe to run again.)
-- =====================================================================

create or replace function public.is_my_pt(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members x where x.id = m and x.gym_id = my_gym_id() and x.pt_trainer = auth.uid() and x.active)
$$;
grant execute on function public.is_my_pt(uuid) to authenticated;

-- Members: administrator / manager all, receptionist own section, trainer only their own members
drop policy if exists members_staff_read on public.members;
create policy members_staff_read on public.members for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(section) or (has_role('{trainer}') and pt_trainer = auth.uid())));

-- Memberships (they carry prices): no trainers
drop policy if exists subs_staff_read on public.subscriptions;
create policy subs_staff_read on public.subscriptions for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(member_section(member_id))));

-- Check-ins: trainers see their own members'
drop policy if exists att_staff_read on public.attendance;
create policy att_staff_read on public.attendance for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(member_section(member_id)) or (has_role('{trainer}') and is_my_pt(member_id))));

-- Fee reminders: not for trainers
drop policy if exists fr_read on public.fee_reminders;
create policy fr_read on public.fee_reminders for select to authenticated
  using (gym_id = my_gym_id() and is_staff() and not has_role('{trainer}') and exists (select 1 from public.members m where m.id = fee_reminders.member_id));

-- Health form: the trainer of the member
create or replace function public.is_my_trainee(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_my_pt(m)
$$;

-- Workout plans: a trainer works only on their own members
create or replace function public.can_coach(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner() or is_manager() or (has_role('{trainer}') and is_my_pt(m))
$$;

-- The trainer's member list: no prices, fees or dues
create or replace function public.my_trainees() returns table (
  member_id uuid, full_name text, member_code text, phone text, section text, gender text, date_of_birth date,
  join_date date, plan_name text, start_date date, end_date date, status text, days_left int, pt_active boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.full_name, m.member_code, m.phone, m.section::text, m.gender, m.date_of_birth, m.join_date,
         p.name, s.start_date, s.end_date,
         case when s.id is null then 'no_plan' when s.end_date < current_date then 'expired'
              when s.end_date <= current_date + 7 then 'expiring_soon' else 'active' end,
         (s.end_date - current_date)::int, m.pt_active
    from members m
    left join lateral (select * from subscriptions s where s.member_id = m.id and not s.cancelled order by s.end_date desc limit 1) s on true
    left join plans p on p.id = s.plan_id
   where m.gym_id = my_gym_id() and m.active and m.pt_trainer = auth.uid() and has_role('{trainer}')
   order by m.full_name
$$;
grant execute on function public.my_trainees() to authenticated;

-- Done. You should see "Success. No rows returned".
