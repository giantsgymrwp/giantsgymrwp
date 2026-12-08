-- =====================================================================
-- Giants Gym: Manager role
--   Manager = runs the gym day to day: both sections at any time,
--   members, approvals, discounts, plans & fees, section hours,
--   adds/manages receptionists and trainers.
--   Only the owner: managers, the approval switch, gym details.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-004 first. Safe to run again.)
-- =====================================================================

alter type public.staff_role add value if not exists 'manager';

-- Owner or manager (compared as text so this works in the same run as the line above)
create or replace function public.is_boss() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_staff_role()::text in ('owner', 'manager'), false)
$$;
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_staff_role()::text = 'manager', false)
$$;
-- Owner, manager or trainer (fitness work)
create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_staff_role()::text in ('owner', 'manager', 'trainer'), false)
$$;
grant execute on function public.is_boss, public.is_manager, public.is_coach to authenticated;

-- ---------- Members ----------
drop policy if exists members_staff_read on public.members;
drop policy if exists members_insert     on public.members;
drop policy if exists members_update     on public.members;
drop policy if exists members_delete     on public.members;
create policy members_staff_read on public.members for select to authenticated
  using (gym_id = my_gym_id() and (is_coach() or desk_ok(section)));
create policy members_insert on public.members for insert to authenticated
  with check (gym_id = my_gym_id() and (is_boss() or desk_ok(section)));
create policy members_update on public.members for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(section)))
  with check (gym_id = my_gym_id() and (is_boss() or desk_ok(section)));
create policy members_delete on public.members for delete to authenticated
  using (gym_id = my_gym_id() and is_owner());

-- ---------- Health form ----------
drop policy if exists health_owner on public.health_screening;
create policy health_owner on public.health_screening for all to authenticated
  using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id());

-- ---------- Plans ----------
drop policy if exists plans_owner on public.plans;
create policy plans_owner on public.plans for all to authenticated
  using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id());

-- ---------- Subscriptions ----------
drop policy if exists subs_staff_read on public.subscriptions;
drop policy if exists subs_insert     on public.subscriptions;
drop policy if exists subs_update     on public.subscriptions;
drop policy if exists subs_delete     on public.subscriptions;
create policy subs_staff_read on public.subscriptions for select to authenticated
  using (gym_id = my_gym_id() and (is_coach() or desk_ok(member_section(member_id))));
create policy subs_insert on public.subscriptions for insert to authenticated
  with check (gym_id = my_gym_id() and (is_boss() or desk_ok(member_section(member_id))));
create policy subs_update on public.subscriptions for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(member_section(member_id)))) with check (gym_id = my_gym_id());
create policy subs_delete on public.subscriptions for delete to authenticated
  using (gym_id = my_gym_id() and is_boss());

-- ---------- Payments ----------
drop policy if exists pay_read   on public.payments;
drop policy if exists pay_insert on public.payments;
drop policy if exists pay_update on public.payments;
drop policy if exists pay_delete on public.payments;
create policy pay_read on public.payments for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(member_section(member_id))));
create policy pay_insert on public.payments for insert to authenticated
  with check (gym_id = my_gym_id() and (is_boss() or desk_ok(member_section(member_id))));
create policy pay_update on public.payments for update to authenticated
  using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id());
create policy pay_delete on public.payments for delete to authenticated
  using (gym_id = my_gym_id() and is_owner());

-- ---------- Attendance ----------
drop policy if exists att_staff_read on public.attendance;
drop policy if exists att_insert     on public.attendance;
drop policy if exists att_delete     on public.attendance;
create policy att_staff_read on public.attendance for select to authenticated
  using (gym_id = my_gym_id() and (is_coach() or desk_ok(member_section(member_id))));
create policy att_insert on public.attendance for insert to authenticated
  with check (gym_id = my_gym_id() and (is_boss() or desk_ok(member_section(member_id))));
create policy att_delete on public.attendance for delete to authenticated
  using (gym_id = my_gym_id() and is_boss());

-- ---------- Fitness tables: owner, manager, trainer ----------
drop policy if exists ex_write   on public.exercises;
drop policy if exists wp_staff   on public.workout_plans;
drop policy if exists wpi_staff  on public.workout_plan_items;
drop policy if exists meas_staff on public.measurements;
drop policy if exists diet_staff on public.diet_plans;
drop policy if exists log_staff  on public.workout_logs;
create policy ex_write   on public.exercises          for all to authenticated using (gym_id = my_gym_id() and is_coach()) with check (gym_id = my_gym_id());
create policy wp_staff   on public.workout_plans      for all to authenticated using (gym_id = my_gym_id() and is_coach()) with check (gym_id = my_gym_id());
create policy wpi_staff  on public.workout_plan_items for all to authenticated using (gym_id = my_gym_id() and is_coach()) with check (gym_id = my_gym_id());
create policy meas_staff on public.measurements       for all to authenticated using (gym_id = my_gym_id() and is_coach()) with check (gym_id = my_gym_id());
create policy diet_staff on public.diet_plans         for all to authenticated using (gym_id = my_gym_id() and is_coach()) with check (gym_id = my_gym_id());
create policy log_staff  on public.workout_logs       for all to authenticated using (gym_id = my_gym_id() and is_coach()) with check (gym_id = my_gym_id());

-- ---------- Gym settings: manager may change hours and admission fee only ----------
drop policy if exists gyms_update on public.gyms;
create policy gyms_update on public.gyms for update to authenticated
  using (id = my_gym_id() and is_boss()) with check (id = my_gym_id());

create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_owner() then
    if new.require_approval is distinct from old.require_approval
       or new.name is distinct from old.name or new.address is distinct from old.address or new.phone is distinct from old.phone
       or new.logo_url is distinct from old.logo_url or new.timezone is distinct from old.timezone
       or new.member_prefix is distinct from old.member_prefix then
      raise exception 'Only the owner can change the gym details and the approval switch';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists gyms_guard on public.gyms;
create trigger gyms_guard before update on public.gyms for each row execute function public.guard_gym();

-- ---------- Staff: manager manages receptionists and trainers only ----------
drop policy if exists staff_owner on public.staff;
create policy staff_owner on public.staff for all to authenticated
  using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());
drop policy if exists staff_manager on public.staff;
create policy staff_manager on public.staff for update to authenticated
  using (gym_id = my_gym_id() and is_manager() and role::text in ('front_desk', 'trainer'))
  with check (gym_id = my_gym_id() and role::text in ('front_desk', 'trainer'));

create or replace function public.guard_staff() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.id = auth.uid() and old.role::text in ('owner', 'manager')
     and (not new.active or new.role is distinct from old.role) then
    raise exception 'You can''t turn off your own access or change your own role';
  end if;
  if new.role::text = 'front_desk' and new.section is null then
    raise exception 'Choose the Gents or Ladies section for a receptionist';
  end if;
  if new.role::text in ('owner', 'manager') then new.section := null; end if;
  new.full_name := trim(new.full_name);
  return new;
end $$;

-- ---------- Members: managers approve, move sections, give discounts ----------
create or replace function public.guard_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  g gyms;
  staff_call boolean := auth.uid() is not null;
  boss boolean := is_boss();
begin
  select * into g from gyms where id = new.gym_id;
  if new.gender = 'female' and new.section = 'gents' then raise exception 'A female member belongs in the Ladies section'; end if;
  if new.gender = 'male' and new.section = 'ladies' then raise exception 'A male member belongs in the Gents section'; end if;
  if new.gender is null then new.gender := case new.section when 'ladies' then 'female' else 'male' end; end if;
  new.full_name := regexp_replace(trim(new.full_name), '\s+', ' ', 'g');
  if new.full_name = '' then raise exception 'Enter the member''s name'; end if;
  new.phone := nullif(regexp_replace(coalesce(new.phone, ''), '[^0-9+]', '', 'g'), '');

  if tg_op = 'INSERT' then
    if new.member_code is null then
      update gyms set next_member_no = next_member_no + 1 where id = new.gym_id
        returning next_member_no - 1 into g.next_member_no;
      new.member_code := g.member_prefix || '-' || lpad(g.next_member_no::text, 4, '0');
    end if;
    if staff_call and not boss then
      new.registration_status := case when g.require_approval then 'pending' else 'approved' end;
      new.registered_by := auth.uid(); new.approved_by := null; new.approved_at := null;
    elsif staff_call then
      new.registered_by := auth.uid();
      if new.registration_status = 'approved' then new.approved_by := auth.uid(); new.approved_at := now(); end if;
    end if;
  else
    if staff_call and not boss then
      if new.registration_status is distinct from old.registration_status then raise exception 'Only the owner or manager can approve registrations'; end if;
      if new.section is distinct from old.section then raise exception 'Only the owner or manager can move a member to another section'; end if;
      if new.member_code is distinct from old.member_code then raise exception 'The member number can''t be changed'; end if;
    end if;
    if new.registration_status = 'approved' and old.registration_status <> 'approved' then
      new.approved_by := auth.uid(); new.approved_at := now();
    end if;
  end if;
  return new;
end $$;

-- ---------- Registration / renewal: discounts for owner and manager ----------
do $$
declare f text;
begin
  for f in select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('register_member', 'renew_member')
  loop
    execute replace(f, 'when is_owner() then', 'when is_boss() then');
  end loop;
end $$;
