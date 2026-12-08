-- =====================================================================
-- Giants Gym: Ladies / Gents sections, staff sections, timings,
-- member registration and renewal.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001 and 002 first. Safe to run again.)
-- =====================================================================

-- ---------- Sections --------------------------------------------------
do $$ begin
  create type public.gym_section as enum ('gents', 'ladies');
exception when duplicate_object then null; end $$;

-- ---------- Gym settings ----------------------------------------------
alter table public.gyms
  add column if not exists timezone         text not null default 'Asia/Karachi',
  add column if not exists gents_open       time,      -- blank = no time limit
  add column if not exists gents_close      time,
  add column if not exists ladies_open      time,
  add column if not exists ladies_close     time,
  add column if not exists require_approval boolean not null default false,  -- owner approves new registrations
  add column if not exists admission_fee    numeric(10,2) not null default 0 check (admission_fee >= 0),
  add column if not exists member_prefix    text not null default 'GG',
  add column if not exists next_member_no   int  not null default 1;

-- ---------- Staff: which section a receptionist works in -------------
alter table public.staff
  add column if not exists section public.gym_section,   -- null = both sections (owner)
  add column if not exists email   text;

update public.staff s set email = u.email
  from auth.users u where u.id = s.id and s.email is distinct from u.email;

-- ---------- Members: section + registration status --------------------
alter table public.members
  add column if not exists section             public.gym_section,
  add column if not exists registration_status text not null default 'approved',
  add column if not exists registered_by       uuid references auth.users(id),
  add column if not exists approved_by         uuid references auth.users(id),
  add column if not exists approved_at         timestamptz;

update public.members set section = case when gender = 'female' then 'ladies'::public.gym_section else 'gents'::public.gym_section end
 where section is null;
alter table public.members alter column section set not null;

do $$ begin
  alter table public.members add constraint members_registration_status_check
    check (registration_status in ('approved', 'pending', 'rejected'));
exception when duplicate_object then null; end $$;

create index if not exists members_gym_section_idx on public.members (gym_id, section);
create index if not exists members_name_idx on public.members (gym_id, lower(full_name));

-- ---------- Plans: calendar months as well as days --------------------
alter table public.plans add column if not exists duration_months int check (duration_months > 0);
alter table public.subscriptions add column if not exists admission_fee numeric(10,2) not null default 0 check (admission_fee >= 0);

-- =====================================================================
-- Helper functions
-- =====================================================================
create or replace function public.my_section() returns public.gym_section
language sql stable security definer set search_path = public as $$
  select section from staff where id = auth.uid() and active
$$;

-- Is this section open right now (gym's own time zone)? Blank hours = always open.
create or replace function public.section_open(p_gym uuid, p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select case
           when o is null or c is null then true
           when o < c then t >= o and t < c
           else t >= o or t < c                       -- hours that run past midnight
         end
  from (select (now() at time zone g.timezone)::time as t,
               case p_sec when 'gents' then g.gents_open  else g.ladies_open  end as o,
               case p_sec when 'gents' then g.gents_close else g.ladies_close end as c
          from gyms g where g.id = p_gym) x
$$;

-- Front desk may work on this section: their own section, during its hours
create or replace function public.desk_ok(p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff s
     where s.id = auth.uid() and s.active and s.role = 'front_desk'
       and (s.section is null or s.section = p_sec)
       and section_open(s.gym_id, p_sec))
$$;

create or replace function public.member_section(m uuid) returns public.gym_section
language sql stable security definer set search_path = public as $$
  select section from members where id = m
$$;

-- What the app needs to know about the signed-in staff member
create or replace function public.desk_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', s.role, 'section', s.section, 'active', s.active,
    'open', case when s.role = 'front_desk' and s.section is not null then section_open(s.gym_id, s.section) else true end,
    'opens',  case s.section when 'gents' then g.gents_open  when 'ladies' then g.ladies_open  end,
    'closes', case s.section when 'gents' then g.gents_close when 'ladies' then g.ladies_close end)
  from staff s join gyms g on g.id = s.gym_id
  where s.id = auth.uid()
$$;

-- =====================================================================
-- Members: automatic member number, approval, and what desk may change
-- =====================================================================
create or replace function public.guard_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  g gyms;
  staff_call boolean := auth.uid() is not null;     -- false when run from the SQL editor
  owner boolean := is_owner();
begin
  select * into g from gyms where id = new.gym_id;

  -- section and gender stay consistent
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
    if staff_call and not owner then
      new.registration_status := case when g.require_approval then 'pending' else 'approved' end;
      new.registered_by := auth.uid();
      new.approved_by := null; new.approved_at := null;
    elsif staff_call then
      new.registered_by := auth.uid();
      if new.registration_status = 'approved' then new.approved_by := auth.uid(); new.approved_at := now(); end if;
    end if;
  else  -- UPDATE
    if staff_call and not owner then
      if new.registration_status is distinct from old.registration_status then raise exception 'Only the owner can approve registrations'; end if;
      if new.section is distinct from old.section then raise exception 'Only the owner can move a member to another section'; end if;
      if new.member_code is distinct from old.member_code then raise exception 'The member number can''t be changed'; end if;
    end if;
    if new.registration_status = 'approved' and old.registration_status <> 'approved' then
      new.approved_by := auth.uid(); new.approved_at := now();
    end if;
  end if;
  return new;
end $$;

drop trigger if exists members_guard on public.members;
create trigger members_guard before insert or update on public.members
  for each row execute function public.guard_member();

-- Owner can't lock themself out
create or replace function public.guard_staff() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.id = auth.uid() and (not new.active or new.role <> 'owner') and old.role = 'owner' then
    raise exception 'You can''t turn off your own access or change your own role';
  end if;
  if new.role = 'front_desk' and new.section is null then
    raise exception 'Choose the Gents or Ladies section for a receptionist';
  end if;
  new.full_name := trim(new.full_name);
  return new;
end $$;

drop trigger if exists staff_guard on public.staff;
create trigger staff_guard before insert or update on public.staff
  for each row execute function public.guard_staff();

-- =====================================================================
-- Access rules, now section-aware
--   Owner: everything.  Front desk: own section, during its hours.
--   Trainer: reads members (fitness work).
-- =====================================================================
drop policy if exists members_staff_read on public.members;
drop policy if exists members_insert     on public.members;
drop policy if exists members_update     on public.members;
create policy members_staff_read on public.members for select to authenticated
  using (gym_id = my_gym_id() and (is_owner() or has_role('{trainer}') or desk_ok(section)));
create policy members_insert on public.members for insert to authenticated
  with check (gym_id = my_gym_id() and (is_owner() or desk_ok(section)));
create policy members_update on public.members for update to authenticated
  using (gym_id = my_gym_id() and (is_owner() or desk_ok(section)))
  with check (gym_id = my_gym_id() and (is_owner() or desk_ok(section)));

drop policy if exists subs_staff_read on public.subscriptions;
drop policy if exists subs_insert     on public.subscriptions;
drop policy if exists subs_update     on public.subscriptions;
create policy subs_staff_read on public.subscriptions for select to authenticated
  using (gym_id = my_gym_id() and (is_owner() or has_role('{trainer}') or desk_ok(member_section(member_id))));
create policy subs_insert on public.subscriptions for insert to authenticated
  with check (gym_id = my_gym_id() and (is_owner() or desk_ok(member_section(member_id))));
create policy subs_update on public.subscriptions for update to authenticated
  using (gym_id = my_gym_id() and (is_owner() or desk_ok(member_section(member_id))))
  with check (gym_id = my_gym_id());

drop policy if exists pay_read   on public.payments;
drop policy if exists pay_insert on public.payments;
create policy pay_read on public.payments for select to authenticated
  using (gym_id = my_gym_id() and (is_owner() or desk_ok(member_section(member_id))));
create policy pay_insert on public.payments for insert to authenticated
  with check (gym_id = my_gym_id() and (is_owner() or desk_ok(member_section(member_id))));

drop policy if exists att_staff_read on public.attendance;
drop policy if exists att_insert     on public.attendance;
create policy att_staff_read on public.attendance for select to authenticated
  using (gym_id = my_gym_id() and (is_owner() or has_role('{trainer}') or desk_ok(member_section(member_id))));
create policy att_insert on public.attendance for insert to authenticated
  with check (gym_id = my_gym_id() and (is_owner() or desk_ok(member_section(member_id))));

-- Front desk can fill in the health form at registration, but can't read it back
drop policy if exists health_desk_insert on public.health_screening;
create policy health_desk_insert on public.health_screening for insert to authenticated
  with check (gym_id = my_gym_id() and desk_ok(member_section(member_id)));

-- =====================================================================
-- Membership status view (adds section, phone, approval, balance due)
-- =====================================================================
drop view if exists public.member_status;
create view public.member_status with (security_invoker = true) as
select m.id as member_id, m.gym_id, m.section, m.full_name, m.member_code, m.phone, m.gender,
       m.registration_status, m.join_date, m.created_at,
       s.id as subscription_id, p.name as plan_name, s.start_date, s.end_date,
       case
         when m.registration_status = 'pending'  then 'pending'
         when m.registration_status = 'rejected' then 'rejected'
         when s.id is null                       then 'no_plan'
         when s.end_date < current_date          then 'expired'
         when s.end_date <= current_date + 7     then 'expiring_soon'
         else 'active'
       end as status,
       (s.end_date - current_date) as days_left,
       coalesce(s.price + s.admission_fee - (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = s.id), 0) as balance
from public.members m
left join lateral (
  select * from public.subscriptions s
   where s.member_id = m.id and not s.cancelled
   order by s.end_date desc limit 1
) s on true
left join public.plans p on p.id = s.plan_id
where m.active;

grant select on public.member_status to authenticated;

-- =====================================================================
-- End date for a plan starting on a date
-- =====================================================================
create or replace function public.plan_end(p_plan public.plans, p_start date) returns date
language sql immutable as $$
  select case when p_plan.duration_months is not null
              then (p_start + make_interval(months => p_plan.duration_months))::date - 1
              else p_start + p_plan.duration_days - 1 end
$$;

-- =====================================================================
-- Register a new member (one step: member, health form, plan, payment)
-- Runs with the caller's own access rules. Prices come from the plan;
-- only the owner can give a discount.
-- =====================================================================
create or replace function public.register_member(
  p_full_name text, p_phone text, p_section public.gym_section,
  p_date_of_birth date default null,
  p_emergency_name text default null, p_emergency_phone text default null, p_notes text default null,
  p_blood_pressure text default null, p_conditions text default null, p_injuries text default null, p_medications text default null,
  p_plan uuid default null, p_start date default null,
  p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method public.payment_method default 'cash'
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  g gyms; m members; pl plans; sub subscriptions; pay payments;
  v_price numeric; v_adm numeric; v_start date := coalesce(p_start, current_date);
begin
  if gid is null then raise exception 'Your login isn''t linked to a gym'; end if;
  select * into g from gyms where id = gid;
  if coalesce(trim(p_phone), '') = '' then raise exception 'Enter a phone number'; end if;

  insert into members (gym_id, full_name, phone, section, date_of_birth, emergency_contact_name, emergency_contact_phone, notes)
  values (gid, p_full_name, p_phone, p_section, p_date_of_birth, nullif(trim(p_emergency_name), ''), nullif(trim(p_emergency_phone), ''), nullif(trim(p_notes), ''))
  returning * into m;

  if coalesce(p_blood_pressure, p_conditions, p_injuries, p_medications) is not null then
    insert into health_screening (member_id, gym_id, blood_pressure, conditions, injuries, medications, updated_by)
    values (m.id, gid, nullif(trim(p_blood_pressure), ''), nullif(trim(p_conditions), ''), nullif(trim(p_injuries), ''), nullif(trim(p_medications), ''), auth.uid());
  end if;

  if p_plan is not null then
    select * into pl from plans where id = p_plan and gym_id = gid and active;
    if not found then raise exception 'Choose a membership plan'; end if;
    v_price := case when is_owner() then coalesce(p_price, pl.price) else pl.price end;
    v_adm   := case when is_owner() then coalesce(p_admission, g.admission_fee) else g.admission_fee end;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by)
    values (gid, m.id, pl.id, v_start, plan_end(pl, v_start), v_price, v_adm, auth.uid())
    returning * into sub;

    if coalesce(p_amount, 0) > 0 then
      insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
      values (gid, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Registration')
      returning * into pay;
    end if;
  end if;

  return jsonb_build_object(
    'member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section,
    'registration_status', m.registration_status,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date,
    'price', sub.price, 'admission_fee', sub.admission_fee,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', coalesce(sub.price + sub.admission_fee, 0) - coalesce(pay.amount, 0));
end $$;

-- =====================================================================
-- Renew an existing member (a previous member coming back, or extending)
-- Starts the day after the current plan ends if it's still running.
-- =====================================================================
create or replace function public.renew_member(
  p_member uuid, p_plan uuid, p_start date default null,
  p_price numeric default null, p_amount numeric default null, p_method public.payment_method default 'cash'
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  m members; pl plans; sub subscriptions; pay payments; last_end date; v_start date;
begin
  select * into m from members where id = p_member and gym_id = gid;
  if not found then raise exception 'Member not found'; end if;
  if m.registration_status = 'rejected' then raise exception 'This registration was rejected'; end if;
  select * into pl from plans where id = p_plan and gym_id = gid and active;
  if not found then raise exception 'Choose a membership plan'; end if;

  select max(end_date) into last_end from subscriptions where member_id = m.id and not cancelled;
  v_start := coalesce(p_start, case when last_end >= current_date then last_end + 1 else current_date end);

  if not m.active then update members set active = true where id = m.id; end if;

  insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by)
  values (gid, m.id, pl.id, v_start, plan_end(pl, v_start),
          case when is_owner() then coalesce(p_price, pl.price) else pl.price end, 0, auth.uid())
  returning * into sub;

  if coalesce(p_amount, 0) > 0 then
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
    values (gid, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Renewal')
    returning * into pay;
  end if;

  return jsonb_build_object(
    'member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section,
    'registration_status', m.registration_status,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date,
    'price', sub.price, 'admission_fee', 0,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', sub.price - coalesce(pay.amount, 0));
end $$;

grant execute on function public.register_member, public.renew_member, public.desk_status,
  public.my_section, public.section_open, public.desk_ok, public.member_section to authenticated;
