-- TEST PROJECT ONLY. Builds an empty test copy of the Giants Gym database with made-up members.
-- It stops at once if a gym database is already there, so it can't touch the live one.
do $$ begin
  if to_regclass('public.gyms') is not null or to_regclass('public.members') is not null then
    raise exception 'STOP: this project already has a gym database. Nothing was changed. Open the TEST project and run it there.';
  end if;
end $$;
drop table if exists pg_temp.test_logins;
create temp table test_logins (n int, who text, sign_in text, secret text);
-- one confirmed login
create or replace function pg_temp.make_login(p_email text, p_password text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', p_email,
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v::text, v, jsonb_build_object('sub', v, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  return v;
end $$;


-- ===== 001_initial_schema.sql =====
-- =====================================================================
-- Giants Gym app: initial database setup (Phase 1 + tables for later)
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run
--
-- Multi-gym ready: every row carries gym_id, and row-level security
-- makes sure each user only ever sees data from their own gym.
-- =====================================================================

-- ---------- Types ----------------------------------------------------
create type public.staff_role     as enum ('owner', 'front_desk', 'trainer', 'manager', 'worker');
create type public.payment_method as enum ('cash', 'bank_transfer', 'jazzcash', 'easypaisa', 'card', 'other');
create type public.checkin_method as enum ('qr', 'manual', 'biometric');

-- ---------- Core tables ----------------------------------------------
create table public.gyms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  logo_url    text,
  address     text,
  phone       text,
  created_at  timestamptz not null default now()
);

-- One row per staff login. id = the Supabase auth user id.
create table public.staff (
  id          uuid primary key references auth.users(id) on delete cascade,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  full_name   text not null,
  phone       text,
  role        public.staff_role not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.members (
  id                       uuid primary key default gen_random_uuid(),
  gym_id                   uuid not null references public.gyms(id) on delete cascade,
  user_id                  uuid unique references auth.users(id) on delete set null, -- member app login (optional)
  member_code              text,                                   -- e.g. GG-0001, printed on card / QR
  full_name                text not null,
  phone                    text,
  gender                   text check (gender in ('male', 'female', 'other')),
  date_of_birth            date,
  photo_url                text,
  emergency_contact_name   text,
  emergency_contact_phone  text,
  join_date                date not null default current_date,
  notes                    text,
  active                   boolean not null default true,
  created_at               timestamptz not null default now(),
  unique (gym_id, member_code)
);

-- Private: owner + the member's assigned trainer only (front desk cannot see)
create table public.health_screening (
  member_id       uuid primary key references public.members(id) on delete cascade,
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  blood_pressure  text,
  conditions      text,
  injuries        text,
  medications     text,
  notes           text,
  updated_by      uuid references auth.users(id),
  updated_at      timestamptz not null default now()
);

create table public.plans (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  name           text not null,                 -- e.g. "Monthly", "Quarterly + PT"
  duration_days  int  not null check (duration_days > 0),
  price          numeric(10,2) not null check (price >= 0),
  includes_pt    boolean not null default false,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create table public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  plan_id     uuid not null references public.plans(id),
  trainer_id  uuid references public.staff(id) on delete set null,
  start_date  date not null default current_date,
  end_date    date not null,
  price       numeric(10,2) not null check (price >= 0),  -- price agreed at signup (discounts allowed)
  cancelled   boolean not null default false,
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);

create table public.payments (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null references public.gyms(id) on delete cascade,
  member_id        uuid not null references public.members(id) on delete cascade,
  subscription_id  uuid references public.subscriptions(id) on delete set null,
  amount           numeric(10,2) not null check (amount > 0),
  method           public.payment_method not null default 'cash',
  receipt_no       bigint generated always as identity,
  note             text,
  received_by      uuid references auth.users(id),
  paid_at          timestamptz not null default now()
);

create table public.attendance (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  member_id      uuid not null references public.members(id) on delete cascade,
  checked_in_at  timestamptz not null default now(),
  method         public.checkin_method not null default 'qr',
  recorded_by    uuid references auth.users(id)
);

-- ---------- Fitness tables (Phase 4, created now) --------------------
-- gym_id NULL = shared default exercise, visible to every gym
create table public.exercises (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid references public.gyms(id) on delete cascade,
  name          text not null,
  muscle_group  text,
  equipment     text,
  instructions  text,
  video_url     text,
  created_at    timestamptz not null default now()
);

create table public.workout_plans (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  trainer_id  uuid references public.staff(id) on delete set null,
  name        text not null,
  notes       text,
  start_date  date not null default current_date,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.workout_plan_items (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  plan_id       uuid not null references public.workout_plans(id) on delete cascade,
  day_number    int  not null check (day_number between 1 and 7),
  exercise_id   uuid not null references public.exercises(id),
  sets          int  check (sets > 0),
  reps          text,               -- "10" or "8-12"
  weight_kg     numeric(6,2),
  rest_seconds  int,
  sort_order    int not null default 0,
  notes         text
);

create table public.workout_logs (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  member_id     uuid not null references public.members(id) on delete cascade,
  plan_item_id  uuid references public.workout_plan_items(id) on delete set null,
  exercise_id   uuid not null references public.exercises(id),
  logged_on     date not null default current_date,
  set_number    int,
  reps          int,
  weight_kg     numeric(6,2),
  created_at    timestamptz not null default now()
);

create table public.measurements (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  member_id     uuid not null references public.members(id) on delete cascade,
  measured_on   date not null default current_date,
  weight_kg     numeric(5,2),
  height_cm     numeric(5,1),
  body_fat_pct  numeric(4,1),
  chest_cm      numeric(5,1),
  waist_cm      numeric(5,1),
  arms_cm       numeric(5,1),
  thighs_cm     numeric(5,1),
  recorded_by   uuid references auth.users(id),
  created_at    timestamptz not null default now()
);

create table public.diet_plans (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  trainer_id  uuid references public.staff(id) on delete set null,
  title       text not null,
  content     text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------- Indexes --------------------------------------------------
create index on public.staff (gym_id);
create index on public.members (gym_id);
create index on public.subscriptions (gym_id, member_id);
create index on public.subscriptions (gym_id, end_date);
create index on public.payments (gym_id, paid_at);
create index on public.attendance (gym_id, checked_in_at);
create index on public.attendance (member_id, checked_in_at);
create index on public.workout_plans (member_id);
create index on public.workout_plan_items (plan_id);
create index on public.workout_logs (member_id, logged_on);
create index on public.measurements (member_id, measured_on);

-- ---------- Helper functions (who is logged in?) ---------------------
create or replace function public.my_staff_role() returns public.staff_role
language sql stable security definer set search_path = public as $$
  select role from staff where id = auth.uid() and active
$$;

create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from members where user_id = auth.uid() and active
$$;

create or replace function public.my_gym_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select gym_id from staff   where id = auth.uid()      and active),
    (select gym_id from members where user_id = auth.uid() and active)
  )
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_staff_role() = 'owner', false)
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select my_staff_role() is not null
$$;

create or replace function public.has_role(roles public.staff_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_staff_role() = any(roles), false)
$$;

-- Trainer is "assigned" if they're on a current subscription or a workout plan
create or replace function public.is_my_trainee(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from subscriptions s
                 where s.member_id = m and s.trainer_id = auth.uid()
                   and not s.cancelled and s.end_date >= current_date)
      or exists (select 1 from workout_plans w
                 where w.member_id = m and w.trainer_id = auth.uid() and w.active)
$$;

-- ---------- Row-level security ---------------------------------------
alter table public.gyms               enable row level security;
alter table public.staff              enable row level security;
alter table public.members            enable row level security;
alter table public.health_screening   enable row level security;
alter table public.plans              enable row level security;
alter table public.subscriptions      enable row level security;
alter table public.payments           enable row level security;
alter table public.attendance         enable row level security;
alter table public.exercises          enable row level security;
alter table public.workout_plans      enable row level security;
alter table public.workout_plan_items enable row level security;
alter table public.workout_logs       enable row level security;
alter table public.measurements       enable row level security;
alter table public.diet_plans         enable row level security;

-- gyms: everyone in the gym can read it; only owner edits
create policy gyms_read   on public.gyms for select to authenticated using (id = my_gym_id());
create policy gyms_update on public.gyms for update to authenticated using (id = my_gym_id() and is_owner()) with check (id = my_gym_id());

-- staff: staff see colleagues; owner manages staff
create policy staff_read  on public.staff for select to authenticated using (gym_id = my_gym_id() and (is_staff() or id = auth.uid()));
create policy staff_owner on public.staff for all    to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());

-- members: all staff read; owner + front desk add/edit; owner deletes; member sees self
create policy members_staff_read on public.members for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy members_self_read  on public.members for select to authenticated using (user_id = auth.uid());
create policy members_insert     on public.members for insert to authenticated with check (gym_id = my_gym_id() and has_role('{owner,front_desk}'));
create policy members_update     on public.members for update to authenticated using (gym_id = my_gym_id() and has_role('{owner,front_desk}')) with check (gym_id = my_gym_id());
create policy members_delete     on public.members for delete to authenticated using (gym_id = my_gym_id() and is_owner());

-- health_screening: owner + assigned trainer; member can read own
create policy health_owner   on public.health_screening for all    to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id());
create policy health_trainer on public.health_screening for all    to authenticated using (gym_id = my_gym_id() and has_role('{trainer}') and is_my_trainee(member_id)) with check (gym_id = my_gym_id() and is_my_trainee(member_id));
create policy health_self    on public.health_screening for select to authenticated using (member_id = my_member_id());

-- plans: everyone in gym reads; only owner sets prices
create policy plans_read  on public.plans for select to authenticated using (gym_id = my_gym_id());
create policy plans_owner on public.plans for all    to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id());

-- subscriptions: staff read; owner + front desk create/edit; member sees own
create policy subs_staff_read on public.subscriptions for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy subs_self_read  on public.subscriptions for select to authenticated using (member_id = my_member_id());
create policy subs_insert     on public.subscriptions for insert to authenticated with check (gym_id = my_gym_id() and has_role('{owner,front_desk}'));
create policy subs_update     on public.subscriptions for update to authenticated using (gym_id = my_gym_id() and has_role('{owner,front_desk}')) with check (gym_id = my_gym_id());
create policy subs_delete     on public.subscriptions for delete to authenticated using (gym_id = my_gym_id() and is_owner());

-- payments: owner + front desk record/read; only owner corrects or deletes; member sees own
create policy pay_read     on public.payments for select to authenticated using (gym_id = my_gym_id() and has_role('{owner,front_desk}'));
create policy pay_self     on public.payments for select to authenticated using (member_id = my_member_id());
create policy pay_insert   on public.payments for insert to authenticated with check (gym_id = my_gym_id() and has_role('{owner,front_desk}'));
create policy pay_update   on public.payments for update to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id());
create policy pay_delete   on public.payments for delete to authenticated using (gym_id = my_gym_id() and is_owner());

-- attendance: staff check members in; member sees own history
create policy att_staff_read on public.attendance for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy att_self_read  on public.attendance for select to authenticated using (member_id = my_member_id());
create policy att_insert     on public.attendance for insert to authenticated with check (gym_id = my_gym_id() and is_staff());
create policy att_delete     on public.attendance for delete to authenticated using (gym_id = my_gym_id() and is_owner());

-- exercises: shared defaults + own gym's; owner/trainer add their own
create policy ex_read  on public.exercises for select to authenticated using (gym_id is null or gym_id = my_gym_id());
create policy ex_write on public.exercises for all    to authenticated using (gym_id = my_gym_id() and has_role('{owner,trainer}')) with check (gym_id = my_gym_id());

-- workout plans, items, measurements, diet: owner/trainer manage; member reads own
create policy wp_staff on public.workout_plans for all    to authenticated using (gym_id = my_gym_id() and has_role('{owner,trainer}')) with check (gym_id = my_gym_id());
create policy wp_self  on public.workout_plans for select to authenticated using (member_id = my_member_id());

create policy wpi_staff on public.workout_plan_items for all    to authenticated using (gym_id = my_gym_id() and has_role('{owner,trainer}')) with check (gym_id = my_gym_id());
create policy wpi_self  on public.workout_plan_items for select to authenticated using (exists (select 1 from workout_plans p where p.id = plan_id and p.member_id = my_member_id()));

create policy meas_staff on public.measurements for all    to authenticated using (gym_id = my_gym_id() and has_role('{owner,trainer}')) with check (gym_id = my_gym_id());
create policy meas_self  on public.measurements for select to authenticated using (member_id = my_member_id());

create policy diet_staff on public.diet_plans for all    to authenticated using (gym_id = my_gym_id() and has_role('{owner,trainer}')) with check (gym_id = my_gym_id());
create policy diet_self  on public.diet_plans for select to authenticated using (member_id = my_member_id());

-- workout logs: member logs own sets; owner/trainer can read and fix
create policy log_self_all on public.workout_logs for all to authenticated using (member_id = my_member_id()) with check (member_id = my_member_id() and gym_id = my_gym_id());
create policy log_staff    on public.workout_logs for all to authenticated using (gym_id = my_gym_id() and has_role('{owner,trainer}')) with check (gym_id = my_gym_id());

-- ---------- Membership status view (for expiry list & dashboard) -----
create view public.member_status with (security_invoker = true) as
select m.id as member_id,
       m.gym_id,
       m.full_name,
       m.member_code,
       s.id   as subscription_id,
       p.name as plan_name,
       s.start_date,
       s.end_date,
       case
         when s.id is null                          then 'no_plan'
         when s.end_date < current_date             then 'expired'
         when s.end_date <= current_date + 7        then 'expiring_soon'
         else 'active'
       end as status,
       (s.end_date - current_date) as days_left
from public.members m
left join lateral (
  select * from public.subscriptions s
  where s.member_id = m.id and not s.cancelled
  order by s.end_date desc
  limit 1
) s on true
left join public.plans p on p.id = s.plan_id
where m.active;

-- ---------- App access (logged-in users only; RLS above still applies) -
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- ---------- Your gym --------------------------------------------------
insert into public.gyms (name) values ('Giants Gym');

-- A few starter exercises shared by all gyms
insert into public.exercises (gym_id, name, muscle_group, equipment) values
  (null, 'Barbell Bench Press',   'Chest',     'Barbell'),
  (null, 'Incline Dumbbell Press','Chest',     'Dumbbells'),
  (null, 'Push-up',               'Chest',     'Bodyweight'),
  (null, 'Back Squat',            'Legs',      'Barbell'),
  (null, 'Leg Press',             'Legs',      'Machine'),
  (null, 'Romanian Deadlift',     'Hamstrings','Barbell'),
  (null, 'Deadlift',              'Back',      'Barbell'),
  (null, 'Lat Pulldown',          'Back',      'Cable'),
  (null, 'Seated Cable Row',      'Back',      'Cable'),
  (null, 'Pull-up',               'Back',      'Bodyweight'),
  (null, 'Overhead Press',        'Shoulders', 'Barbell'),
  (null, 'Lateral Raise',         'Shoulders', 'Dumbbells'),
  (null, 'Barbell Curl',          'Biceps',    'Barbell'),
  (null, 'Triceps Pushdown',      'Triceps',   'Cable'),
  (null, 'Plank',                 'Core',      'Bodyweight'),
  (null, 'Treadmill',             'Cardio',    'Machine');


-- ===== the test administrator =====
do $$
declare pw text := 'test-' || encode(extensions.gen_random_bytes(5), 'hex');
begin
  insert into public.staff (id, gym_id, full_name, role)
  select pg_temp.make_login('admin@test.giantsgym.app', pw), id, 'Test Administrator', 'owner' from public.gyms limit 1;
  insert into test_logins values (1, 'Staff app: administrator', 'admin@test.giantsgym.app', pw);
end $$;


-- ===== 003_sections_and_registration.sql =====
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


-- ===== 004_service_access.sql =====
-- =====================================================================
-- Giants Gym: give Supabase's own server account (used by the
-- gym-staff-admin function) access to the gym tables.
-- Fixes "Only the gym owner can manage logins (code 403)" when adding staff.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again.
-- =====================================================================
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Tables added later get the same access automatically
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;


-- ===== 005_manager_role.sql =====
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


-- ===== 006_staff_management.sql =====
-- =====================================================================
-- Giants Gym: staff management
--   Roster: weekly shifts + changes for single dates (holidays, swaps)
--   Attendance: staff scan the gym's attendance QR when they arrive and
--     leave; owner/manager can correct a day by hand. Every record keeps
--     its source ('qr', 'manual', 'device') so a fingerprint machine can
--     be added later.
--   Leave: staff request, owner/manager approve or decline (paid/unpaid).
--   Pay (owner only): monthly salary, cuts for absences, unpaid leave and
--     repeated lateness.
--   Who manages whom: the owner manages everyone; a manager manages
--     receptionists and trainers. Staff see only their own records.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-005 first. Safe to run again.)
-- =====================================================================

-- Today's date in the gym's own time zone
create or replace function public.gym_today(p_gym uuid default null) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from gyms where id = coalesce(p_gym, my_gym_id())), 'Asia/Karachi'))::date
$$;

-- Can I change this person's roster, attendance and leave?
create or replace function public.manages_staff(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff t
                  where t.id = p_staff and t.gym_id = my_gym_id()
                    and (is_owner() or (is_manager() and t.role::text in ('front_desk', 'trainer'))))
$$;

-- Can I see this person's roster, attendance and leave? (themself, or owner/manager)
create or replace function public.sees_staff(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_staff = auth.uid()
      or (is_boss() and exists (select 1 from staff t where t.id = p_staff and t.gym_id = my_gym_id()))
$$;

-- ---------- Tables ----------------------------------------------------
-- weekly pattern: one row per working weekday (0 = Sunday ... 6 = Saturday); no row = day off
create table if not exists public.staff_shifts (
  staff_id   uuid not null references public.staff(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  weekday    int  not null check (weekday between 0 and 6),
  start_time time not null,
  end_time   time not null,
  primary key (staff_id, weekday)
);

-- a change for one date: a different shift, or a day off
create table if not exists public.staff_roster_changes (
  staff_id   uuid not null references public.staff(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  on_date    date not null,
  off        boolean not null default false,
  start_time time,
  end_time   time,
  note       text,
  primary key (staff_id, on_date)
);

create table if not exists public.staff_attendance (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references public.staff(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  work_date  date not null,
  check_in   timestamptz,
  check_out  timestamptz,
  source     text not null default 'qr' check (source in ('qr', 'manual', 'device')),
  note       text,
  marked_by  uuid,
  updated_at timestamptz not null default now(),
  unique (staff_id, work_date)
);
create index if not exists staff_attendance_gym_date_idx on public.staff_attendance (gym_id, work_date);

create table if not exists public.staff_leave (
  id            uuid primary key default gen_random_uuid(),
  staff_id      uuid not null references public.staff(id) on delete cascade,
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  from_date     date not null,
  to_date       date not null,
  paid          boolean not null default true,
  reason        text,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists staff_leave_staff_idx on public.staff_leave (staff_id, from_date);

-- late and pay rules, one row per gym (everyone on staff can read them)
create table if not exists public.staff_rules (
  gym_id         uuid primary key references public.gyms(id) on delete cascade,
  late_grace_min int  not null default 15 check (late_grace_min between 0 and 240),
  lates_per_cut  int  not null default 3  check (lates_per_cut between 0 and 31),
  track_from     date not null default current_date      -- days before this aren't counted as absent
);

-- the secret in the printed attendance QR, one per gym
create table if not exists public.staff_qr (
  gym_id  uuid primary key references public.gyms(id) on delete cascade,
  code    text not null default replace(gen_random_uuid()::text, '-', ''),
  made_at timestamptz not null default now()
);

-- salaries (owner only)
create table if not exists public.staff_pay (
  staff_id       uuid primary key references public.staff(id) on delete cascade,
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  monthly_salary numeric(12,2) not null default 0 check (monthly_salary >= 0),
  updated_at     timestamptz not null default now()
);

insert into public.staff_rules (gym_id, track_from) select id, gym_today(id) from public.gyms on conflict do nothing;
insert into public.staff_qr (gym_id) select id from public.gyms on conflict do nothing;

-- new gyms get their rules and QR automatically
create or replace function public.gym_staff_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into staff_rules (gym_id) values (new.id) on conflict do nothing;
  insert into staff_qr (gym_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists gyms_staff_defaults on public.gyms;
create trigger gyms_staff_defaults after insert on public.gyms for each row execute function public.gym_staff_defaults();

-- gym_id is always the staff member's own gym (the app doesn't need to send it)
create or replace function public.fill_staff_gym() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.gym_id := (select gym_id from staff where id = new.staff_id);
  if new.gym_id is null then raise exception 'Unknown staff member'; end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['staff_shifts', 'staff_roster_changes', 'staff_attendance', 'staff_leave', 'staff_pay'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_gym', t);
    execute format('create trigger %I before insert or update of staff_id on public.%I for each row execute function public.fill_staff_gym()', t || '_gym', t);
  end loop;
end $$;

create or replace function public.stamp_staff_attendance() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if auth.uid() is not null then new.marked_by := auth.uid(); end if;
  if new.check_out is not null and new.check_in is not null and new.check_out <= new.check_in then
    raise exception 'Check-out must be after check-in';
  end if;
  return new;
end $$;
drop trigger if exists staff_attendance_stamp on public.staff_attendance;
create trigger staff_attendance_stamp before insert or update on public.staff_attendance
  for each row execute function public.stamp_staff_attendance();

-- ---------- Leave: staff ask; owner/manager decide ----------
create or replace function public.guard_staff_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.staff_id <> auth.uid() and manages_staff(new.staff_id) then
    if tg_op = 'INSERT' and new.status = 'pending' then new.status := 'approved'; end if;   -- leave entered by owner/manager is approved
    if new.status in ('approved', 'declined') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
      new.decided_by := auth.uid(); new.decided_at := now();
    end if;
    return new;
  end if;
  if new.staff_id <> auth.uid() then raise exception 'You can only request leave for yourself'; end if;
  if tg_op = 'INSERT' then
    if new.from_date < gym_today() then raise exception 'Leave can only be requested from today onwards'; end if;
    new.status := 'pending'; new.paid := true; new.decided_by := null; new.decided_at := null; new.decision_note := null; new.created_at := now();
    return new;
  end if;
  if old.status <> 'pending' then raise exception 'This leave has already been decided'; end if;
  if new.status not in ('pending', 'cancelled') then raise exception 'Only the administrator or a manager can approve or decline leave'; end if;
  new.paid := old.paid; new.decided_by := old.decided_by; new.decided_at := old.decided_at; new.decision_note := old.decision_note;
  return new;
end $$;
drop trigger if exists staff_leave_guard on public.staff_leave;
create trigger staff_leave_guard before insert or update on public.staff_leave
  for each row execute function public.guard_staff_leave();

-- ---------- Access rules ----------
alter table public.staff_shifts         enable row level security;
alter table public.staff_roster_changes enable row level security;
alter table public.staff_attendance     enable row level security;
alter table public.staff_leave          enable row level security;
alter table public.staff_rules          enable row level security;
alter table public.staff_qr             enable row level security;
alter table public.staff_pay            enable row level security;

do $$ declare t text; begin
  foreach t in array array['staff_shifts', 'staff_roster_changes', 'staff_attendance'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for select to authenticated using (gym_id = my_gym_id() and sees_staff(staff_id))', t || '_read', t);
    execute format('create policy %I on public.%I for all to authenticated using (manages_staff(staff_id)) with check (manages_staff(staff_id))', t || '_write', t);
  end loop;
end $$;

drop policy if exists staff_leave_read   on public.staff_leave;
drop policy if exists staff_leave_insert on public.staff_leave;
drop policy if exists staff_leave_update on public.staff_leave;
drop policy if exists staff_leave_delete on public.staff_leave;
create policy staff_leave_read   on public.staff_leave for select to authenticated using (gym_id = my_gym_id() and sees_staff(staff_id));
create policy staff_leave_insert on public.staff_leave for insert to authenticated with check (staff_id = auth.uid() or manages_staff(staff_id));
create policy staff_leave_update on public.staff_leave for update to authenticated
  using (staff_id = auth.uid() or manages_staff(staff_id)) with check (staff_id = auth.uid() or manages_staff(staff_id));
create policy staff_leave_delete on public.staff_leave for delete to authenticated using (manages_staff(staff_id) and staff_id <> auth.uid());

drop policy if exists staff_rules_read  on public.staff_rules;
drop policy if exists staff_rules_owner on public.staff_rules;
create policy staff_rules_read  on public.staff_rules for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy staff_rules_owner on public.staff_rules for update to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());

drop policy if exists staff_qr_boss on public.staff_qr;
create policy staff_qr_boss on public.staff_qr for all to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id() and is_boss());

drop policy if exists staff_pay_owner on public.staff_pay;
create policy staff_pay_owner on public.staff_pay for all to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());

grant select, insert, update, delete on public.staff_shifts, public.staff_roster_changes, public.staff_attendance,
  public.staff_leave, public.staff_rules, public.staff_qr, public.staff_pay to authenticated;
grant all on public.staff_shifts, public.staff_roster_changes, public.staff_attendance,
  public.staff_leave, public.staff_rules, public.staff_qr, public.staff_pay to service_role;

-- ---------- Scanning the attendance QR ----------
-- first scan of the day checks in, the next checks out. Works outside section hours too.
create or replace function public.staff_punch(p_code text)
returns table (action text, at timestamptz, checked_in timestamptz)
language plpgsql security definer set search_path = public as $$
declare me staff; d date; a staff_attendance;
begin
  select * into me from staff where id = auth.uid() and active;
  if not found then raise exception 'Sign in with your staff login first'; end if;
  if p_code is distinct from (select q.code from staff_qr q where q.gym_id = me.gym_id) then
    raise exception 'This isn''t the gym''s current attendance QR code. It may be an old print; ask the administrator or manager for the new one.';
  end if;
  d := gym_today(me.gym_id);
  select * into a from staff_attendance where staff_id = me.id and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, work_date, check_in, source) values (me.id, d, now(), 'qr') returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_in is null then
    update staff_attendance set check_in = now(), source = 'qr' where id = a.id returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_out is null then
    if now() - a.check_in < interval '2 minutes' then
      return query select 'already_in'::text, a.check_in, a.check_in; return;
    end if;
    update staff_attendance set check_out = now() where id = a.id returning * into a;
    return query select 'out'::text, a.check_out, a.check_in; return;
  end if;
  return query select 'done'::text, a.check_out, a.check_in;
end $$;
revoke all on function public.staff_punch(text) from public, anon;
grant execute on function public.staff_punch(text) to authenticated;

-- Who is on duty today (names and shift times only), for everyone on staff
create or replace function public.staff_on_duty()
returns table (staff_id uuid, full_name text, role text, start_time time, end_time time, on_leave boolean, checked_in boolean)
language sql stable security definer set search_path = public as $$
  with d as (select gym_today() as day)
  select p.id, p.full_name, p.role::text,
         coalesce(c.start_time, s.start_time), coalesce(c.end_time, s.end_time),
         exists (select 1 from staff_leave l, d where l.staff_id = p.id and l.status = 'approved' and d.day between l.from_date and l.to_date),
         exists (select 1 from staff_attendance a, d where a.staff_id = p.id and a.work_date = d.day and a.check_in is not null)
  from staff p cross join d
  left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from d.day)::int
  left join staff_roster_changes c on c.staff_id = p.id and c.on_date = d.day
  where p.active and p.gym_id = my_gym_id() and is_staff()
    and (case when c.staff_id is not null then not c.off else s.staff_id is not null end)
  order by 4, 2
$$;
revoke all on function public.staff_on_duty() from public, anon;
grant execute on function public.staff_on_duty() to authenticated;

grant execute on function public.gym_today, public.manages_staff, public.sees_staff to authenticated;


-- ===== 007_whatsapp.sql =====
-- =====================================================================
-- Giants Gym: WhatsApp message log
-- Records each message sent from the WhatsApp screen (who it went to,
-- what it said, who sent it), so you can see recent messages.
-- Administrator and managers see all; receptionists see their own.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- =====================================================================

create table if not exists public.whatsapp_messages (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  campaign_id uuid not null,
  member_id   uuid references public.members(id) on delete cascade,
  phone       text not null,
  body        text not null,
  sent_by     uuid default auth.uid() references auth.users(id),
  sent_at     timestamptz not null default now()
);
create index if not exists whatsapp_messages_gym_idx    on public.whatsapp_messages (gym_id, sent_at desc);
create index if not exists whatsapp_messages_member_idx on public.whatsapp_messages (member_id);

alter table public.whatsapp_messages enable row level security;

drop policy if exists wa_read on public.whatsapp_messages;
create policy wa_read on public.whatsapp_messages for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or sent_by = auth.uid()));

drop policy if exists wa_log on public.whatsapp_messages;
create policy wa_log on public.whatsapp_messages for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and sent_by = auth.uid());

grant select, insert on public.whatsapp_messages to authenticated;
grant all on public.whatsapp_messages to service_role;

-- Done. You should see "Success. No rows returned".


-- ===== 008_community_link.sql =====
-- =====================================================================
-- Giants Gym: WhatsApp community link (Settings -> WhatsApp community)
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- =====================================================================
alter table public.gyms add column if not exists whatsapp_community_url text;
update public.gyms set whatsapp_community_url = 'https://chat.whatsapp.com/KQdZ7ahp98YH2Xs5t7SlWZ'
 where whatsapp_community_url is null;

-- the link is a gym detail: only the administrator changes it
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_owner() then
    if new.require_approval is distinct from old.require_approval
       or new.name is distinct from old.name or new.address is distinct from old.address or new.phone is distinct from old.phone
       or new.logo_url is distinct from old.logo_url or new.timezone is distinct from old.timezone
       or new.member_prefix is distinct from old.member_prefix
       or new.whatsapp_community_url is distinct from old.whatsapp_community_url then
      raise exception 'Only the administrator can change the gym details and the approval switch';
    end if;
  end if;
  return new;
end $$;


-- ===== 009_paper_forms.sql =====
-- =====================================================================
-- Giants Gym: scanning paper receipts and membership forms
--   • Staff photograph a filled paper form; the app reads what it can.
--   • If something is unclear, staff send it to the administrator to check.
--   • The photo is kept (private storage) and attached to the member.
--   • Members get Father's name, CNIC and Address (from the membership form).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-008 first. Safe to run again.)
-- =====================================================================

alter table public.members
  add column if not exists father_name text,
  add column if not exists cnic        text,
  add column if not exists address     text;

create table if not exists public.paper_scans (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  kind        text not null default 'receipt' check (kind in ('receipt', 'membership_form', 'other')),
  image_path  text not null,                       -- in the private 'paper-forms' storage bucket
  fields      jsonb not null default '{}'::jsonb,  -- what was read / typed, with flags
  raw_text    text,
  status      text not null default 'to_check' check (status in ('to_check', 'done', 'discarded')),
  section     public.gym_section,
  member_id   uuid references public.members(id) on delete set null,
  note        text,                                -- message from staff to the administrator
  created_by  uuid default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now(),
  checked_by  uuid references auth.users(id),
  checked_at  timestamptz
);
create index if not exists paper_scans_gym_status_idx on public.paper_scans (gym_id, status, created_at desc);
create index if not exists paper_scans_member_idx on public.paper_scans (member_id);

alter table public.paper_scans enable row level security;

-- Administrator/manager see all; staff see what they scanned and forms attached to members they can see
drop policy if exists scans_read   on public.paper_scans;
drop policy if exists scans_insert on public.paper_scans;
drop policy if exists scans_update on public.paper_scans;
drop policy if exists scans_delete on public.paper_scans;
create policy scans_read on public.paper_scans for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or created_by = auth.uid()
         or (member_id is not null and desk_ok(member_section(member_id)))));
create policy scans_insert on public.paper_scans for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and created_by = auth.uid());
create policy scans_update on public.paper_scans for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or created_by = auth.uid()))
  with check (gym_id = my_gym_id());
create policy scans_delete on public.paper_scans for delete to authenticated
  using (gym_id = my_gym_id() and is_boss());

create or replace function public.stamp_paper_scan() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('done', 'discarded') then
    new.checked_by := auth.uid(); new.checked_at := now();
  end if;
  return new;
end $$;
drop trigger if exists paper_scans_stamp on public.paper_scans;
create trigger paper_scans_stamp before update on public.paper_scans for each row execute function public.stamp_paper_scan();

grant select, insert, update, delete on public.paper_scans to authenticated;
grant all on public.paper_scans to service_role;

-- ---------- Private photo storage: one folder per gym ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('paper-forms', 'paper-forms', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "paper forms read"   on storage.objects;
drop policy if exists "paper forms upload" on storage.objects;
drop policy if exists "paper forms delete" on storage.objects;
create policy "paper forms read" on storage.objects for select to authenticated
  using (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());
create policy "paper forms upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());
create policy "paper forms delete" on storage.objects for delete to authenticated
  using (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_boss());

-- Done. You should see "Success. No rows returned".


-- ===== 010_section_plans.sql =====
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


-- ===== 011_tasks.sql =====
-- =====================================================================
-- Giants Gym: tasks for staff
--   • The administrator gives tasks to anyone; a manager gives tasks to
--     receptionists and trainers (and themself).
--   • Staff see their own tasks, tick them done and can write a reply.
--   • New tasks appear on the staff member's screen straight away.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-010 first. Safe to run again.)
-- =====================================================================

create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  title       text not null check (length(trim(title)) > 0),
  details     text not null default '',
  assigned_to uuid not null references public.staff(id) on delete cascade,
  created_by  uuid default auth.uid() references auth.users(id),
  due_date    date not null default public.gym_today(),
  urgent      boolean not null default false,
  status      text not null default 'open' check (status in ('open', 'done')),
  done_at     timestamptz,
  reply       text,                                   -- the staff member's note back
  created_at  timestamptz not null default now()
);
create index if not exists tasks_gym_status_idx on public.tasks (gym_id, status, due_date);
create index if not exists tasks_assigned_idx on public.tasks (assigned_to, status);

-- Staff can only tick their own tasks done (or reopen) and write a reply; they can't change the task
create or replace function public.guard_task() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and old.assigned_to = auth.uid() and not (is_owner() or old.created_by = auth.uid() or manages_staff(old.assigned_to)) then
    if (new.title, new.details, new.assigned_to, new.created_by, new.due_date, new.urgent, new.created_at, new.gym_id)
       is distinct from (old.title, old.details, old.assigned_to, old.created_by, old.due_date, old.urgent, old.created_at, old.gym_id) then
      raise exception 'Only the person who gave the task can change it';
    end if;
  end if;
  new.title := trim(new.title);
  new.done_at := case when new.status = 'done' then coalesce(case when tg_op = 'UPDATE' and old.status = 'done' then old.done_at end, now()) else null end;
  return new;
end $$;
drop trigger if exists tasks_guard on public.tasks;
create trigger tasks_guard before insert or update on public.tasks for each row execute function public.guard_task();

alter table public.tasks enable row level security;

drop policy if exists tasks_read   on public.tasks;
drop policy if exists tasks_insert on public.tasks;
drop policy if exists tasks_update on public.tasks;
drop policy if exists tasks_delete on public.tasks;
create policy tasks_read on public.tasks for select to authenticated
  using (gym_id = my_gym_id() and (is_owner() or assigned_to = auth.uid() or created_by = auth.uid() or manages_staff(assigned_to)));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (gym_id = my_gym_id() and is_boss() and created_by = auth.uid()
              and (is_owner() or manages_staff(assigned_to) or assigned_to = auth.uid()));
create policy tasks_update on public.tasks for update to authenticated
  using (gym_id = my_gym_id() and (is_owner() or assigned_to = auth.uid() or created_by = auth.uid() or manages_staff(assigned_to)))
  with check (gym_id = my_gym_id());
create policy tasks_delete on public.tasks for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or created_by = auth.uid()));

grant select, insert, update, delete on public.tasks to authenticated;
grant all on public.tasks to service_role;

-- New tasks show up on staff screens straight away
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'tasks') then
    alter publication supabase_realtime add table public.tasks;
  end if;
end $$;

-- Done. You should see "Success. No rows returned".


-- ===== 012_notifications.sql =====
-- =====================================================================
-- Giants Gym: notifications (the bell at the top right)
--   • Things that happen in the gym (a new member, a payment, a paper form
--     to check, a task, a leave request, staff late …) make a notification
--     for the right people.
--   • The administrator chooses in Settings → Notifications which kinds are
--     on and exactly which staff members get each one.
--   • Everyone reads, marks read and clears only their own notifications.
--   • Time-based ones (renewals due, staff not in yet) are checked by the app
--     every few minutes while anyone has it open, through notify_due().
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-011 first. Safe to run again.)
-- =====================================================================

-- What kinds there are, and who gets them until the administrator changes it
create table if not exists public.notification_kinds (
  kind          text primary key,
  default_roles text[] not null default '{}',
  personal      boolean not null default false   -- goes to one person (the task's person, the one who asked for leave …)
);
insert into public.notification_kinds (kind, default_roles, personal) values
  ('new_member',       '{owner,manager}',            false),
  ('pending_approval', '{owner}',                    false),
  ('payment_received', '{owner}',                    false),
  ('scan_to_check',    '{owner}',                    false),
  ('renewals_due',     '{front_desk,manager}',       false),
  ('task_assigned',    '{}',                         true),
  ('task_done',        '{}',                         true),
  ('leave_request',    '{owner,manager}',            false),
  ('leave_decided',    '{}',                         true),
  ('staff_late',       '{owner,manager}',            false),
  ('staff_not_in',     '{owner,manager}',            false)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

-- The administrator's choices, per gym. people = exactly who gets it (null = the default roles)
create table if not exists public.notification_settings (
  gym_id  uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  kind    text not null references public.notification_kinds(kind) on delete cascade,
  enabled boolean not null default true,
  people  uuid[],      -- who was ticked
  known   uuid[],      -- everyone who was on the list when it was saved (new staff get their role's usual)
  primary key (gym_id, kind)
);
alter table public.notification_settings add column if not exists known uuid[];

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  user_id    uuid not null references public.staff(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text,
  link       text,                 -- where tapping it goes, e.g. 'tasks' or 'member:<id>'
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  unique (user_id, dedupe_key)
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notification_kinds    enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notifications         enable row level security;

drop policy if exists nk_read on public.notification_kinds;
create policy nk_read on public.notification_kinds for select to authenticated using (true);

drop policy if exists ns_read  on public.notification_settings;
drop policy if exists ns_write on public.notification_settings;
create policy ns_read on public.notification_settings for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy ns_write on public.notification_settings for all to authenticated
  using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());

drop policy if exists n_read   on public.notifications;
drop policy if exists n_mark   on public.notifications;
drop policy if exists n_clear  on public.notifications;
create policy n_read  on public.notifications for select to authenticated using (user_id = auth.uid());
create policy n_mark  on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy n_clear on public.notifications for delete to authenticated using (user_id = auth.uid());

grant select on public.notification_kinds to authenticated;
grant select, insert, update, delete on public.notification_settings to authenticated;
grant select, update, delete on public.notifications to authenticated;
grant all on public.notification_kinds, public.notification_settings, public.notifications to service_role;

-- Only "read" can be changed on a notification
create or replace function public.guard_notification() returns trigger language plpgsql as $$
begin
  new.gym_id := old.gym_id; new.user_id := old.user_id; new.kind := old.kind; new.title := old.title; new.body := old.body;
  new.link := old.link; new.dedupe_key := old.dedupe_key; new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists notifications_guard on public.notifications;
create trigger notifications_guard before update on public.notifications for each row execute function public.guard_notification();

-- Send one notification to everyone it is meant for (never to the person who caused it).
-- p_section: for gents/ladies things, receptionists of the other section don't get it.
create or replace function public.notify(p_gym uuid, p_kind text, p_title text, p_body text, p_link text, p_key text,
                                         p_user uuid default null, p_section text default null, p_clock boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare k notification_kinds; st notification_settings;
begin
  select * into k from notification_kinds where kind = p_kind;
  if not found then return; end if;
  select * into st from notification_settings where gym_id = p_gym and kind = p_kind;
  if found and not st.enabled then return; end if;
  insert into notifications (gym_id, user_id, kind, title, body, link, dedupe_key)
  select p_gym, s.id, p_kind, p_title, p_body, p_link, p_key
  from staff s
  where s.gym_id = p_gym and s.active
    and (p_clock or s.id is distinct from auth.uid())
    and (p_user is null or s.id = p_user)
    and (case when st.people is not null and s.id = any (coalesce(st.known, '{}')) then s.id = any (st.people)
              when p_user is not null then true
              else s.role::text = any (k.default_roles) end)
    and (p_section is null or s.role::text <> 'front_desk' or s.section is null or s.section::text = p_section)
  on conflict (user_id, dedupe_key) do nothing;
end $$;
revoke all on function public.notify(uuid, text, text, text, text, text, uuid, text, boolean) from public, anon, authenticated;

/* ---------------- events ---------------- */

-- New member / waiting for approval
create or replace function public.notify_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  if (j->>'registration_status') = 'pending' then
    perform notify(new.gym_id, 'pending_approval', 'Registration waiting for approval',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'pend:' || new.id, null, j->>'section');
  else
    perform notify(new.gym_id, 'new_member', 'New member registered',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'new:' || new.id, null, j->>'section');
  end if;
  return new;
end $$;
drop trigger if exists members_notify on public.members;
create trigger members_notify after insert on public.members for each row execute function public.notify_member();

-- Payment received
create or replace function public.notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select full_name, to_jsonb(x)->>'section' as section into m from members x where x.id = new.member_id;
  perform notify(new.gym_id, 'payment_received', 'Payment received',
    format('Rs %s · %s (%s) · receipt %s', to_char(new.amount, 'FM999,999,990'), m.full_name, new.method, new.receipt_no),
    'member:' || new.member_id, 'pay:' || new.id, null, m.section);
  return new;
end $$;
drop trigger if exists payments_notify on public.payments;
create trigger payments_notify after insert on public.payments for each row execute function public.notify_payment();

-- Paper form sent to the administrator to check
create or replace function public.notify_scan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'to_check' and (tg_op = 'INSERT' or old.status is distinct from 'to_check') then
    perform notify(new.gym_id, 'scan_to_check', 'Paper form to check',
      format('Sent by %s%s', coalesce((select full_name from staff where id = new.created_by), 'staff'), case when coalesce(new.note, '') <> '' then ': ' || new.note else '' end),
      'scans', 'scan:' || new.id, null, new.section::text);
  end if;
  return new;
end $$;
drop trigger if exists paper_scans_notify on public.paper_scans;
create trigger paper_scans_notify after insert or update of status on public.paper_scans for each row execute function public.notify_scan();

-- Tasks
create or replace function public.notify_task() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify(new.gym_id, 'task_assigned', case when new.urgent then 'Urgent task for you' else 'New task for you' end,
      new.title, 'tasks', 'task:' || new.id, new.assigned_to);
  elsif new.status = 'done' and old.status <> 'done' and new.created_by is not null and new.created_by <> new.assigned_to then
    perform notify(new.gym_id, 'task_done', 'Task done',
      format('%s · by %s%s', new.title, coalesce((select full_name from staff where id = new.assigned_to), 'staff'),
             case when coalesce(new.reply, '') <> '' then ' · "' || new.reply || '"' else '' end),
      'tasks', 'taskdone:' || new.id || ':' || new.done_at, new.created_by);
  end if;
  return new;
end $$;
drop trigger if exists tasks_notify on public.tasks;
create trigger tasks_notify after insert or update on public.tasks for each row execute function public.notify_task();

-- Leave asked for / decided
create or replace function public.notify_leave() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text := (select full_name from staff where id = new.staff_id);
        days text := case when new.from_date = new.to_date then to_char(new.from_date, 'DD Mon') else to_char(new.from_date, 'DD Mon') || ' – ' || to_char(new.to_date, 'DD Mon') end;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform notify(new.gym_id, 'leave_request', 'Leave request', format('%s · %s%s', nm, days, case when coalesce(new.reason, '') <> '' then ' · ' || new.reason else '' end),
      'leave', 'leave:' || new.id);
  elsif tg_op = 'UPDATE' and new.status in ('approved', 'declined') and old.status is distinct from new.status then
    perform notify(new.gym_id, 'leave_decided', 'Leave ' || new.status, days || coalesce(' · ' || nullif(new.decision_note, ''), ''),
      'mywork', 'leavedone:' || new.id || ':' || new.status, new.staff_id);
  end if;
  return new;
end $$;
drop trigger if exists staff_leave_notify on public.staff_leave;
create trigger staff_leave_notify after insert or update of status on public.staff_leave for each row execute function public.notify_leave();

-- Staff checked in late
create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; st time; grace int; local_in time;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  select case when c.staff_id is not null then (case when c.off then null else c.start_time end) else s.start_time end into st
  from staff p
  left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from new.work_date)::int
  left join staff_roster_changes c on c.staff_id = p.id and c.on_date = new.work_date
  where p.id = new.staff_id;
  if st is null then return new; end if;
  grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
  local_in := (new.check_in at time zone tz)::time;
  if local_in > st + make_interval(mins => grace) then
    perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
      format('%s · in at %s (shift %s)', (select full_name from staff where id = new.staff_id), to_char(local_in, 'HH12:MI am'), to_char(st, 'HH12:MI am')),
      'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
  end if;
  return new;
end $$;
drop trigger if exists staff_attendance_notify on public.staff_attendance;
create trigger staff_attendance_notify after insert or update of check_in on public.staff_attendance for each row execute function public.notify_late();

-- Time-based: the app calls this every few minutes while it is open
create or replace function public.notify_due() returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); tz text; d date; nowt time; r record;
begin
  if g is null or not is_staff() then return; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  d := (now() at time zone tz)::date; nowt := (now() at time zone tz)::time;

  -- staff not in 30 minutes after their shift started
  for r in
    select p.id, p.full_name, coalesce(c.start_time, s.start_time) as st
    from staff p
    left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from d)::int
    left join staff_roster_changes c on c.staff_id = p.id and c.on_date = d
    where p.gym_id = g and p.active
      and (case when c.staff_id is not null then not c.off else s.staff_id is not null end)
      and not exists (select 1 from staff_leave l where l.staff_id = p.id and l.status = 'approved' and d between l.from_date and l.to_date)
      and not exists (select 1 from staff_attendance a where a.staff_id = p.id and a.work_date = d and a.check_in is not null)
  loop
    if r.st is not null and nowt > r.st + interval '30 minutes' and nowt < r.st + interval '6 hours' then
      perform notify(g, 'staff_not_in', 'Not checked in yet', format('%s · shift started %s', r.full_name, to_char(r.st, 'HH12:MI am')),
        'staff', 'notin:' || r.id || ':' || d, null, null, true);
    end if;
  end loop;

  -- once a day from 9 am: memberships ending in the next 3 days, per section
  if nowt >= time '09:00' then
    for r in
      select to_jsonb(m)->>'section' as sec, count(*) as n
      from members m
      join lateral (select max(x.end_date) as end_date from subscriptions x where x.member_id = m.id and not x.cancelled) s on true
      where m.gym_id = g and m.active and s.end_date between d and d + 3
      group by 1
    loop
      perform notify(g, 'renewals_due', 'Renewals due',
        format('%s %s member%s end%s in the next 3 days', r.n, coalesce(initcap(r.sec), ''), case when r.n = 1 then '' else 's' end, case when r.n = 1 then 's' else '' end),
        'members:due', 'due:' || coalesce(r.sec, '') || ':' || d, null, r.sec, true);
    end loop;
  end if;
end $$;
revoke all on function public.notify_due() from public, anon;
grant execute on function public.notify_due() to authenticated;

-- New notifications show up straight away
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- Done. You should see "Success. No rows returned".


-- ===== 013_fee_reminders.sql =====
-- =====================================================================
-- Giants Gym: Fees Due (reminders log)
--   Every WhatsApp reminder, call or note about a member's fee is kept here,
--   so the whole desk can see who was reminded, when, by whom, and what
--   they said ("will pay on Friday").
--   Staff see the reminders of members they can see (receptionists: their section).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-012 first. Safe to run again.)
-- =====================================================================

create table if not exists public.fee_reminders (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  due_date    date,                                   -- the end date / due date this reminder was about
  how         text not null default 'whatsapp' check (how in ('whatsapp', 'call', 'note')),
  note        text,                                   -- e.g. "Will pay on Friday"
  promise_date date,                                  -- the day they said they'll pay
  sent_by     uuid default auth.uid() references public.staff(id) on delete set null,
  sent_at     timestamptz not null default now()
);
create index if not exists fee_reminders_member_idx on public.fee_reminders (member_id, sent_at desc);
create index if not exists fee_reminders_gym_idx on public.fee_reminders (gym_id, sent_at desc);

alter table public.fee_reminders enable row level security;

drop policy if exists fr_read   on public.fee_reminders;
drop policy if exists fr_insert on public.fee_reminders;
drop policy if exists fr_delete on public.fee_reminders;
-- the members sub-query follows the members table's own rules (sections)
create policy fr_read on public.fee_reminders for select to authenticated
  using (gym_id = my_gym_id() and is_staff() and exists (select 1 from public.members m where m.id = fee_reminders.member_id));
create policy fr_insert on public.fee_reminders for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and sent_by = auth.uid()
              and exists (select 1 from public.members m where m.id = fee_reminders.member_id));
create policy fr_delete on public.fee_reminders for delete to authenticated
  using (gym_id = my_gym_id() and (sent_by = auth.uid() or is_owner()));

grant select, insert, delete on public.fee_reminders to authenticated;
grant all on public.fee_reminders to service_role;

-- Done. You should see "Success. No rows returned".


-- ===== 014_part_payment_discount.sql =====
-- =====================================================================
-- Giants Gym: part payments and discounts at registration / renewal
--   • Any staff member can give a discount of Rs 100, 200 or 300.
--     The administrator and manager can give any discount (or change the price).
--   • A member can pay part of the fee now; the rest shows in Fees Due,
--     with the date they'll pay it by (optional).
--   • Fees Due now shows everything a member still owes, even from an
--     older membership.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-013 first. Safe to run again.)
-- =====================================================================

alter table public.subscriptions add column if not exists discount numeric(10,2) not null default 0 check (discount >= 0);
alter table public.subscriptions add column if not exists balance_due_date date;   -- when the rest will be paid

-- Old versions (without discount) are replaced
drop function if exists public.register_member(text, text, public.gym_section, date, text, text, text, text, text, text, text, uuid, date, numeric, numeric, numeric, public.payment_method);
drop function if exists public.renew_member(uuid, uuid, date, numeric, numeric, public.payment_method);

-- Discount allowed for this person?
create or replace function public.check_discount(p_discount numeric, p_price numeric) returns numeric
language plpgsql stable set search_path = public as $$
declare d numeric := coalesce(p_discount, 0);
begin
  if d < 0 then raise exception 'The discount can''t be negative'; end if;
  if d > p_price then raise exception 'The discount is more than the fee'; end if;
  if d > 0 and not is_boss() and d not in (100, 200, 300) then
    raise exception 'Receptionists can give a discount of Rs 100, 200 or 300 only. Ask the administrator for more.';
  end if;
  return d;
end $$;

create or replace function public.register_member(
  p_full_name text, p_phone text, p_section public.gym_section,
  p_date_of_birth date default null,
  p_emergency_name text default null, p_emergency_phone text default null, p_notes text default null,
  p_blood_pressure text default null, p_conditions text default null, p_injuries text default null, p_medications text default null,
  p_plan uuid default null, p_start date default null,
  p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method public.payment_method default 'cash',
  p_discount numeric default 0, p_due_by date default null
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  g gyms; m members; pl plans; sub subscriptions; pay payments;
  v_price numeric; v_adm numeric; v_disc numeric := 0; v_start date := coalesce(p_start, current_date);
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
    v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
    v_adm   := case when is_boss() then coalesce(p_admission, g.admission_fee) else g.admission_fee end;
    v_disc  := check_discount(p_discount, v_price);
    if coalesce(p_amount, 0) > v_price - v_disc + v_adm then raise exception 'The amount received is more than the total'; end if;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
    values (gid, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, v_adm, auth.uid(), v_disc,
            case when coalesce(p_amount, 0) < v_price - v_disc + v_adm then p_due_by end)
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
    'price', sub.price, 'admission_fee', sub.admission_fee, 'discount', coalesce(sub.discount, 0), 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', coalesce(sub.price + sub.admission_fee, 0) - coalesce(pay.amount, 0));
end $$;

create or replace function public.renew_member(
  p_member uuid, p_plan uuid, p_start date default null,
  p_price numeric default null, p_amount numeric default null, p_method public.payment_method default 'cash',
  p_discount numeric default 0, p_due_by date default null
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  m members; pl plans; sub subscriptions; pay payments; last_end date; v_start date; v_price numeric; v_disc numeric;
begin
  select * into m from members where id = p_member and gym_id = gid;
  if not found then raise exception 'Member not found'; end if;
  if m.registration_status = 'rejected' then raise exception 'This registration was rejected'; end if;
  select * into pl from plans where id = p_plan and gym_id = gid and active;
  if not found then raise exception 'Choose a membership plan'; end if;

  select max(end_date) into last_end from subscriptions where member_id = m.id and not cancelled;
  v_start := coalesce(p_start, case when last_end >= current_date then last_end + 1 else current_date end);
  v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
  v_disc  := check_discount(p_discount, v_price);
  if coalesce(p_amount, 0) > v_price - v_disc then raise exception 'The amount received is more than the fee'; end if;

  if not m.active then update members set active = true where id = m.id; end if;

  insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
  values (gid, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, 0, auth.uid(), v_disc,
          case when coalesce(p_amount, 0) < v_price - v_disc then p_due_by end)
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
    'price', sub.price, 'admission_fee', 0, 'discount', sub.discount, 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', sub.price - coalesce(pay.amount, 0));
end $$;

grant execute on function public.register_member(text, text, public.gym_section, date, text, text, text, text, text, text, text, uuid, date, numeric, numeric, numeric, public.payment_method, numeric, date),
  public.renew_member(uuid, uuid, date, numeric, numeric, public.payment_method, numeric, date),
  public.check_discount(numeric, numeric) to authenticated;

-- Membership status: also everything still owed (all memberships) and the pay-by date
create or replace view public.member_status with (security_invoker = true) as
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
       coalesce(s.price + s.admission_fee - (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = s.id), 0) as balance,
       coalesce((select sum(greatest(0, a.price + a.admission_fee - (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = a.id)))
                   from public.subscriptions a where a.member_id = m.id and not a.cancelled), 0) as total_owed,
       (select min(a.balance_due_date) from public.subscriptions a
         where a.member_id = m.id and not a.cancelled and a.balance_due_date is not null
           and a.price + a.admission_fee > (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = a.id)) as balance_due_date,
       s.discount
from public.members m
left join lateral (
  select * from public.subscriptions s
   where s.member_id = m.id and not s.cancelled
   order by s.end_date desc limit 1
) s on true
left join public.plans p on p.id = s.plan_id
where m.active;

grant select on public.member_status to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 015_payments.sql =====
-- =====================================================================
-- Giants Gym: Payments section
--   • Online payments (JazzCash, Easypaisa, bank, card): transaction ID,
--     screenshot, and a "verified" tick by the administrator / manager.
--   • Cancelling a wrong receipt: staff ask with a reason, the administrator
--     (or the manager, for someone else's request) approves. The receipt is
--     kept in a cancelled list, never just lost.
--   • Other income: personal training, supplements, day passes, lockers …
--   • Expenses: rent, bills, repairs …, paid from the desk cash or by the owner.
--   • Closing the day: each receptionist counts the cash drawer; the app
--     works out what should be there and records any shortage or extra.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-014 first. Safe to run again.)
-- =====================================================================

/* ---------- online payment details on receipts ---------- */
alter table public.payments add column if not exists txn_ref     text;
alter table public.payments add column if not exists proof_path  text;          -- screenshot in the private 'paper-forms' bucket
alter table public.payments add column if not exists verified_at timestamptz;
alter table public.payments add column if not exists verified_by uuid references public.staff(id) on delete set null;

-- Staff add the transaction ID / screenshot to a receipt they took (within 3 days); bosses any time
create or replace function public.set_payment_proof(p_payment uuid, p_ref text, p_proof text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  select * into p from payments where id = p_payment and gym_id = my_gym_id();
  if not found then raise exception 'Receipt not found'; end if;
  if not (is_boss() or (p.received_by = auth.uid() and p.paid_at > now() - interval '3 days')) then
    raise exception 'Only the person who took this payment (within 3 days) or the administrator can change it';
  end if;
  update payments set txn_ref = coalesce(nullif(trim(p_ref), ''), txn_ref), proof_path = coalesce(p_proof, proof_path) where id = p.id;
end $$;

/* ---------- other income ---------- */
create table if not exists public.sales (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  receipt_no  bigint generated always as identity,
  kind        text not null default 'other' check (kind in ('personal_training', 'supplement', 'day_pass', 'locker', 'merchandise', 'other')),
  description text,
  amount      numeric(10,2) not null check (amount > 0),
  method      public.payment_method not null default 'cash',
  member_id   uuid references public.members(id) on delete set null,
  section     public.gym_section,
  txn_ref     text,
  proof_path  text,
  verified_at timestamptz,
  verified_by uuid references public.staff(id) on delete set null,
  received_by uuid default auth.uid() references public.staff(id) on delete set null,
  sold_at     timestamptz not null default now()
);
create index if not exists sales_gym_idx on public.sales (gym_id, sold_at desc);

/* ---------- expenses ---------- */
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  spent_on    date not null default public.gym_today(),
  category    text not null check (category in ('rent', 'electricity', 'gas', 'water', 'internet', 'equipment', 'repairs', 'cleaning', 'supplies', 'stock', 'marketing', 'staff_food', 'other')),
  amount      numeric(10,2) not null check (amount > 0),
  method      public.payment_method not null default 'cash',
  from_drawer boolean not null default true,       -- paid out of the desk cash (counts in closing the day)
  note        text,
  bill_path   text,                                -- photo of the bill
  section     public.gym_section,
  created_by  uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists expenses_gym_idx on public.expenses (gym_id, spent_on desc);

/* ---------- cancelled receipts ---------- */
create table if not exists public.payment_cancels (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  payment_id   uuid,                               -- the receipt (gone once the cancel is approved)
  receipt_no   bigint,
  member_id    uuid references public.members(id) on delete set null,
  member_name  text,
  section      public.gym_section,
  amount       numeric(10,2) not null,
  method       public.payment_method,
  paid_at      timestamptz,
  received_by  uuid references public.staff(id) on delete set null,
  reason       text not null,
  snapshot     jsonb,                              -- the whole receipt as it was
  status       text not null default 'requested' check (status in ('requested', 'approved', 'declined')),
  requested_by uuid default auth.uid() references public.staff(id) on delete set null,
  requested_at timestamptz not null default now(),
  decided_by   uuid references public.staff(id) on delete set null,
  decided_at   timestamptz,
  decision_note text
);
create index if not exists payment_cancels_gym_idx on public.payment_cancels (gym_id, requested_at desc);
create unique index if not exists payment_cancels_open_idx on public.payment_cancels (payment_id) where status = 'requested';

create or replace function public.request_cancel(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p payments; m members; c payment_cancels;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write why this receipt is wrong'; end if;
  select * into p from payments where id = p_payment and gym_id = my_gym_id();
  if not found then raise exception 'Receipt not found'; end if;
  select * into m from members where id = p.member_id;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'You can''t cancel this receipt'; end if;
  if exists (select 1 from payment_cancels where payment_id = p.id and status = 'requested') then raise exception 'A cancel request for this receipt is already waiting'; end if;
  insert into payment_cancels (gym_id, payment_id, receipt_no, member_id, member_name, section, amount, method, paid_at, received_by, reason, snapshot)
  values (p.gym_id, p.id, p.receipt_no, p.member_id, m.full_name, m.section, p.amount, p.method, p.paid_at, p.received_by, trim(p_reason), to_jsonb(p))
  returning * into c;
  if is_owner() then perform decide_cancel(c.id, true, null); select * into c from payment_cancels where id = c.id; end if;
  return to_jsonb(c);
end $$;

create or replace function public.decide_cancel(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c payment_cancels;
begin
  select * into c from payment_cancels where id = p_id and gym_id = my_gym_id() and status = 'requested';
  if not found then raise exception 'This request was already decided'; end if;
  if not (is_owner() or (is_manager() and c.requested_by is distinct from auth.uid())) then
    raise exception 'Only the administrator (or the manager, for someone else''s request) can decide this';
  end if;
  update payment_cancels set status = case when p_approve then 'approved' else 'declined' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = c.id;
  if p_approve then delete from payments where id = c.payment_id; end if;
end $$;

/* ---------- closing the day ---------- */
create table if not exists public.shift_closings (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  staff_id      uuid not null default auth.uid() references public.staff(id) on delete cascade,
  section       public.gym_section,
  period_from   timestamptz not null,
  closed_at     timestamptz not null default now(),
  opening_cash  numeric(10,2) not null default 0,
  cash_in       numeric(10,2) not null default 0,   -- cash fees + cash other income
  cash_out      numeric(10,2) not null default 0,   -- expenses paid from the drawer
  online_in     numeric(10,2) not null default 0,   -- JazzCash / Easypaisa / bank / card (not in the drawer)
  receipts      int not null default 0,
  cash_expected numeric(10,2) not null,
  cash_counted  numeric(10,2) not null,
  difference    numeric(10,2) generated always as (cash_counted - cash_expected) stored,
  handed_over   numeric(10,2),                       -- cash given to the administrator / bank
  note          text,
  checked_by    uuid references public.staff(id) on delete set null,
  checked_at    timestamptz
);
create index if not exists shift_closings_gym_idx on public.shift_closings (gym_id, closed_at desc);

-- What I've taken since my last closing (or since the start of today)
create or replace function public.shift_summary(p_staff uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := coalesce(p_staff, auth.uid()); g uuid := my_gym_id(); tz text; since timestamptz; last shift_closings; r jsonb;
begin
  if p_staff is not null and p_staff <> auth.uid() and not is_boss() then raise exception 'Not allowed'; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  select * into last from shift_closings where staff_id = me and gym_id = g order by closed_at desc limit 1;
  since := greatest(coalesce(last.closed_at, '-infinity'), (gym_today() :: timestamp) at time zone tz);
  select jsonb_build_object(
    'since', since,
    'last_closed', last.closed_at,
    'last_handover', case when last.closed_at is not null then coalesce(last.cash_counted, 0) - coalesce(last.handed_over, 0) end,
    'cash_fees',    coalesce((select sum(amount) from payments where gym_id = g and received_by = me and paid_at >= since and method = 'cash'), 0),
    'cash_sales',   coalesce((select sum(amount) from sales where gym_id = g and received_by = me and sold_at >= since and method = 'cash'), 0),
    'online_in',    coalesce((select sum(amount) from payments where gym_id = g and received_by = me and paid_at >= since and method <> 'cash'), 0)
                  + coalesce((select sum(amount) from sales where gym_id = g and received_by = me and sold_at >= since and method <> 'cash'), 0),
    'cash_out',     coalesce((select sum(amount) from expenses where gym_id = g and created_by = me and created_at >= since and from_drawer and method = 'cash'), 0),
    'receipts',     (select count(*) from payments where gym_id = g and received_by = me and paid_at >= since)
                  + (select count(*) from sales where gym_id = g and received_by = me and sold_at >= since)
  ) into r;
  return r;
end $$;

create or replace function public.close_shift(p_counted numeric, p_opening numeric default 0, p_handed numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s jsonb := shift_summary(null); c shift_closings; cin numeric; cout numeric;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the cash you counted'; end if;
  cin := (s->>'cash_fees')::numeric + (s->>'cash_sales')::numeric;
  cout := (s->>'cash_out')::numeric;
  insert into shift_closings (gym_id, staff_id, section, period_from, opening_cash, cash_in, cash_out, online_in, receipts, cash_expected, cash_counted, handed_over, note)
  values (my_gym_id(), auth.uid(), my_section(), (s->>'since')::timestamptz, coalesce(p_opening, 0), cin, cout, (s->>'online_in')::numeric,
          (s->>'receipts')::int, coalesce(p_opening, 0) + cin - cout, p_counted, p_handed, nullif(trim(p_note), ''))
  returning * into c;
  return to_jsonb(c);
end $$;

/* ---------- access rules ---------- */
alter table public.sales           enable row level security;
alter table public.expenses        enable row level security;
alter table public.payment_cancels enable row level security;
alter table public.shift_closings  enable row level security;

drop policy if exists sales_read on public.sales;    drop policy if exists sales_insert on public.sales;
drop policy if exists sales_update on public.sales;  drop policy if exists sales_delete on public.sales;
create policy sales_read on public.sales for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or received_by = auth.uid() or (section is not null and desk_ok(section))));
create policy sales_insert on public.sales for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and received_by = auth.uid());
create policy sales_update on public.sales for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or (received_by = auth.uid() and sold_at > now() - interval '3 days'))) with check (gym_id = my_gym_id());
create policy sales_delete on public.sales for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or (received_by = auth.uid() and sold_at > now() - interval '12 hours')));

drop policy if exists exp_read on public.expenses;   drop policy if exists exp_insert on public.expenses;
drop policy if exists exp_update on public.expenses; drop policy if exists exp_delete on public.expenses;
create policy exp_read on public.expenses for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or created_by = auth.uid()));
create policy exp_insert on public.expenses for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and created_by = auth.uid());
create policy exp_update on public.expenses for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or (created_by = auth.uid() and created_at > now() - interval '12 hours'))) with check (gym_id = my_gym_id());
create policy exp_delete on public.expenses for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or (created_by = auth.uid() and created_at > now() - interval '12 hours')));

drop policy if exists pc_read on public.payment_cancels;
create policy pc_read on public.payment_cancels for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or requested_by = auth.uid() or (section is not null and desk_ok(section))));

drop policy if exists sc_read on public.shift_closings; drop policy if exists sc_check on public.shift_closings;
create policy sc_read on public.shift_closings for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or staff_id = auth.uid()));
create policy sc_check on public.shift_closings for update to authenticated
  using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id());

-- a boss ticking a closing as checked can't change its numbers
create or replace function public.guard_closing() returns trigger language plpgsql as $$
begin
  new.staff_id := old.staff_id; new.period_from := old.period_from; new.closed_at := old.closed_at; new.opening_cash := old.opening_cash;
  new.cash_in := old.cash_in; new.cash_out := old.cash_out; new.online_in := old.online_in; new.receipts := old.receipts;
  new.cash_expected := old.cash_expected; new.cash_counted := old.cash_counted; new.gym_id := old.gym_id;
  return new;
end $$;
drop trigger if exists shift_closings_guard on public.shift_closings;
create trigger shift_closings_guard before update on public.shift_closings for each row execute function public.guard_closing();

grant select, insert, update, delete on public.sales, public.expenses to authenticated;
grant select on public.payment_cancels to authenticated;
grant select, update on public.shift_closings to authenticated;
grant all on public.sales, public.expenses, public.payment_cancels, public.shift_closings to service_role;
revoke all on function public.set_payment_proof(uuid, text, text), public.request_cancel(uuid, text), public.decide_cancel(uuid, boolean, text),
  public.shift_summary(uuid), public.close_shift(numeric, numeric, numeric, text) from public, anon;
grant execute on function public.set_payment_proof(uuid, text, text), public.request_cancel(uuid, text), public.decide_cancel(uuid, boolean, text),
  public.shift_summary(uuid), public.close_shift(numeric, numeric, numeric, text) to authenticated;

/* ---------- notifications (if 012 was run) ---------- */
do $do$ begin
  if to_regclass('public.notification_kinds') is null then return; end if;
  insert into public.notification_kinds (kind, default_roles, personal) values
    ('cancel_request', '{owner}', false), ('cancel_decided', '{}', true), ('shift_closed', '{owner}', false), ('expense_added', '{}', false)
  on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

  create or replace function public.notify_cancel() returns trigger
  language plpgsql security definer set search_path = public as $f$
  begin
    if tg_op = 'INSERT' and new.status = 'requested' then
      perform notify(new.gym_id, 'cancel_request', 'Receipt cancel request',
        format('Receipt %s · Rs %s · %s · "%s" · asked by %s', new.receipt_no, to_char(new.amount, 'FM999,999,990'), new.member_name, new.reason,
               coalesce((select full_name from staff where id = new.requested_by), 'staff')), 'payments:cancels', 'cancel:' || new.id, null, new.section::text);
    elsif tg_op = 'UPDATE' and new.status <> old.status and new.requested_by is not null then
      perform notify(new.gym_id, 'cancel_decided', 'Receipt cancel ' || new.status,
        format('Receipt %s · Rs %s · %s', new.receipt_no, to_char(new.amount, 'FM999,999,990'), new.member_name), 'payments:cancels', 'canceldone:' || new.id, new.requested_by);
    end if;
    return new;
  end $f$;
  drop trigger if exists payment_cancels_notify on public.payment_cancels;
  create trigger payment_cancels_notify after insert or update of status on public.payment_cancels for each row execute function public.notify_cancel();

  create or replace function public.notify_closing() returns trigger
  language plpgsql security definer set search_path = public as $f$
  begin
    perform notify(new.gym_id, 'shift_closed',
      case when new.difference < 0 then 'Day closed: cash SHORT' when new.difference > 0 then 'Day closed: extra cash' else 'Day closed' end,
      format('%s · cash Rs %s counted (Rs %s expected)%s · online Rs %s',
             coalesce((select full_name from staff where id = new.staff_id), 'staff'), to_char(new.cash_counted, 'FM999,999,990'), to_char(new.cash_expected, 'FM999,999,990'),
             case when new.difference <> 0 then format(' · %s Rs %s', case when new.difference < 0 then 'short' else 'extra' end, to_char(abs(new.difference), 'FM999,999,990')) else '' end,
             to_char(new.online_in, 'FM999,999,990')),
      'payments:closings', 'close:' || new.id, null, new.section::text);
    return new;
  end $f$;
  drop trigger if exists shift_closings_notify on public.shift_closings;
  create trigger shift_closings_notify after insert on public.shift_closings for each row execute function public.notify_closing();

  create or replace function public.notify_expense() returns trigger
  language plpgsql security definer set search_path = public as $f$
  begin
    perform notify(new.gym_id, 'expense_added', 'Expense added',
      format('Rs %s · %s%s · by %s', to_char(new.amount, 'FM999,999,990'), initcap(replace(new.category, '_', ' ')), coalesce(' · ' || nullif(new.note, ''), ''),
             coalesce((select full_name from staff where id = new.created_by), 'staff')), 'payments:expenses', 'exp:' || new.id);
    return new;
  end $f$;
  drop trigger if exists expenses_notify on public.expenses;
  create trigger expenses_notify after insert on public.expenses for each row execute function public.notify_expense();
end $do$;

-- Done. You should see "Success. No rows returned".


-- ===== 016_day_pass.sql =====
-- =====================================================================
-- Giants Gym: Day pass
--   • A day pass price in Plans & Fees (the administrator or manager sets it).
--   • Day passes are sold from the big "Day pass" button and saved as
--     Other income in Payments, with the visitor's name and phone.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-015 first. Safe to run again.)
-- =====================================================================

alter table public.gyms  add column if not exists day_pass_price numeric(10,2) not null default 0 check (day_pass_price >= 0);
alter table public.sales add column if not exists visitor_name  text;
alter table public.sales add column if not exists visitor_phone text;

-- Gym settings: managers may also change the day pass price (like the admission fee)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'admission_fee', 'next_member_no', 'day_pass_price'];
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


-- ===== 017_inventory.sql =====
-- =====================================================================
-- Giants Gym: Inventory (machines, weights, attachments, consumables …)
--   • Every staff member (administrator, manager, receptionists, trainers)
--     can see the inventory, add items, report a problem, update stock
--     and say something needs to be bought.
--   • Only the administrator or manager deletes items or changes the cost.
--   • Every change is kept in a history ("Treadmill 2: Good → Out of order, belt torn — Ahmed").
--   • Problems show on the dashboard under "Needs attention" and ring the bell.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-016 first. Safe to run again.)
-- =====================================================================

create table if not exists public.inventory_items (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  category       text not null default 'machine' check (category in ('cardio', 'machine', 'free_weights', 'attachment', 'accessory', 'consumable', 'furniture', 'electronics', 'other')),
  section        public.gym_section,                   -- null = both / shared
  location       text,                                 -- e.g. "Upstairs", "Near the mirrors"
  brand          text,
  quantity       numeric(10,2) not null default 1 check (quantity >= 0),
  unit           text not null default 'pcs',
  min_quantity   numeric(10,2),                        -- for consumables: buy more at or below this
  condition      text not null default 'good' check (condition in ('new', 'good', 'fair', 'needs_repair', 'out_of_order', 'retired')),
  needs_purchase boolean not null default false,
  purchase_note  text,                                 -- what / how many to buy
  cost           numeric(10,2),                        -- price paid (administrator / manager)
  bought_on      date,
  notes          text,
  photo_path     text,                                 -- in the private 'paper-forms' bucket
  last_checked_at timestamptz,
  last_checked_by uuid references public.staff(id) on delete set null,
  created_by     uuid default auth.uid() references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists inventory_items_gym_idx on public.inventory_items (gym_id, category, name);

create table if not exists public.inventory_log (
  id       uuid primary key default gen_random_uuid(),
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  item_id  uuid not null references public.inventory_items(id) on delete cascade,
  what     text not null,          -- 'added', 'condition', 'quantity', 'buy', 'bought', 'checked', 'edited'
  old_val  text,
  new_val  text,
  note     text,
  by_staff uuid references public.staff(id) on delete set null,
  at       timestamptz not null default now()
);
create index if not exists inventory_log_item_idx on public.inventory_log (item_id, at desc);

-- Keep the history, and stop non-bosses from changing the cost
create or replace function public.track_inventory() returns trigger
language plpgsql security definer set search_path = public as $$
declare note text := nullif(current_setting('gg.inv_note', true), '');
begin
  if tg_op = 'INSERT' then
    insert into inventory_log (gym_id, item_id, what, new_val, by_staff) values (new.gym_id, new.id, 'added', new.condition, auth.uid());
    return new;
  end if;
  if auth.uid() is not null and not is_boss() and (new.cost is distinct from old.cost or new.bought_on is distinct from old.bought_on) then
    raise exception 'Only the administrator or manager can change the cost';
  end if;
  new.updated_at := now();
  if new.condition is distinct from old.condition then
    insert into inventory_log (gym_id, item_id, what, old_val, new_val, note, by_staff) values (new.gym_id, new.id, 'condition', old.condition, new.condition, note, auth.uid());
  end if;
  if new.quantity is distinct from old.quantity then
    insert into inventory_log (gym_id, item_id, what, old_val, new_val, note, by_staff) values (new.gym_id, new.id, 'quantity', old.quantity::text, new.quantity::text, note, auth.uid());
  end if;
  if new.needs_purchase and not old.needs_purchase then
    insert into inventory_log (gym_id, item_id, what, new_val, note, by_staff) values (new.gym_id, new.id, 'buy', new.purchase_note, note, auth.uid());
  elsif old.needs_purchase and not new.needs_purchase then
    insert into inventory_log (gym_id, item_id, what, note, by_staff) values (new.gym_id, new.id, 'bought', note, auth.uid());
  end if;
  if new.last_checked_at is distinct from old.last_checked_at and new.condition is not distinct from old.condition and new.quantity is not distinct from old.quantity then
    insert into inventory_log (gym_id, item_id, what, note, by_staff) values (new.gym_id, new.id, 'checked', note, auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists inventory_items_track on public.inventory_items;
create trigger inventory_items_track before update on public.inventory_items for each row execute function public.track_inventory();
drop trigger if exists inventory_items_added on public.inventory_items;
create trigger inventory_items_added after insert on public.inventory_items for each row execute function public.track_inventory();

-- Change an item with a note that goes into the history (one call from the app)
create or replace function public.inventory_update(p_item uuid, p_changes jsonb, p_note text default null) returns void
language plpgsql security invoker set search_path = public as $$
begin
  perform set_config('gg.inv_note', coalesce(p_note, ''), true);
  update inventory_items i set
    condition      = coalesce(p_changes->>'condition', i.condition),
    quantity       = coalesce((p_changes->>'quantity')::numeric, i.quantity),
    needs_purchase = coalesce((p_changes->>'needs_purchase')::boolean, i.needs_purchase),
    purchase_note  = case when p_changes ? 'purchase_note' then nullif(p_changes->>'purchase_note', '') else i.purchase_note end,
    last_checked_at = case when (p_changes->>'checked')::boolean then now() else i.last_checked_at end,
    last_checked_by = case when (p_changes->>'checked')::boolean then auth.uid() else i.last_checked_by end
  where i.id = p_item;
  if not found then raise exception 'Item not found'; end if;
  perform set_config('gg.inv_note', '', true);
end $$;

alter table public.inventory_items enable row level security;
alter table public.inventory_log   enable row level security;

drop policy if exists inv_read on public.inventory_items;   drop policy if exists inv_insert on public.inventory_items;
drop policy if exists inv_update on public.inventory_items; drop policy if exists inv_delete on public.inventory_items;
create policy inv_read   on public.inventory_items for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy inv_insert on public.inventory_items for insert to authenticated with check (gym_id = my_gym_id() and is_staff());
create policy inv_update on public.inventory_items for update to authenticated using (gym_id = my_gym_id() and is_staff()) with check (gym_id = my_gym_id());
create policy inv_delete on public.inventory_items for delete to authenticated using (gym_id = my_gym_id() and is_boss());

drop policy if exists invlog_read on public.inventory_log;
create policy invlog_read on public.inventory_log for select to authenticated using (gym_id = my_gym_id() and is_staff());

grant select, insert, update, delete on public.inventory_items to authenticated;
grant select on public.inventory_log to authenticated;
grant all on public.inventory_items, public.inventory_log to service_role;
grant execute on function public.inventory_update(uuid, jsonb, text) to authenticated;

-- Bell: something broke, ran low, or needs buying (if 012 was run)
do $do$ begin
  if to_regclass('public.notification_kinds') is null then return; end if;
  insert into public.notification_kinds (kind, default_roles, personal) values ('inventory_issue', '{owner,manager}', false)
  on conflict (kind) do update set default_roles = excluded.default_roles;

  create or replace function public.notify_inventory() returns trigger
  language plpgsql security definer set search_path = public as $f$
  declare who text := coalesce((select full_name from staff where id = auth.uid()), 'staff');
          note text := nullif(current_setting('gg.inv_note', true), '');
  begin
    if new.condition in ('needs_repair', 'out_of_order') and old.condition is distinct from new.condition then
      perform notify(new.gym_id, 'inventory_issue', case when new.condition = 'out_of_order' then 'Out of order: ' else 'Needs repair: ' end || new.name,
        format('Reported by %s%s', who, coalesce(' · ' || note, '')), 'inventory', 'inv:' || new.id || ':' || new.condition || ':' || now(), null, new.section::text);
    end if;
    if new.needs_purchase and not old.needs_purchase then
      perform notify(new.gym_id, 'inventory_issue', 'To buy: ' || new.name,
        format('%s · asked by %s', coalesce(new.purchase_note, 'needs buying'), who), 'inventory', 'invbuy:' || new.id || ':' || now(), null, new.section::text);
    end if;
    if new.min_quantity is not null and new.quantity <= new.min_quantity and old.quantity > new.min_quantity then
      perform notify(new.gym_id, 'inventory_issue', 'Running low: ' || new.name,
        format('%s %s left (keep %s)', trim(to_char(new.quantity, 'FM999990.##')), new.unit, trim(to_char(new.min_quantity, 'FM999990.##'))), 'inventory', 'invlow:' || new.id || ':' || now(), null, new.section::text);
    end if;
    return new;
  end $f$;
  drop trigger if exists inventory_items_notify on public.inventory_items;
  create trigger inventory_items_notify after update on public.inventory_items for each row execute function public.notify_inventory();
end $do$;

-- Done. You should see "Success. No rows returned".


-- ===== 018_verify_notify.sql =====
-- =====================================================================
-- Giants Gym: bell notification for online payments to verify
--   When a fee, day pass or other income is paid by JazzCash, Easypaisa,
--   bank transfer or card, the administrator and manager get a notification
--   to check the money arrived (Payments → Online check).
--   Who gets it can be changed in Settings → Notifications.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 012 and 015 first. Safe to run again.)
-- =====================================================================

insert into public.notification_kinds (kind, default_roles, personal) values ('payment_to_verify', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.notify_to_verify() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; what text; sec text; m record;
begin
  if new.method = 'cash' then return new; end if;
  if tg_table_name = 'payments' then
    select full_name, section::text as section into m from members where id = new.member_id;
    who := coalesce(m.full_name, 'Member'); sec := m.section; what := 'receipt ' || new.receipt_no;
  else
    who := coalesce(nullif(new.description, ''), 'Other income'); sec := new.section::text; what := 'receipt S' || new.receipt_no;
  end if;
  perform notify(new.gym_id, 'payment_to_verify', 'Online payment to verify',
    format('Rs %s · %s · %s · %s%s · taken by %s',
      to_char(new.amount, 'FM999,999,990'), case new.method::text when 'jazzcash' then 'JazzCash' when 'easypaisa' then 'Easypaisa' when 'bank_transfer' then 'Bank transfer' when 'card' then 'Card' else initcap(new.method::text) end, who, what,
      coalesce(' · ID ' || nullif(new.txn_ref, ''), ' · no transaction ID yet'),
      coalesce((select full_name from staff where id = new.received_by), 'staff')),
    'payments:online', 'verify:' || tg_table_name || ':' || new.id, null, sec);
  return new;
end $$;

drop trigger if exists payments_verify_notify on public.payments;
create trigger payments_verify_notify after insert on public.payments for each row execute function public.notify_to_verify();
drop trigger if exists sales_verify_notify on public.sales;
create trigger sales_verify_notify after insert on public.sales for each row execute function public.notify_to_verify();

-- Done. You should see "Success. No rows returned".


-- ===== 019_delete_member.sql =====
-- =====================================================================
-- Giants Gym: delete a member for good (administrator only)
--   "Remove" in the app only hides a member (they can be restored).
--   This deletes the member and everything about them: memberships,
--   payments, check-ins, health form, reminders. Cancelled-receipt records,
--   other income and scanned forms are kept, without the link to the member.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

create or replace function public.delete_member(p_member uuid, p_confirm text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; n_pay int; amt numeric;
begin
  if not is_owner() then raise exception 'Only the administrator can delete a member for good'; end if;
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if upper(trim(coalesce(p_confirm, ''))) <> 'DELETE' then raise exception 'Type DELETE to confirm'; end if;
  select count(*), coalesce(sum(amount), 0) into n_pay, amt from payments where member_id = m.id;
  delete from members where id = m.id;
  return jsonb_build_object('full_name', m.full_name, 'member_code', m.member_code, 'payments', n_pay, 'amount', amt);
end $$;
revoke all on function public.delete_member(uuid, text) from public, anon;
grant execute on function public.delete_member(uuid, text) to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 020_admission_waiver.sql =====
-- =====================================================================
-- Giants Gym: switch off the admission fee at registration
--   • The administrator can switch it off straight away.
--   • A receptionist or the manager can ask; the fee stays owed until the
--     administrator approves (then it is removed from what the member owes)
--     or declines (then it stays owed).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 014 first. Safe to run again.)
-- =====================================================================

create table if not exists public.admission_waivers (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  member_id       uuid not null references public.members(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  amount          numeric(10,2) not null,
  section         public.gym_section,
  reason          text,
  status          text not null default 'requested' check (status in ('requested', 'approved', 'declined')),
  requested_by    uuid default auth.uid() references public.staff(id) on delete set null,
  requested_at    timestamptz not null default now(),
  decided_by      uuid references public.staff(id) on delete set null,
  decided_at      timestamptz,
  decision_note   text
);
create index if not exists admission_waivers_gym_idx on public.admission_waivers (gym_id, status, requested_at desc);

alter table public.admission_waivers enable row level security;
drop policy if exists aw_read on public.admission_waivers;
drop policy if exists aw_insert on public.admission_waivers;
create policy aw_insert on public.admission_waivers for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and requested_by = auth.uid() and status = 'requested');
create policy aw_read on public.admission_waivers for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or requested_by = auth.uid() or (section is not null and desk_ok(section))));
grant select, insert on public.admission_waivers to authenticated;
grant all on public.admission_waivers to service_role;

drop function if exists public.register_member(text, text, public.gym_section, date, text, text, text, text, text, text, text, uuid, date, numeric, numeric, numeric, public.payment_method, numeric, date);

create or replace function public.register_member(
  p_full_name text, p_phone text, p_section public.gym_section,
  p_date_of_birth date default null,
  p_emergency_name text default null, p_emergency_phone text default null, p_notes text default null,
  p_blood_pressure text default null, p_conditions text default null, p_injuries text default null, p_medications text default null,
  p_plan uuid default null, p_start date default null,
  p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method public.payment_method default 'cash',
  p_discount numeric default 0, p_due_by date default null,
  p_waive_admission boolean default false
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  g gyms; m members; pl plans; sub subscriptions; pay payments;
  v_price numeric; v_adm numeric; v_disc numeric := 0; v_start date := coalesce(p_start, current_date); w admission_waivers;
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
    v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
    v_adm   := case when is_boss() then coalesce(p_admission, g.admission_fee) else g.admission_fee end;
    -- the administrator switches the admission fee off straight away; anyone else asks for it
    if p_waive_admission and is_owner() then v_adm := 0; end if;
    v_disc  := check_discount(p_discount, v_price);
    if coalesce(p_amount, 0) > v_price - v_disc + v_adm then raise exception 'The amount received is more than the total'; end if;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
    values (gid, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, v_adm, auth.uid(), v_disc,
            case when coalesce(p_amount, 0) < v_price - v_disc + v_adm then p_due_by end)
    returning * into sub;

    if coalesce(p_amount, 0) > 0 then
      insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
      values (gid, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Registration')
      returning * into pay;
    end if;

    if p_waive_admission and not is_owner() and v_adm > 0 then
      insert into admission_waivers (gym_id, member_id, subscription_id, amount, section)
      values (gid, m.id, sub.id, v_adm, m.section) returning * into w;
    end if;
  end if;

  return jsonb_build_object(
    'member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section,
    'registration_status', m.registration_status,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date,
    'price', sub.price, 'admission_fee', sub.admission_fee, 'discount', coalesce(sub.discount, 0), 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', coalesce(sub.price + sub.admission_fee, 0) - coalesce(pay.amount, 0),
    'waiver', case when w.id is not null then 'requested' when p_waive_admission and is_owner() then 'approved' end);
end $$;


grant execute on function public.register_member(text, text, public.gym_section, date, text, text, text, text, text, text, text, uuid, date, numeric, numeric, numeric, public.payment_method, numeric, date, boolean) to authenticated;

-- Add a reason to a request (the app calls this right after registering)
create or replace function public.waiver_reason(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update admission_waivers set reason = nullif(trim(p_reason), '')
   where id = p_id and gym_id = my_gym_id() and requested_by = auth.uid() and status = 'requested';
end $$;

-- The administrator approves (fee removed from what the member owes) or declines (fee stays owed)
create or replace function public.decide_waiver(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w admission_waivers;
begin
  if not is_owner() then raise exception 'Only the administrator can approve or decline this'; end if;
  select * into w from admission_waivers where id = p_id and gym_id = my_gym_id() and status = 'requested';
  if not found then raise exception 'This request was already decided'; end if;
  update admission_waivers set status = case when p_approve then 'approved' else 'declined' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = w.id;
  if p_approve then update subscriptions set admission_fee = 0 where id = w.subscription_id; end if;
end $$;

revoke all on function public.waiver_reason(uuid, text), public.decide_waiver(uuid, boolean, text) from public, anon;
grant execute on function public.waiver_reason(uuid, text), public.decide_waiver(uuid, boolean, text) to authenticated;

-- Bell (if 012 was run)
do $do$ begin
  if to_regclass('public.notification_kinds') is null then return; end if;
  insert into public.notification_kinds (kind, default_roles, personal) values ('waiver_request', '{owner}', false), ('waiver_decided', '{}', true)
  on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

  create or replace function public.notify_waiver() returns trigger
  language plpgsql security definer set search_path = public as $f$
  declare nm text := (select full_name || coalesce(' · ' || member_code, '') from members where id = new.member_id);
  begin
    if tg_op = 'INSERT' then
      perform notify(new.gym_id, 'waiver_request', 'Admission fee: switch off?',
        format('%s · Rs %s · asked by %s', nm, to_char(new.amount, 'FM999,999,990'), coalesce((select full_name from staff where id = new.requested_by), 'staff')),
        'member:' || new.member_id, 'waiver:' || new.id, null, new.section::text);
    elsif tg_op = 'UPDATE' and new.reason is distinct from old.reason and new.status = 'requested' and new.reason is not null then
      -- the reason arrives a moment after the request: replace the first notification with one that has it
      delete from notifications where dedupe_key = 'waiver:' || new.id and read_at is null;
      perform notify(new.gym_id, 'waiver_request', 'Admission fee: switch off?',
        format('%s · Rs %s · asked by %s · "%s"', nm, to_char(new.amount, 'FM999,999,990'), coalesce((select full_name from staff where id = new.requested_by), 'staff'), new.reason),
        'member:' || new.member_id, 'waiver2:' || new.id, null, new.section::text);
    elsif tg_op = 'UPDATE' and new.status <> old.status and new.requested_by is not null then
      perform notify(new.gym_id, 'waiver_decided', 'Admission fee ' || case when new.status = 'approved' then 'switched off' else 'kept' end,
        format('%s · Rs %s%s', nm, to_char(new.amount, 'FM999,999,990'), coalesce(' · ' || new.decision_note, '')),
        'member:' || new.member_id, 'waiverdone:' || new.id, new.requested_by);
    end if;
    return new;
  end $f$;
  drop trigger if exists admission_waivers_notify on public.admission_waivers;
  create trigger admission_waivers_notify after insert or update on public.admission_waivers for each row execute function public.notify_waiver();
end $do$;

-- Done. You should see "Success. No rows returned".


-- ===== 021_paper_receipt_no.sql =====
-- =====================================================================
-- Giants Gym: keep the gym's paper receipt number and date with each member
--   Typed in Members → New registration → Membership details
--   (and read from scanned paper forms). Shown on the member's page and
--   receipt.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.members add column if not exists paper_receipt_no text;
alter table public.members add column if not exists paper_receipt_date date;
create index if not exists members_paper_receipt_idx on public.members (gym_id, paper_receipt_no);

-- Done. You should see "Success. No rows returned".


-- ===== 022_name_only_registration.sql =====
-- =====================================================================
-- Giants Gym: register with just a name (administrator only)
--   • The administrator can register someone with only their name; the
--     phone, plan etc. are filled in later. Everyone else still needs a phone.
--   • Such members are marked "Needs details" in Members and listed under
--     Needs attention on the dashboard until the details are filled in.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 020 first. Safe to run again.)
-- =====================================================================

alter table public.members add column if not exists details_pending boolean not null default false;

create or replace function public.register_member(
  p_full_name text, p_phone text, p_section public.gym_section,
  p_date_of_birth date default null,
  p_emergency_name text default null, p_emergency_phone text default null, p_notes text default null,
  p_blood_pressure text default null, p_conditions text default null, p_injuries text default null, p_medications text default null,
  p_plan uuid default null, p_start date default null,
  p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method public.payment_method default 'cash',
  p_discount numeric default 0, p_due_by date default null,
  p_waive_admission boolean default false
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  g gyms; m members; pl plans; sub subscriptions; pay payments;
  v_price numeric; v_adm numeric; v_disc numeric := 0; v_start date := coalesce(p_start, current_date); w admission_waivers;
begin
  if gid is null then raise exception 'Your login isn''t linked to a gym'; end if;
  select * into g from gyms where id = gid;
  -- only the administrator may register with just a name; the rest is filled in later
  if coalesce(trim(p_phone), '') = '' and not is_owner() then raise exception 'Enter a phone number'; end if;

  insert into members (gym_id, full_name, phone, section, date_of_birth, emergency_contact_name, emergency_contact_phone, notes, details_pending)
  values (gid, p_full_name, nullif(trim(p_phone), ''), p_section, p_date_of_birth, nullif(trim(p_emergency_name), ''), nullif(trim(p_emergency_phone), ''), nullif(trim(p_notes), ''),
          coalesce(trim(p_phone), '') = '' or p_plan is null)
  returning * into m;

  if coalesce(p_blood_pressure, p_conditions, p_injuries, p_medications) is not null then
    insert into health_screening (member_id, gym_id, blood_pressure, conditions, injuries, medications, updated_by)
    values (m.id, gid, nullif(trim(p_blood_pressure), ''), nullif(trim(p_conditions), ''), nullif(trim(p_injuries), ''), nullif(trim(p_medications), ''), auth.uid());
  end if;

  if p_plan is not null then
    select * into pl from plans where id = p_plan and gym_id = gid and active;
    if not found then raise exception 'Choose a membership plan'; end if;
    v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
    v_adm   := case when is_boss() then coalesce(p_admission, g.admission_fee) else g.admission_fee end;
    -- the administrator switches the admission fee off straight away; anyone else asks for it
    if p_waive_admission and is_owner() then v_adm := 0; end if;
    v_disc  := check_discount(p_discount, v_price);
    if coalesce(p_amount, 0) > v_price - v_disc + v_adm then raise exception 'The amount received is more than the total'; end if;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
    values (gid, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, v_adm, auth.uid(), v_disc,
            case when coalesce(p_amount, 0) < v_price - v_disc + v_adm then p_due_by end)
    returning * into sub;

    if coalesce(p_amount, 0) > 0 then
      insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
      values (gid, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Registration')
      returning * into pay;
    end if;

    if p_waive_admission and not is_owner() and v_adm > 0 then
      insert into admission_waivers (gym_id, member_id, subscription_id, amount, section)
      values (gid, m.id, sub.id, v_adm, m.section) returning * into w;
    end if;
  end if;

  return jsonb_build_object(
    'member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section,
    'registration_status', m.registration_status,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date,
    'price', sub.price, 'admission_fee', sub.admission_fee, 'discount', coalesce(sub.discount, 0), 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', coalesce(sub.price + sub.admission_fee, 0) - coalesce(pay.amount, 0),
    'waiver', case when w.id is not null then 'requested' when p_waive_admission and is_owner() then 'approved' end);
end $$;


grant execute on function public.register_member(text, text, public.gym_section, date, text, text, text, text, text, text, text, uuid, date, numeric, numeric, numeric, public.payment_method, numeric, date, boolean) to authenticated;

create or replace view public.member_status with (security_invoker = true) as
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
       coalesce(s.price + s.admission_fee - (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = s.id), 0) as balance,
       coalesce((select sum(greatest(0, a.price + a.admission_fee - (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = a.id)))
                   from public.subscriptions a where a.member_id = m.id and not a.cancelled), 0) as total_owed,
       (select min(a.balance_due_date) from public.subscriptions a
         where a.member_id = m.id and not a.cancelled and a.balance_due_date is not null
           and a.price + a.admission_fee > (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = a.id)) as balance_due_date,
       s.discount,
       m.details_pending
from public.members m
left join lateral (
  select * from public.subscriptions s
   where s.member_id = m.id and not s.cancelled
   order by s.end_date desc limit 1
) s on true
left join public.plans p on p.id = s.plan_id
where m.active;

grant select on public.member_status to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 023_admin_only_edits.sql =====
-- =====================================================================
-- Giants Gym: after registering, only the administrator edits
--   • A member's details (name, phone, receipt no., CNIC …) and a
--     membership's dates and fees can be changed only by the administrator.
--   • Whoever registered someone has 30 minutes to finish off the entry
--     (the app adds the receipt no., CNIC etc. right after saving).
--   • Approving, removing / restoring and renewing work as before.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 021 first. Safe to run again.)
-- =====================================================================

create or replace function public.lock_member_edits() returns trigger
language plpgsql security definer set search_path = public as $$
declare locked text[] := array['full_name', 'phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'notes',
                               'father_name', 'cnic', 'address', 'paper_receipt_no', 'paper_receipt_date', 'join_date', 'member_code'];
        k text;
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  foreach k in array locked loop
    if (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
      raise exception 'Only the administrator can change a member''s details after registering';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists members_lock_edits on public.members;
create trigger members_lock_edits before update on public.members for each row execute function public.lock_member_edits();

create or replace function public.lock_subscription_edits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  if (new.start_date, new.end_date, new.price, new.admission_fee, new.plan_id)
     is distinct from (old.start_date, old.end_date, old.price, old.admission_fee, old.plan_id) then
    raise exception 'Only the administrator can change a membership''s dates or fees';
  end if;
  return new;
end $$;
drop trigger if exists subscriptions_lock_edits on public.subscriptions;
create trigger subscriptions_lock_edits before update on public.subscriptions for each row execute function public.lock_subscription_edits();

-- Done. You should see "Success. No rows returned".


-- ===== 024_receipt_dates.sql =====
-- =====================================================================
-- Giants Gym: old paper receipts typed in later keep their real date
--   A member registered today from an old paper receipt: the payment is
--   dated on the receipt date (no time), not today. Payments, day closing,
--   the dashboard and Analysis then count it on that day.
--
--   * payments.time_unknown: the date is right but the time isn't known
--     (the app shows the date only)
--   * set_receipt_date(member, date): moves the registration payment to
--     the receipt date. Called by the app when a receipt date is typed.
--   * Fixes the members already typed in (see the bottom).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.payments add column if not exists time_unknown boolean not null default false;
alter table public.members  add column if not exists paper_receipt_date date;

-- Noon on that day in the gym's time zone (so it never slips into the next/previous day)
create or replace function public.receipt_noon(p_day date, p_gym uuid) returns timestamptz
language sql stable set search_path = public as $$
  select (p_day + time '12:00') at time zone coalesce((select timezone from gyms where id = p_gym), 'Asia/Karachi')
$$;

-- Move the money taken when this member was registered to the receipt date.
-- Administrator: any time. Others: only right after they registered the member themselves.
create or replace function public.set_receipt_date(p_member uuid, p_date date) returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); m members; sub subscriptions; tz text; entered date; n integer := 0;
begin
  select * into m from members where id = p_member and gym_id = g;
  if m.id is null then raise exception 'Member not found'; end if;
  if p_date is null or p_date > gym_today() then raise exception 'Pick a date that is not in the future'; end if;
  select * into sub from subscriptions where member_id = m.id order by created_at limit 1;
  if sub.id is null then return 0; end if;
  if not is_owner() and not (sub.created_by = auth.uid() and sub.created_at > now() - interval '30 minutes') then
    raise exception 'Only the administrator can change the receipt date';
  end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  entered := (sub.created_at at time zone tz)::date;
  -- only the payment(s) taken the day the membership was typed in; later part payments keep their own day
  update payments p
     set paid_at = case when p_date < entered then receipt_noon(p_date, g) else sub.created_at end,
         time_unknown = p_date < entered
   where p.subscription_id = sub.id
     and (p.time_unknown or (p.paid_at at time zone tz)::date = entered);
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.set_receipt_date(uuid, date) to authenticated;

-- One-time fix for members already typed in from old receipts:
--   the gym receipt date if it was typed, otherwise the membership's start
--   date when that is before the day it was typed in. Only the first
--   (registration) membership; renewals are left alone.
with s as (
  select sub.id, sub.start_date, m.paper_receipt_date, coalesce(g.timezone, 'Asia/Karachi') as tz, g.id as gym,
         (sub.created_at at time zone coalesce(g.timezone, 'Asia/Karachi'))::date as entered,
         row_number() over (partition by sub.member_id order by sub.created_at) as rn
    from subscriptions sub join members m on m.id = sub.member_id join gyms g on g.id = m.gym_id
), t as (
  select id, tz, gym, entered, coalesce(paper_receipt_date, case when start_date < entered then start_date end) as rd
    from s where rn = 1
)
update payments p
   set paid_at = receipt_noon(t.rd, t.gym), time_unknown = true
  from t
 where p.subscription_id = t.id and t.rd is not null and t.rd < t.entered
   and not p.time_unknown
   and (p.paid_at at time zone t.tz)::date = t.entered;

-- Done. You should see "Success. No rows returned" (or "UPDATE n").


-- ===== 025_desk_fix_details.sql =====
-- =====================================================================
-- Giants Gym: receptionists can fix what's flagged on a member
--   After registering, only the administrator edits a member's details
--   (023). Receptionists and managers may now also:
--     • add the full name when only one name was written
--       (the new name must have at least two words)
--     • fill in details that are still empty: phone, father's name,
--       CNIC, date of birth, address, emergency contact
--   They can't change anything that is already filled in.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 023 first. Safe to run again.)
-- =====================================================================

create or replace function public.lock_member_edits() returns trigger
language plpgsql security definer set search_path = public as $$
declare locked text[] := array['full_name', 'phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'notes',
                               'father_name', 'cnic', 'address', 'paper_receipt_no', 'paper_receipt_date', 'join_date', 'member_code'];
        fillable text[] := array['phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'father_name', 'cnic', 'address'];
        k text; o text; n text;
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  foreach k in array locked loop
    o := nullif(trim(to_jsonb(old) ->> k), ''); n := nullif(trim(to_jsonb(new) ->> k), '');
    if n is distinct from o then
      -- one-word name -> full name
      if k = 'full_name' and is_staff() and o is not null and o !~ '\s' and n ~ '\S+\s+\S+' then continue; end if;
      -- empty -> filled in
      if k = any(fillable) and is_staff() and o is null and n is not null then continue; end if;
      raise exception 'Only the administrator can change a member''s details after registering';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists members_lock_edits on public.members;
create trigger members_lock_edits before update on public.members for each row execute function public.lock_member_edits();

-- Done. You should see "Success. No rows returned".


-- ===== 026_day_pass_sections.sql =====
-- =====================================================================
-- Giants Gym: separate day pass prices for Gents and Ladies
--   • day_pass_price stays the Gents price; day_pass_price_ladies is new.
--   • The gents receptionist sells Gents day passes, the ladies
--     receptionist Ladies day passes; the administrator / manager pick.
--   • Set both prices in Plans & Fees → Day pass.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 016 first. Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists day_pass_price_ladies numeric(10,2) check (day_pass_price_ladies >= 0);
-- start the ladies price at the current price
update public.gyms set day_pass_price_ladies = day_pass_price where day_pass_price_ladies is null;

-- Managers may change both day pass prices (like the admission fee)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'admission_fee', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies'];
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


-- ===== 027_workout_plans.sql =====
-- =====================================================================
-- Giants Gym: Workout Plans (stage 1)
--   • Personal training is switched on per member by the administrator
--     (with their trainer and what the member may see in their login).
--   • Trainers design plans for PT members of their own section and send
--     them to the administrator. Nothing reaches the member until the
--     administrator approves it. Approved plans are locked; a change makes
--     a new version that needs approval again.
--   • A shared list of standard exercises.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-026 first. Safe to run again.)
-- =====================================================================

/* ---------------- members: personal training switch (administrator only) ---------------- */
alter table public.members add column if not exists pt_active  boolean not null default false;
alter table public.members add column if not exists pt_trainer uuid references public.staff(id) on delete set null;
alter table public.members add column if not exists app_access jsonb not null default '{}'::jsonb;   -- {"workout":true,"diet":false,"progress":true,"log":true}

create or replace function public.guard_member_pt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_owner()
     and (new.pt_active, new.pt_trainer, new.app_access) is distinct from (old.pt_active, old.pt_trainer, old.app_access) then
    raise exception 'Only the administrator can switch personal training or member app access';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_pt on public.members;
create trigger members_guard_pt before update on public.members for each row execute function public.guard_member_pt();

/* ---------------- exercises ---------------- */
alter table public.exercises add column if not exists category text;          -- strength, cardio, mobility, core, rehab
alter table public.exercises add column if not exists level    text;          -- beginner, intermediate, advanced
alter table public.exercises add column if not exists tags     text[] not null default '{}';   -- e.g. spinal_flexion, overhead, knee_deep_flexion (for later safety checks)
alter table public.exercises add column if not exists active   boolean not null default true;
create unique index if not exists exercises_shared_name on public.exercises (lower(name)) where gym_id is null;

/* ---------------- plans ---------------- */
alter table public.workout_plans      alter column gym_id set default public.my_gym_id();
alter table public.workout_plan_items alter column gym_id set default public.my_gym_id();
alter table public.exercises          alter column gym_id drop not null;
alter table public.workout_plans add column if not exists status       text not null default 'draft';
alter table public.workout_plans add column if not exists version      int  not null default 1;
alter table public.workout_plans add column if not exists parent_id    uuid references public.workout_plans(id) on delete set null;
alter table public.workout_plans add column if not exists goal         text;
alter table public.workout_plans add column if not exists level        text;
alter table public.workout_plans add column if not exists split        text;
alter table public.workout_plans add column if not exists days_per_week int;
alter table public.workout_plans add column if not exists weeks        int;
alter table public.workout_plans add column if not exists day_names    text[] not null default '{}';
alter table public.workout_plans add column if not exists precautions  text;
alter table public.workout_plans add column if not exists created_by   uuid references auth.users(id) default auth.uid();
alter table public.workout_plans add column if not exists submitted_at timestamptz;
alter table public.workout_plans add column if not exists reviewed_by  uuid references auth.users(id);
alter table public.workout_plans add column if not exists reviewed_at  timestamptz;
alter table public.workout_plans add column if not exists review_note  text;
alter table public.workout_plans add column if not exists updated_at   timestamptz not null default now();
do $$ begin
  alter table public.workout_plans add constraint workout_plans_status_chk check (status in ('draft', 'submitted', 'changes', 'approved', 'archived'));
exception when duplicate_object then null; end $$;
create index if not exists workout_plans_member_idx on public.workout_plans (gym_id, member_id, status);

alter table public.workout_plan_items add column if not exists rpe   text;   -- effort out of 10, e.g. "7" or "7-8"
alter table public.workout_plan_items add column if not exists tempo text;   -- e.g. "3-1-1"
alter table public.workout_plan_items drop constraint if exists workout_plan_items_day_number_check;
do $$ begin
  alter table public.workout_plan_items add constraint workout_plan_items_day_chk check (day_number between 1 and 7);
exception when duplicate_object then null; end $$;

/* ---------------- who may work on a member's plan ---------------- */
-- Administrator and manager: everyone. Trainer: members of their own section (or members assigned to them).
create or replace function public.can_coach(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner() or is_manager()
      or (has_role('{trainer}') and exists (select 1 from members x where x.id = m and x.gym_id = my_gym_id()
            and (x.pt_trainer = auth.uid() or my_section() is null or x.section = my_section())))
$$;
grant execute on function public.can_coach(uuid) to authenticated;

-- Items can be changed only while the plan is a draft / sent back (or by the administrator while reviewing)
create or replace function public.plan_editable(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workout_plans w where w.id = p and w.gym_id = my_gym_id() and can_coach(w.member_id)
                   and (w.status in ('draft', 'changes') or (is_owner() and w.status = 'submitted')))
$$;
grant execute on function public.plan_editable(uuid) to authenticated;

-- Member may see their plan only once approved and switched on for them
create or replace function public.my_access(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (app_access ->> k)::boolean from members where user_id = auth.uid() and active), false)
$$;
grant execute on function public.my_access(text) to authenticated;

drop policy if exists wp_staff on public.workout_plans;   drop policy if exists wp_self on public.workout_plans;
drop policy if exists wp_read on public.workout_plans;    drop policy if exists wp_insert on public.workout_plans;
drop policy if exists wp_update on public.workout_plans;  drop policy if exists wp_delete on public.workout_plans;
create policy wp_read on public.workout_plans for select to authenticated
  using (gym_id = my_gym_id() and is_coach() and can_coach(member_id));
create policy wp_self on public.workout_plans for select to authenticated
  using (member_id = my_member_id() and status = 'approved' and my_access('workout'));
create policy wp_insert on public.workout_plans for insert to authenticated
  with check (gym_id = my_gym_id() and is_coach() and can_coach(member_id)
              and (is_owner() or exists (select 1 from members x where x.id = member_id and x.pt_active)));
create policy wp_update on public.workout_plans for update to authenticated
  using (gym_id = my_gym_id() and is_coach() and can_coach(member_id)) with check (gym_id = my_gym_id());
create policy wp_delete on public.workout_plans for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or (created_by = auth.uid() and status in ('draft', 'changes'))));

drop policy if exists wpi_staff on public.workout_plan_items; drop policy if exists wpi_self on public.workout_plan_items;
drop policy if exists wpi_read on public.workout_plan_items;  drop policy if exists wpi_write on public.workout_plan_items;
create policy wpi_read on public.workout_plan_items for select to authenticated
  using (gym_id = my_gym_id() and is_coach() and exists (select 1 from workout_plans w where w.id = plan_id and can_coach(w.member_id)));
create policy wpi_self on public.workout_plan_items for select to authenticated
  using (exists (select 1 from workout_plans w where w.id = plan_id and w.member_id = my_member_id() and w.status = 'approved') and my_access('workout'));
create policy wpi_write on public.workout_plan_items for all to authenticated
  using (gym_id = my_gym_id() and plan_editable(plan_id)) with check (gym_id = my_gym_id() and plan_editable(plan_id));

/* ---------------- the approval rules ---------------- */
create or replace function public.guard_workout_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare review text[] := array['status', 'reviewed_by', 'reviewed_at', 'review_note', 'submitted_at', 'updated_at'];
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if auth.uid() is not null and not is_owner() then
      new.status := 'draft'; new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    end if;
    return new;
  end if;
  new.updated_at := now();
  if auth.uid() is null or is_owner() then
    if new.status = 'submitted' and old.status is distinct from 'submitted' then new.submitted_at := now(); end if;
    return new;
  end if;
  -- not the administrator
  if (new.reviewed_by, new.reviewed_at, new.review_note) is distinct from (old.reviewed_by, old.reviewed_at, old.review_note) then
    raise exception 'Only the administrator reviews plans';
  end if;
  if new.status is distinct from old.status then
    if (old.status in ('draft', 'changes') and new.status = 'submitted') then new.submitted_at := now();
    elsif (old.status = 'submitted' and new.status = 'draft') then null;   -- take it back to change something
    else raise exception 'Only the administrator can approve a plan';
    end if;
  end if;
  if old.status not in ('draft', 'changes') and (to_jsonb(new) - review) is distinct from (to_jsonb(old) - review) then
    raise exception 'This plan is with the administrator or already approved. Make a new version to change it';
  end if;
  return new;
end $$;
drop trigger if exists workout_plans_guard on public.workout_plans;
create trigger workout_plans_guard before insert or update on public.workout_plans for each row execute function public.guard_workout_plan();

-- Administrator: approve, or send back with a note
create or replace function public.review_plan(p_plan uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w workout_plans; mname text;
begin
  if not is_owner() then raise exception 'Only the administrator reviews plans'; end if;
  select * into w from workout_plans where id = p_plan and gym_id = my_gym_id();
  if w.id is null then raise exception 'Plan not found'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Write what needs changing'; end if;
  select full_name into mname from members where id = w.member_id;
  if p_approve then
    update workout_plans set status = 'archived', active = false where member_id = w.member_id and status = 'approved' and id <> w.id;
    update workout_plans set status = 'approved', active = true, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '') where id = w.id;
  else
    update workout_plans set status = 'changes', reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note) where id = w.id;
  end if;
  if w.created_by is not null and w.created_by <> auth.uid() then
    perform notify(w.gym_id, 'plan_reviewed', case when p_approve then 'Plan approved' else 'Plan sent back' end,
      format('%s · %s%s', coalesce(mname, 'Member'), w.name, case when coalesce(trim(p_note), '') <> '' then ' · “' || trim(p_note) || '”' else '' end),
      'workouts:' || w.id, 'plan_rev:' || w.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, w.created_by);
  end if;
end $$;
grant execute on function public.review_plan(uuid, boolean, text) to authenticated;

-- Change an approved (or sent) plan: copy it into a new draft version
create or replace function public.new_plan_version(p_plan uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare w workout_plans; nid uuid;
begin
  select * into w from workout_plans where id = p_plan and gym_id = my_gym_id();
  if w.id is null or not is_coach() or not can_coach(w.member_id) then raise exception 'Plan not found'; end if;
  if exists (select 1 from workout_plans where parent_id = w.id and status in ('draft', 'submitted', 'changes')) then
    select id into nid from workout_plans where parent_id = w.id and status in ('draft', 'submitted', 'changes') limit 1;
    return nid;
  end if;
  insert into workout_plans (gym_id, member_id, trainer_id, name, notes, start_date, active, status, version, parent_id, goal, level, split,
                             days_per_week, weeks, day_names, precautions, created_by)
  values (w.gym_id, w.member_id, w.trainer_id, w.name, w.notes, greatest(w.start_date, current_date), false, 'draft', w.version + 1, w.id, w.goal, w.level, w.split,
          w.days_per_week, w.weeks, w.day_names, w.precautions, auth.uid())
  returning id into nid;
  insert into workout_plan_items (gym_id, plan_id, day_number, exercise_id, sets, reps, weight_kg, rest_seconds, sort_order, notes, rpe, tempo)
  select gym_id, nid, day_number, exercise_id, sets, reps, weight_kg, rest_seconds, sort_order, notes, rpe, tempo from workout_plan_items where plan_id = w.id;
  return nid;
end $$;
grant execute on function public.new_plan_version(uuid) to authenticated;

/* ---------------- notifications ---------------- */
insert into public.notification_kinds (kind, default_roles, personal) values
  ('plan_submitted', '{owner}', false),
  ('plan_reviewed', '{}', true)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

create or replace function public.notify_plan_submitted() returns trigger
language plpgsql security definer set search_path = public as $$
declare mname text; who text;
begin
  if new.status = 'submitted' and old.status is distinct from 'submitted' then
    select full_name into mname from members where id = new.member_id;
    select full_name into who from staff where id = new.created_by;
    perform notify(new.gym_id, 'plan_submitted', 'Workout plan to approve',
      format('%s · %s%s · from %s', coalesce(mname, 'Member'), new.name, case when new.version > 1 then ' (version ' || new.version || ')' else '' end, coalesce(who, 'trainer')),
      'workouts:' || new.id, 'plan_sub:' || new.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
  end if;
  return new;
end $$;
drop trigger if exists workout_plans_notify on public.workout_plans;
create trigger workout_plans_notify after update on public.workout_plans for each row execute function public.notify_plan_submitted();

/* ---------------- standard exercises (shared by every gym) ---------------- */
insert into public.exercises (gym_id, name, muscle_group, equipment, category, level, tags)
select null, v.name, v.mg, v.eq, v.cat, v.lvl, v.tags::text[] from (values
  -- chest
  ('Barbell bench press', 'Chest', 'Barbell', 'strength', 'intermediate', '{}'),
  ('Dumbbell bench press', 'Chest', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('Incline dumbbell press', 'Chest', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('Incline barbell press', 'Chest', 'Barbell', 'strength', 'intermediate', '{}'),
  ('Machine chest press', 'Chest', 'Machine', 'strength', 'beginner', '{}'),
  ('Cable fly', 'Chest', 'Cable', 'strength', 'beginner', '{}'),
  ('Pec deck', 'Chest', 'Machine', 'strength', 'beginner', '{}'),
  ('Push-up', 'Chest', 'Bodyweight', 'strength', 'beginner', '{}'),
  ('Dips', 'Chest', 'Bodyweight', 'strength', 'intermediate', '{shoulder_extension}'),
  -- back
  ('Lat pulldown', 'Back', 'Cable', 'strength', 'beginner', '{}'),
  ('Pull-up', 'Back', 'Bodyweight', 'strength', 'intermediate', '{}'),
  ('Assisted pull-up', 'Back', 'Machine', 'strength', 'beginner', '{}'),
  ('Seated cable row', 'Back', 'Cable', 'strength', 'beginner', '{}'),
  ('Chest-supported dumbbell row', 'Back', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('One-arm dumbbell row', 'Back', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('Barbell row', 'Back', 'Barbell', 'strength', 'intermediate', '{spinal_load}'),
  ('T-bar row', 'Back', 'Machine', 'strength', 'intermediate', '{spinal_load}'),
  ('Straight-arm pulldown', 'Back', 'Cable', 'strength', 'beginner', '{}'),
  ('Back extension', 'Lower back', 'Bench', 'strength', 'beginner', '{spinal_extension}'),
  -- shoulders
  ('Dumbbell shoulder press', 'Shoulders', 'Dumbbells', 'strength', 'beginner', '{overhead}'),
  ('Barbell overhead press', 'Shoulders', 'Barbell', 'strength', 'intermediate', '{overhead,spinal_load}'),
  ('Machine shoulder press', 'Shoulders', 'Machine', 'strength', 'beginner', '{overhead}'),
  ('Lateral raise', 'Shoulders', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('Cable lateral raise', 'Shoulders', 'Cable', 'strength', 'beginner', '{}'),
  ('Rear delt fly', 'Shoulders', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('Face pull', 'Shoulders', 'Cable', 'strength', 'beginner', '{}'),
  ('Upright row', 'Shoulders', 'Barbell', 'strength', 'intermediate', '{shoulder_impingement}'),
  -- arms
  ('Barbell curl', 'Biceps', 'Barbell', 'strength', 'beginner', '{}'),
  ('Dumbbell curl', 'Biceps', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('Hammer curl', 'Biceps', 'Dumbbells', 'strength', 'beginner', '{}'),
  ('Cable curl', 'Biceps', 'Cable', 'strength', 'beginner', '{}'),
  ('Preacher curl', 'Biceps', 'Machine', 'strength', 'beginner', '{}'),
  ('Triceps pushdown', 'Triceps', 'Cable', 'strength', 'beginner', '{}'),
  ('Overhead triceps extension', 'Triceps', 'Cable', 'strength', 'beginner', '{overhead}'),
  ('Skull crusher', 'Triceps', 'Barbell', 'strength', 'intermediate', '{}'),
  ('Close-grip bench press', 'Triceps', 'Barbell', 'strength', 'intermediate', '{}'),
  -- legs
  ('Back squat', 'Quads', 'Barbell', 'strength', 'intermediate', '{spinal_load,knee_deep_flexion}'),
  ('Goblet squat', 'Quads', 'Dumbbells', 'strength', 'beginner', '{knee_deep_flexion}'),
  ('Front squat', 'Quads', 'Barbell', 'strength', 'advanced', '{spinal_load,knee_deep_flexion}'),
  ('Leg press', 'Quads', 'Machine', 'strength', 'beginner', '{knee_deep_flexion}'),
  ('Hack squat', 'Quads', 'Machine', 'strength', 'intermediate', '{knee_deep_flexion}'),
  ('Leg extension', 'Quads', 'Machine', 'strength', 'beginner', '{}'),
  ('Walking lunge', 'Quads', 'Dumbbells', 'strength', 'intermediate', '{knee_deep_flexion,balance}'),
  ('Bulgarian split squat', 'Quads', 'Dumbbells', 'strength', 'intermediate', '{knee_deep_flexion,balance}'),
  ('Step-up', 'Quads', 'Dumbbells', 'strength', 'beginner', '{balance}'),
  ('Box squat to bench', 'Quads', 'Bodyweight', 'rehab', 'beginner', '{}'),
  ('Romanian deadlift', 'Hamstrings', 'Barbell', 'strength', 'intermediate', '{spinal_load,hip_hinge}'),
  ('Dumbbell Romanian deadlift', 'Hamstrings', 'Dumbbells', 'strength', 'beginner', '{hip_hinge}'),
  ('Deadlift', 'Hamstrings', 'Barbell', 'strength', 'advanced', '{spinal_load,hip_hinge}'),
  ('Lying leg curl', 'Hamstrings', 'Machine', 'strength', 'beginner', '{}'),
  ('Seated leg curl', 'Hamstrings', 'Machine', 'strength', 'beginner', '{}'),
  ('Hip thrust', 'Glutes', 'Barbell', 'strength', 'beginner', '{}'),
  ('Glute bridge', 'Glutes', 'Bodyweight', 'strength', 'beginner', '{}'),
  ('Cable kickback', 'Glutes', 'Cable', 'strength', 'beginner', '{}'),
  ('Hip abduction machine', 'Glutes', 'Machine', 'strength', 'beginner', '{}'),
  ('Standing calf raise', 'Calves', 'Machine', 'strength', 'beginner', '{}'),
  ('Seated calf raise', 'Calves', 'Machine', 'strength', 'beginner', '{}'),
  -- core
  ('Plank', 'Core', 'Bodyweight', 'core', 'beginner', '{}'),
  ('Side plank', 'Core', 'Bodyweight', 'core', 'beginner', '{}'),
  ('Dead bug', 'Core', 'Bodyweight', 'core', 'beginner', '{}'),
  ('Bird dog', 'Core', 'Bodyweight', 'core', 'beginner', '{}'),
  ('Pallof press', 'Core', 'Cable', 'core', 'beginner', '{}'),
  ('Cable crunch', 'Core', 'Cable', 'core', 'intermediate', '{spinal_flexion}'),
  ('Hanging knee raise', 'Core', 'Bodyweight', 'core', 'intermediate', '{}'),
  ('Crunch', 'Core', 'Bodyweight', 'core', 'beginner', '{spinal_flexion}'),
  ('Farmer carry', 'Core', 'Dumbbells', 'core', 'beginner', '{}'),
  -- cardio / conditioning
  ('Treadmill walk (incline)', 'Cardio', 'Treadmill', 'cardio', 'beginner', '{}'),
  ('Treadmill run', 'Cardio', 'Treadmill', 'cardio', 'intermediate', '{impact}'),
  ('Exercise bike', 'Cardio', 'Exercise bike', 'cardio', 'beginner', '{}'),
  ('Cross trainer', 'Cardio', 'Cross trainer', 'cardio', 'beginner', '{}'),
  ('Rowing machine', 'Cardio', 'Rowing machine', 'cardio', 'intermediate', '{}'),
  ('Stair climber', 'Cardio', 'Stair climber', 'cardio', 'intermediate', '{}'),
  ('Kettlebell swing', 'Full body', 'Kettlebell', 'cardio', 'intermediate', '{hip_hinge,spinal_load}'),
  ('Battle ropes', 'Full body', 'Ropes', 'cardio', 'intermediate', '{}'),
  ('Burpee', 'Full body', 'Bodyweight', 'cardio', 'intermediate', '{impact}'),
  ('Jumping jacks', 'Full body', 'Bodyweight', 'cardio', 'beginner', '{impact}'),
  -- mobility / rehab
  ('Cat-camel', 'Spine', 'Bodyweight', 'mobility', 'beginner', '{}'),
  ('Hip flexor stretch', 'Hips', 'Bodyweight', 'mobility', 'beginner', '{}'),
  ('Thoracic rotation', 'Spine', 'Bodyweight', 'mobility', 'beginner', '{}'),
  ('Band pull-apart', 'Shoulders', 'Band', 'rehab', 'beginner', '{}'),
  ('Band external rotation', 'Shoulders', 'Band', 'rehab', 'beginner', '{}'),
  ('Wall slide', 'Shoulders', 'Bodyweight', 'rehab', 'beginner', '{}'),
  ('Clamshell', 'Glutes', 'Band', 'rehab', 'beginner', '{}'),
  ('Straight leg raise', 'Quads', 'Bodyweight', 'rehab', 'beginner', '{}'),
  ('Terminal knee extension', 'Quads', 'Band', 'rehab', 'beginner', '{}'),
  ('McGill curl-up', 'Core', 'Bodyweight', 'rehab', 'beginner', '{}')
) as v(name, mg, eq, cat, lvl, tags)
where not exists (select 1 from public.exercises e where e.gym_id is null and lower(e.name) = lower(v.name));

-- Done. You should see "Success. No rows returned".


-- ===== 028_staff_hr.sql =====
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


-- ===== 029_trainer_privacy.sql =====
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


-- ===== 030_pt_requests.sql =====
-- =====================================================================
-- Giants Gym: trainers ask for members (personal training requests)
--   • A trainer searches members of their section (name and member no.
--     only) and asks for one to be put on personal training with them.
--   • While the request waits, the trainer can already draft a workout
--     plan for that member and send it for approval.
--   • Once sent, the trainer can't open the plan again until the
--     administrator approves it.
--   • Approving the plan (or the request) puts the member on personal
--     training with that trainer. Declining removes the trainer's access.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 027 and 029 first. Safe to run again.)
-- =====================================================================

create table if not exists public.pt_requests (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  trainer_id  uuid not null default auth.uid() references public.staff(id) on delete cascade,
  note        text,
  status      text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'withdrawn')),
  decided_by  uuid,
  decided_at  timestamptz,
  decision_note text,
  created_at  timestamptz not null default now()
);
create unique index if not exists pt_requests_open on public.pt_requests (member_id, trainer_id) where status = 'requested';
alter table public.pt_requests enable row level security;

-- A member of my section that a trainer may ask for (the trainer can't read the members table for them yet)
create or replace function public.pt_requestable(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members x where x.id = m and x.gym_id = my_gym_id() and x.active
                   and (my_section() is null or x.section = my_section()))
$$;
grant execute on function public.pt_requestable(uuid) to authenticated;
drop policy if exists ptr_read on public.pt_requests;   drop policy if exists ptr_insert on public.pt_requests;
drop policy if exists ptr_update on public.pt_requests;
create policy ptr_read on public.pt_requests for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or trainer_id = auth.uid()));
create policy ptr_insert on public.pt_requests for insert to authenticated
  with check (gym_id = my_gym_id() and has_role('{trainer}') and trainer_id = auth.uid() and status = 'requested' and pt_requestable(member_id));
-- the trainer can withdraw their own request; deciding is done by pt_decide()
create policy ptr_update on public.pt_requests for update to authenticated
  using (gym_id = my_gym_id() and trainer_id = auth.uid() and status = 'requested')
  with check (status = 'withdrawn');
grant select, insert, update on public.pt_requests to authenticated;

create or replace function public.has_pt_request(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pt_requests r where r.member_id = m and r.trainer_id = auth.uid() and r.status = 'requested')
$$;
grant execute on function public.has_pt_request(uuid) to authenticated;

-- Trainer may work on: their own members, and members they've asked for
create or replace function public.can_coach(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner() or is_manager() or (has_role('{trainer}') and (is_my_pt(m) or has_pt_request(m)))
$$;

-- Members: the trainer also sees a member they've asked for (no money is on the members table)
drop policy if exists members_staff_read on public.members;
create policy members_staff_read on public.members for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(section) or (has_role('{trainer}') and (pt_trainer = auth.uid() or has_pt_request(id)))));

-- Plans: a trainer can draft for a member they've asked for (no PT switch needed yet)
drop policy if exists wp_insert on public.workout_plans;
create policy wp_insert on public.workout_plans for insert to authenticated
  with check (gym_id = my_gym_id() and is_coach() and can_coach(member_id));

-- Once sent for approval, the trainer can't open the plan's exercises until it's approved
drop policy if exists wpi_read on public.workout_plan_items;
create policy wpi_read on public.workout_plan_items for select to authenticated
  using (gym_id = my_gym_id() and is_coach() and exists (select 1 from workout_plans w where w.id = plan_id and can_coach(w.member_id)
           and (not has_role('{trainer}') or w.status <> 'submitted')));

-- The trainer can't pull a sent plan back any more (it stays with the administrator)
create or replace function public.guard_workout_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare review text[] := array['status', 'reviewed_by', 'reviewed_at', 'review_note', 'submitted_at', 'updated_at'];
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if auth.uid() is not null and not is_owner() then
      new.status := 'draft'; new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    end if;
    return new;
  end if;
  new.updated_at := now();
  if auth.uid() is null or is_owner() then
    if new.status = 'submitted' and old.status is distinct from 'submitted' then new.submitted_at := now(); end if;
    return new;
  end if;
  if (new.reviewed_by, new.reviewed_at, new.review_note) is distinct from (old.reviewed_by, old.reviewed_at, old.review_note) then
    raise exception 'Only the administrator reviews plans';
  end if;
  if new.status is distinct from old.status then
    if (old.status in ('draft', 'changes') and new.status = 'submitted') then new.submitted_at := now();
    else raise exception 'Only the administrator can approve a plan';
    end if;
  end if;
  if old.status not in ('draft', 'changes') and (to_jsonb(new) - review) is distinct from (to_jsonb(old) - review) then
    raise exception 'This plan is with the administrator or already approved. Make a new version to change it';
  end if;
  return new;
end $$;

-- Search members of my section to ask for (name and member no. only)
create or replace function public.pt_search(q text) returns table (member_id uuid, full_name text, member_code text, section text, mine boolean, requested boolean, has_trainer boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.full_name, m.member_code, m.section::text, coalesce(m.pt_trainer = auth.uid(), false),
         exists (select 1 from pt_requests r where r.member_id = m.id and r.trainer_id = auth.uid() and r.status = 'requested'),
         m.pt_trainer is not null and m.pt_trainer <> auth.uid()
    from members m
   where m.gym_id = my_gym_id() and m.active and m.registration_status = 'approved' and has_role('{trainer}')
     and (my_section() is null or m.section = my_section())
     and length(trim(coalesce(q, ''))) >= 2
     and (m.full_name ilike '%' || trim(q) || '%' or m.member_code ilike '%' || trim(q) || '%')
   order by m.full_name limit 20
$$;
grant execute on function public.pt_search(text) to authenticated;

-- Administrator: approve / decline a request
create or replace function public.pt_decide(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r pt_requests; mname text;
begin
  if not is_owner() then raise exception 'Only the administrator decides personal training'; end if;
  select * into r from pt_requests where id = p_id and gym_id = my_gym_id();
  if r.id is null or r.status <> 'requested' then raise exception 'Request not found'; end if;
  update pt_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(trim(p_note), '') where id = r.id;
  if p_approve then
    update members set pt_active = true, pt_trainer = r.trainer_id,
           app_access = coalesce(app_access, '{}'::jsonb) || '{"workout": true}'::jsonb where id = r.member_id;
    update pt_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(), decision_note = 'Given to another trainer'
     where member_id = r.member_id and status = 'requested' and id <> r.id;
  end if;
  select full_name into mname from members where id = r.member_id;
  perform notify(r.gym_id, 'pt_decided', case when p_approve then 'Personal training approved' else 'Personal training request declined' end,
    format('%s%s', coalesce(mname, 'Member'), case when coalesce(trim(p_note), '') <> '' then ' · “' || trim(p_note) || '”' else '' end),
    'members', 'pt_dec:' || r.id, r.trainer_id);
end $$;
grant execute on function public.pt_decide(uuid, boolean, text) to authenticated;

-- Approving a plan for a member someone asked for also approves that request
create or replace function public.review_plan(p_plan uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w workout_plans; mname text; req uuid;
begin
  if not is_owner() then raise exception 'Only the administrator reviews plans'; end if;
  select * into w from workout_plans where id = p_plan and gym_id = my_gym_id();
  if w.id is null then raise exception 'Plan not found'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Write what needs changing'; end if;
  select full_name into mname from members where id = w.member_id;
  if p_approve then
    select id into req from pt_requests where member_id = w.member_id and trainer_id = w.created_by and status = 'requested' limit 1;
    if req is not null then perform pt_decide(req, true, null); end if;
    update workout_plans set status = 'archived', active = false where member_id = w.member_id and status = 'approved' and id <> w.id;
    update workout_plans set status = 'approved', active = true, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '') where id = w.id;
  else
    update workout_plans set status = 'changes', reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note) where id = w.id;
  end if;
  if w.created_by is not null and w.created_by <> auth.uid() then
    perform notify(w.gym_id, 'plan_reviewed', case when p_approve then 'Plan approved' else 'Plan sent back' end,
      format('%s · %s%s', coalesce(mname, 'Member'), w.name, case when coalesce(trim(p_note), '') <> '' then ' · “' || trim(p_note) || '”' else '' end),
      'workouts:' || w.id, 'plan_rev:' || w.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, w.created_by);
  end if;
end $$;

-- The trainer's list: their members, plus the ones they've asked for
drop function if exists public.my_trainees();
create or replace function public.my_trainees() returns table (
  member_id uuid, full_name text, member_code text, phone text, section text, gender text, date_of_birth date,
  join_date date, plan_name text, start_date date, end_date date, status text, days_left int, pt_active boolean, requested boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.full_name, m.member_code, case when m.pt_trainer = auth.uid() then m.phone end, m.section::text, m.gender, m.date_of_birth, m.join_date,
         p.name, s.start_date, s.end_date,
         case when s.id is null then 'no_plan' when s.end_date < current_date then 'expired'
              when s.end_date <= current_date + 7 then 'expiring_soon' else 'active' end,
         (s.end_date - current_date)::int, m.pt_active and m.pt_trainer = auth.uid(),
         m.pt_trainer is distinct from auth.uid()
    from members m
    left join lateral (select * from subscriptions s where s.member_id = m.id and not s.cancelled order by s.end_date desc limit 1) s on true
    left join plans p on p.id = s.plan_id
   where m.gym_id = my_gym_id() and m.active and has_role('{trainer}')
     and (m.pt_trainer = auth.uid() or exists (select 1 from pt_requests r where r.member_id = m.id and r.trainer_id = auth.uid() and r.status = 'requested'))
   order by m.full_name
$$;
grant execute on function public.my_trainees() to authenticated;

/* ---------------- notifications ---------------- */
insert into public.notification_kinds (kind, default_roles, personal) values
  ('pt_request', '{owner}', false),
  ('pt_decided', '{}', true)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

create or replace function public.notify_pt_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare mname text; who text;
begin
  select full_name into mname from members where id = new.member_id;
  select full_name into who from staff where id = new.trainer_id;
  perform notify(new.gym_id, 'pt_request', 'Personal training request',
    format('%s asks for %s%s', coalesce(who, 'A trainer'), coalesce(mname, 'a member'), coalesce(' · “' || nullif(trim(new.note), '') || '”', '')),
    'workouts:requests', 'ptr:' || new.id);
  return new;
end $$;
drop trigger if exists pt_requests_notify on public.pt_requests;
create trigger pt_requests_notify after insert on public.pt_requests for each row execute function public.notify_pt_request();

-- Done. You should see "Success. No rows returned".


-- ===== 031_supervisor_details.sql =====
-- =====================================================================
-- Giants Gym: medical supervisor details for printed plans
--   Your name, credentials and clinic details, printed on every approved
--   workout plan. Set them in Settings → Medical supervisor.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists supervisor jsonb not null default '{}'::jsonb;

-- Done. You should see "Success. No rows returned".


-- ===== 032_public_page.sql =====
-- =====================================================================
-- Giants Gym: the public page (gym.html)
--   A page anyone can open (no login): timings, WhatsApp, call,
--   directions, about, services, optional prices, and the clinic.
--   It can only READ what public_gym_info() lists below. Nothing else
--   in the database is visible to it.
--   Fill it in from Settings → Public page.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists public_info jsonb not null default '{}'::jsonb;
-- public_info: about, services, whatsapp, map, instagram, facebook, days, show_prices, show_clinic

drop function if exists public.public_gym_info();
create or replace function public.public_gym_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', g.name, 'address', g.address, 'phone', g.phone,
    'gents_open', to_char(g.gents_open, 'HH24:MI'), 'gents_close', to_char(g.gents_close, 'HH24:MI'),
    'ladies_open', to_char(g.ladies_open, 'HH24:MI'), 'ladies_close', to_char(g.ladies_close, 'HH24:MI'),
    'timezone', g.timezone,
    'info', g.public_info - 'show_prices',
    'supervisor', jsonb_build_object('name', g.supervisor ->> 'name', 'title', g.supervisor ->> 'title', 'credentials', g.supervisor ->> 'credentials'),
    'admission_fee', case when (g.public_info ->> 'show_prices')::boolean then g.admission_fee end,
    'day_pass', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.day_pass_price, 'ladies', coalesce(g.day_pass_price_ladies, g.day_pass_price)) end,
    'plans', case when (g.public_info ->> 'show_prices')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'days', p.duration_days, 'months', p.duration_months,
                                                    'section', p.section, 'pt', p.includes_pt) order by p.section nulls first, p.price), '[]'::jsonb)
         from plans p where p.gym_id = g.id and p.active) end)
  from gyms g order by g.created_at limit 1
$$;
revoke all on function public.public_gym_info() from public;
grant execute on function public.public_gym_info() to anon, authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 033_seasonal_timings.sql =====
-- =====================================================================
-- Giants Gym: two (or more) timings per section, summer and winter
--   • Each section can have up to 3 timings a day, e.g. Gents
--     6 am – 11 am and 4 pm – 11 pm.
--   • Separate summer and winter timings. The app switches by date
--     (you choose when summer and winter start), or you pick one.
--   • Receptionists can use the app during any of their section's timings.
--   • The public page shows the timings in use.
--   Set them in Settings → Section timings.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 032 first. Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists section_hours jsonb not null default '{}'::jsonb;
-- section_hours = { "mode": "auto" | "summer" | "winter", "summer_from": "04-01", "winter_from": "10-15",
--                   "summer": { "gents": [["06:00","11:00"],["16:00","23:00"]], "ladies": [["10:00","16:00"]] },
--                   "winter": { ... } }

-- Which season's timings are in use today
create or replace function public.gym_season(p_gym uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(h ->> 'mode', 'auto') in ('summer', 'winter') then h ->> 'mode'
    when d >= coalesce(h ->> 'summer_from', '04-01') and d < coalesce(h ->> 'winter_from', '10-15') then 'summer'
    when coalesce(h ->> 'summer_from', '04-01') > coalesce(h ->> 'winter_from', '10-15')       -- summer that runs over new year (southern hemisphere)
         and (d >= coalesce(h ->> 'summer_from', '04-01') or d < coalesce(h ->> 'winter_from', '10-15')) then 'summer'
    else 'winter' end
  from (select g.section_hours as h, to_char(now() at time zone g.timezone, 'MM-DD') as d from gyms g where g.id = p_gym) x
$$;

-- Today's timings for a section: [["06:00","11:00"], …]. Falls back to the single opening/closing time.
create or replace function public.section_slots(p_gym uuid, p_sec public.gym_section) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(g.section_hours -> gym_season(g.id) -> p_sec::text, '[]'::jsonb),
    case when (case p_sec when 'gents' then g.gents_open else g.ladies_open end) is not null
          and (case p_sec when 'gents' then g.gents_close else g.ladies_close end) is not null
         then jsonb_build_array(jsonb_build_array(
                to_char(case p_sec when 'gents' then g.gents_open else g.ladies_open end, 'HH24:MI'),
                to_char(case p_sec when 'gents' then g.gents_close else g.ladies_close end, 'HH24:MI')))
         else '[]'::jsonb end)
  from gyms g where g.id = p_gym
$$;

-- Is this section open right now? Open during any of its timings. No timings = always open.
create or replace function public.section_open(p_gym uuid, p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  with s as (select section_slots(p_gym, p_sec) as slots,
                    (select (now() at time zone timezone)::time from gyms where id = p_gym) as t)
  select case when jsonb_array_length(coalesce(slots, '[]'::jsonb)) = 0 then true
    else exists (select 1 from jsonb_array_elements(slots) e,
                   lateral (select (e ->> 0)::time as o, (e ->> 1)::time as c) x
                  where case when o < c then t >= o and t < c else t >= o or t < c end) end
  from s
$$;

-- What the app needs to know about the signed-in staff member (now with all of today's timings)
create or replace function public.desk_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', s.role, 'section', s.section, 'active', s.active,
    'open', case when s.role = 'front_desk' and s.section is not null then section_open(s.gym_id, s.section) else true end,
    'opens',  case when s.section is not null then section_slots(s.gym_id, s.section) -> 0 ->> 0 end,
    'closes', case when s.section is not null then section_slots(s.gym_id, s.section) -> -1 ->> 1 end,
    'slots',  case when s.section is not null then section_slots(s.gym_id, s.section) end,
    'season', gym_season(s.gym_id))
  from staff s join gyms g on g.id = s.gym_id
  where s.id = auth.uid()
$$;

-- Managers may change timings too (like before)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'section_hours', 'admission_fee', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;

grant execute on function public.gym_season(uuid), public.section_slots(uuid, public.gym_section) to authenticated;

-- The public page: today's timings for both sections, and both seasons
drop function if exists public.public_gym_info();
create or replace function public.public_gym_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', g.name, 'address', g.address, 'phone', g.phone,
    'gents_open', to_char(g.gents_open, 'HH24:MI'), 'gents_close', to_char(g.gents_close, 'HH24:MI'),
    'ladies_open', to_char(g.ladies_open, 'HH24:MI'), 'ladies_close', to_char(g.ladies_close, 'HH24:MI'),
    'season', gym_season(g.id),
    'slots', jsonb_build_object('gents', section_slots(g.id, 'gents'), 'ladies', section_slots(g.id, 'ladies')),
    'seasons', g.section_hours - 'mode',
    'timezone', g.timezone,
    'info', g.public_info - 'show_prices',
    'supervisor', jsonb_build_object('name', g.supervisor ->> 'name', 'title', g.supervisor ->> 'title', 'credentials', g.supervisor ->> 'credentials'),
    'admission_fee', case when (g.public_info ->> 'show_prices')::boolean then g.admission_fee end,
    'day_pass', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.day_pass_price, 'ladies', coalesce(g.day_pass_price_ladies, g.day_pass_price)) end,
    'plans', case when (g.public_info ->> 'show_prices')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'days', p.duration_days, 'months', p.duration_months,
                                                    'section', p.section, 'pt', p.includes_pt) order by p.section nulls first, p.price), '[]'::jsonb)
         from plans p where p.gym_id = g.id and p.active) end)
  from gyms g order by g.created_at limit 1
$$;
revoke all on function public.public_gym_info() from public;
grant execute on function public.public_gym_info() to anon, authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 034_public_community.sql =====
-- =====================================================================
-- Giants Gym: "Join our WhatsApp community" on the public page
--   Uses the community link from Settings → Front desk. You can hide it
--   in Settings → Public page.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 033 first. Safe to run again.)
-- =====================================================================

-- The public page: now also the WhatsApp community link (unless switched off in Settings → Public page)
drop function if exists public.public_gym_info();
create or replace function public.public_gym_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', g.name, 'address', g.address, 'phone', g.phone,
    'gents_open', to_char(g.gents_open, 'HH24:MI'), 'gents_close', to_char(g.gents_close, 'HH24:MI'),
    'ladies_open', to_char(g.ladies_open, 'HH24:MI'), 'ladies_close', to_char(g.ladies_close, 'HH24:MI'),
    'season', gym_season(g.id),
    'slots', jsonb_build_object('gents', section_slots(g.id, 'gents'), 'ladies', section_slots(g.id, 'ladies')),
    'seasons', g.section_hours - 'mode',
    'timezone', g.timezone,
    'community', case when coalesce((g.public_info ->> 'show_community')::boolean, true) then g.whatsapp_community_url end,
    'info', g.public_info - 'show_prices',
    'supervisor', jsonb_build_object('name', g.supervisor ->> 'name', 'title', g.supervisor ->> 'title', 'credentials', g.supervisor ->> 'credentials'),
    'admission_fee', case when (g.public_info ->> 'show_prices')::boolean then g.admission_fee end,
    'day_pass', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.day_pass_price, 'ladies', coalesce(g.day_pass_price_ladies, g.day_pass_price)) end,
    'plans', case when (g.public_info ->> 'show_prices')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'days', p.duration_days, 'months', p.duration_months,
                                                    'section', p.section, 'pt', p.includes_pt) order by p.section nulls first, p.price), '[]'::jsonb)
         from plans p where p.gym_id = g.id and p.active) end)
  from gyms g order by g.created_at limit 1
$$;
revoke all on function public.public_gym_info() from public;
grant execute on function public.public_gym_info() to anon, authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 035_feedback.sql =====
-- =====================================================================
-- Giants Gym: feedback & complaints from the public page
--   • Anyone who scans the receipt QR can leave feedback, a complaint,
--     a suggestion or a compliment on gym.html, without signing in.
--   • The public page can only SEND feedback through submit_gym_feedback();
--     it can't read anything.
--   • The administrator and managers read it in the app (Feedback),
--     mark it in progress or resolved, and add notes. A bell notification
--     arrives with each new message.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 012 first. Safe to run again.)
-- =====================================================================

create table if not exists public.gym_feedback (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  kind        text not null check (kind in ('feedback', 'complaint', 'suggestion', 'compliment')),
  rating      int check (rating between 1 and 5),
  message     text not null check (length(trim(message)) between 2 and 2000),
  tags        text[] not null default '{}',
  section     text check (section in ('gents', 'ladies')),
  name        text check (length(name) <= 80),
  phone       text check (length(phone) <= 30),
  member_code text check (length(member_code) <= 20),
  status      text not null default 'new' check (status in ('new', 'in_progress', 'resolved')),
  note        text,
  handled_by  uuid,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists gym_feedback_created_idx on public.gym_feedback (gym_id, created_at desc);
alter table public.gym_feedback enable row level security;
drop policy if exists gfb_read on public.gym_feedback;  drop policy if exists gfb_update on public.gym_feedback;
drop policy if exists gfb_delete on public.gym_feedback;
create policy gfb_read   on public.gym_feedback for select to authenticated using (gym_id = my_gym_id() and is_boss());
create policy gfb_update on public.gym_feedback for update to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id());
create policy gfb_delete on public.gym_feedback for delete to authenticated using (gym_id = my_gym_id() and is_owner());
grant select, update, delete on public.gym_feedback to authenticated;

-- What was written can't be changed; only status and notes
create or replace function public.stamp_gym_feedback() returns trigger
language plpgsql as $$
begin
  if new.status = 'resolved' and old.status <> 'resolved' then new.resolved_at := now(); end if;
  if new.status <> 'resolved' then new.resolved_at := null; end if;
  new.handled_by := auth.uid();
  new.created_at := old.created_at; new.message := old.message; new.kind := old.kind; new.rating := old.rating; new.tags := old.tags;
  new.name := old.name; new.phone := old.phone; new.member_code := old.member_code; new.section := old.section; new.gym_id := old.gym_id;
  return new;
end $$;
drop trigger if exists gym_feedback_stamp on public.gym_feedback;
create trigger gym_feedback_stamp before update on public.gym_feedback for each row execute function public.stamp_gym_feedback();

-- Sending feedback from the public page (with simple limits against spam)
create or replace function public.submit_gym_feedback(p_kind text, p_rating int, p_message text, p_tags text[] default '{}',
                                                      p_section text default null, p_name text default null,
                                                      p_phone text default null, p_member text default null)
returns text language plpgsql security definer set search_path = public as $$
declare g uuid := (select id from gyms order by created_at limit 1);
        msg text := left(trim(coalesce(p_message, '')), 2000);
        tg text[] := coalesce((select array_agg(distinct left(trim(x), 40)) from unnest(coalesce(p_tags, '{}')) x where length(trim(x)) > 0), '{}');
begin
  if g is null then raise exception 'Gym not found'; end if;
  if array_length(tg, 1) > 12 then tg := tg[1:12]; end if;
  if length(msg) < 2 and array_length(tg, 1) > 0 then msg := array_to_string(tg, ', '); end if;   -- only topics tapped
  if p_kind not in ('feedback', 'complaint', 'suggestion', 'compliment') then raise exception 'Please choose what this is about'; end if;
  if length(msg) < 2 then raise exception 'Please write a few words'; end if;
  if p_rating is not null and p_rating not between 1 and 5 then raise exception 'Rating must be 1 to 5'; end if;
  if (select count(*) from gym_feedback where gym_id = g and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many messages right now. Please try again in a few minutes.';
  end if;
  if exists (select 1 from gym_feedback where gym_id = g and message = msg and created_at > now() - interval '1 hour') then
    return 'duplicate';   -- same text sent twice (double tap): keep one
  end if;
  insert into gym_feedback (gym_id, kind, rating, message, tags, section, name, phone, member_code)
  values (g, p_kind, p_rating, msg, tg, case when p_section in ('gents', 'ladies') then p_section end,
          nullif(left(trim(p_name), 80), ''), nullif(left(trim(p_phone), 30), ''), nullif(upper(left(trim(p_member), 20)), ''));
  return 'ok';
end $$;
revoke all on function public.submit_gym_feedback(text, int, text, text[], text, text, text, text) from public;
grant execute on function public.submit_gym_feedback(text, int, text, text[], text, text, text, text) to anon, authenticated;

-- Bell notification for the administrator and managers
insert into public.notification_kinds (kind, default_roles, personal) values ('feedback', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.notify_gym_feedback() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify(new.gym_id, 'feedback',
    case new.kind when 'complaint' then 'New complaint' when 'compliment' then 'New compliment' when 'suggestion' then 'New suggestion' else 'New feedback' end,
    coalesce(repeat('★', new.rating) || ' · ', '') || left(new.message, 90) || coalesce(' · ' || new.name, ''),
    'feedback', 'gfb:' || new.id);
  return new;
end $$;
drop trigger if exists gym_feedback_notify on public.gym_feedback;
create trigger gym_feedback_notify after insert on public.gym_feedback for each row execute function public.notify_gym_feedback();

-- Done. You should see "Success. No rows returned".


-- ===== 036_staff_without_login.sql =====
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


-- ===== 037_training_updates.sql =====
-- 037: Training & updates
-- The administrator posts "what's new" notes and training videos; staff see them in Training,
-- get a notification, and the administrator sees who has watched/read each one.
-- Safe to run more than once.

-- ---------- Posts ----------
create table if not exists public.app_updates (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  kind        text not null default 'update' check (kind in ('update', 'training')),
  title       text not null check (length(title) between 1 and 120),
  body        text check (length(body) <= 4000),
  video_path  text,                              -- file in the private 'training' bucket: <gym id>/<file>
  video_url   text check (video_url is null or video_url ~* '^https?://'),   -- or a YouTube / Drive link
  language    text check (language in ('en', 'ur', 'both')),
  roles       text[] not null default '{}',      -- who it is for; empty = all staff
  pinned      boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists app_updates_gym on public.app_updates (gym_id, created_at desc);

create table if not exists public.app_update_seen (
  update_id  uuid not null references public.app_updates(id) on delete cascade,
  user_id    uuid not null default auth.uid(),
  seen_at    timestamptz not null default now(),
  primary key (update_id, user_id)
);

alter table public.app_updates     enable row level security;
alter table public.app_update_seen enable row level security;

-- Is this post meant for me?
create or replace function public.update_for_me(u public.app_updates) returns boolean
language sql stable security definer set search_path = public as $$
  select u.gym_id = my_gym_id() and is_staff()
     and (is_owner() or cardinality(u.roles) = 0 or my_staff_role()::text = any (u.roles))
$$;

drop policy if exists upd_read   on public.app_updates;
drop policy if exists upd_write  on public.app_updates;
create policy upd_read  on public.app_updates for select to authenticated using (public.update_for_me(app_updates));
create policy upd_write on public.app_updates for all to authenticated
  using (gym_id = public.my_gym_id() and public.is_owner())
  with check (gym_id = public.my_gym_id() and public.is_owner());

drop policy if exists seen_mine  on public.app_update_seen;
drop policy if exists seen_owner on public.app_update_seen;
drop policy if exists seen_add   on public.app_update_seen;
create policy seen_mine  on public.app_update_seen for select to authenticated using (user_id = auth.uid());
create policy seen_owner on public.app_update_seen for select to authenticated
  using (public.is_owner() and exists (select 1 from public.app_updates u where u.id = update_id and u.gym_id = public.my_gym_id()));
create policy seen_add   on public.app_update_seen for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.app_updates u where u.id = update_id and public.update_for_me(u)));

grant select, insert, update, delete on public.app_updates to authenticated;
grant select, insert on public.app_update_seen to authenticated;
grant all on public.app_updates, public.app_update_seen to service_role;

-- ---------- Notify the people it is for ----------
insert into public.notification_kinds (kind, default_roles, personal)
values ('app_update', '{manager,front_desk,trainer}', true)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

create or replace function public.notify_app_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  for s in select id from staff
           where gym_id = new.gym_id and active and coalesce(has_login, true) and role::text <> 'owner'
             and (cardinality(new.roles) = 0 or role::text = any (new.roles))
  loop
    perform notify(new.gym_id, 'app_update',
      case when new.kind = 'training' then 'New training video' else 'App updated' end,
      new.title, 'training', 'upd:' || new.id, s.id);
  end loop;
  return new;
end $$;
drop trigger if exists app_updates_notify on public.app_updates;
create trigger app_updates_notify after insert on public.app_updates for each row execute function public.notify_app_update();

-- ---------- Private video storage: one folder per gym, 50 MB a file ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('training', 'training', false, 52428800, array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "training read"   on storage.objects;
drop policy if exists "training upload" on storage.objects;
drop policy if exists "training delete" on storage.objects;
create policy "training read" on storage.objects for select to authenticated
  using (bucket_id = 'training' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());
create policy "training upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'training' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_owner());
create policy "training delete" on storage.objects for delete to authenticated
  using (bucket_id = 'training' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_owner());

-- Done. You should see "Success. No rows returned".


-- ===== 038_biometric.sql =====
-- 038: Biometric machine (ZKTeco K50) → staff attendance
-- The gym laptop runs "Giants Gym Attendance Sync". Every couple of minutes it reads new punches from the
-- machine and sends them here with a secret sync key. Each punch becomes a check-in / check-out in Staff.
-- Safe to run more than once.

-- ---------- Machine ID on each staff member (the User ID enrolled on the machine) ----------
alter table public.staff add column if not exists bio_id integer check (bio_id is null or bio_id between 1 and 999999999);
create unique index if not exists staff_bio_id_uniq on public.staff (gym_id, bio_id) where bio_id is not null;

-- ---------- Connected machines (one sync key each; only its hash is stored) ----------
create table if not exists public.bio_devices (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  name        text not null default 'Reception machine' check (length(name) between 1 and 60),
  key_hash    text not null unique,
  key_hint    text,                                   -- last 4 characters, to tell keys apart
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  last_seen   timestamptz,
  last_info   jsonb,                                  -- serial number, firmware, records on machine, laptop clock
  punches_total integer not null default 0
);

-- ---------- Every punch received (kept even when the ID is not linked to anyone yet) ----------
create table if not exists public.bio_punches (
  id          bigint generated always as identity primary key,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  device_id   uuid references public.bio_devices(id) on delete set null,
  bio_id      integer not null,
  punched_at  timestamptz not null,
  state       smallint,
  staff_id    uuid references public.staff(id) on delete set null,
  received_at timestamptz not null default now(),
  unique (gym_id, bio_id, punched_at)
);
create index if not exists bio_punches_gym_time on public.bio_punches (gym_id, punched_at desc);

alter table public.bio_devices enable row level security;
alter table public.bio_punches enable row level security;
drop policy if exists bio_devices_boss on public.bio_devices;
drop policy if exists bio_devices_del  on public.bio_devices;
drop policy if exists bio_punches_boss on public.bio_punches;
create policy bio_devices_boss on public.bio_devices for select to authenticated using (gym_id = public.my_gym_id() and public.is_boss());
create policy bio_devices_del  on public.bio_devices for delete to authenticated using (gym_id = public.my_gym_id() and public.is_boss());
create policy bio_punches_boss on public.bio_punches for select to authenticated using (gym_id = public.my_gym_id() and public.is_boss());
grant select, delete on public.bio_devices to authenticated;
grant select on public.bio_punches to authenticated;
grant all on public.bio_devices, public.bio_punches to service_role;

-- ---------- Make a sync key (shown once) ----------
create or replace function public.bio_new_key(p_name text default 'Reception machine') returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can connect a machine'; end if;
  k := 'gg_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into bio_devices (gym_id, name, key_hash, key_hint)
  values (my_gym_id(), coalesce(nullif(trim(p_name), ''), 'Reception machine'), encode(sha256(convert_to(k, 'UTF8')), 'hex'), right(k, 4));
  return k;
end $$;
revoke all on function public.bio_new_key(text) from public, anon;
grant execute on function public.bio_new_key(text) to authenticated;

-- ---------- Turn one punch into a check-in / check-out ----------
create or replace function public.bio_apply(p_staff uuid, p_gym uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare tz text; d date; a staff_attendance;
begin
  tz := coalesce((select timezone from gyms where id = p_gym), 'Asia/Karachi');
  d := (p_at at time zone tz)::date;
  select * into a from staff_attendance where staff_id = p_staff and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, gym_id, work_date, check_in, source) values (p_staff, p_gym, d, p_at, 'device');
  elsif a.check_in is null or p_at < a.check_in then
    -- an earlier punch than we have: it becomes the check-in, the old check-in may become the check-out
    update staff_attendance
       set check_in = p_at, source = 'device',
           check_out = case when a.check_in is not null and a.check_in - p_at >= interval '2 minutes'
                            then greatest(coalesce(a.check_out, a.check_in), a.check_in) else a.check_out end
     where id = a.id;
  elsif p_at - a.check_in >= interval '2 minutes' and (a.check_out is null or p_at > a.check_out) then
    update staff_attendance set check_out = p_at where id = a.id;
  end if;
end $$;
revoke all on function public.bio_apply(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------- The laptop calls this ----------
create or replace function public.bio_upload(p_key text, p_punches jsonb, p_info jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices; p jsonb; v_id int; v_at timestamptz; v_staff uuid; n_new int := 0; n_match int := 0;
        unknown int[] := '{}'; newid bigint; today date;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  if jsonb_typeof(coalesce(p_punches, '[]')) <> 'array' or jsonb_array_length(coalesce(p_punches, '[]')) > 2000 then
    raise exception 'Send at most 2000 punches at a time';
  end if;
  today := (now() at time zone coalesce((select timezone from gyms where id = dev.gym_id), 'Asia/Karachi'))::date;
  for p in select * from jsonb_array_elements(coalesce(p_punches, '[]')) loop
    begin
      v_id := (p->>'id')::int;
      v_at := (p->>'t')::timestamptz;
    exception when others then continue;   -- skip a malformed record, keep the rest
    end;
    if v_id is null or v_at is null or v_at > now() + interval '1 day' or v_at < now() - interval '400 days' then continue; end if;
    select id into v_staff from staff where gym_id = dev.gym_id and bio_id = v_id;
    insert into bio_punches (gym_id, device_id, bio_id, punched_at, state, staff_id)
    values (dev.gym_id, dev.id, v_id, v_at, nullif(p->>'s', '')::smallint, v_staff)
    on conflict (gym_id, bio_id, punched_at) do nothing
    returning id into newid;
    if newid is null then continue; end if;
    n_new := n_new + 1; newid := null;
    if v_staff is not null then
      n_match := n_match + 1;
      perform bio_apply(v_staff, dev.gym_id, v_at);
    elsif not v_id = any (unknown) then
      unknown := unknown || v_id;
    end if;
  end loop;
  update bio_devices set last_seen = now(), last_info = coalesce(p_info, last_info), punches_total = punches_total + n_new where id = dev.id;
  return jsonb_build_object('ok', true, 'received', jsonb_array_length(coalesce(p_punches, '[]')), 'new', n_new,
                            'matched', n_match, 'unknown_ids', to_jsonb(unknown), 'machine', dev.name);
end $$;
revoke all on function public.bio_upload(text, jsonb, jsonb) from public;
grant execute on function public.bio_upload(text, jsonb, jsonb) to anon, authenticated;

-- ---------- Linking an unknown ID later fills in that person's attendance from the stored punches ----------
create or replace function public.bio_link(p_staff uuid, p_bio integer) returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid; r record; n int := 0;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change machine IDs'; end if;
  select gym_id into g from staff where id = p_staff;
  if g is distinct from my_gym_id() then raise exception 'Staff member not found'; end if;
  if p_bio is not null and exists (select 1 from staff where gym_id = g and bio_id = p_bio and id <> p_staff) then
    raise exception 'Machine ID % is already given to %', p_bio, (select full_name from staff where gym_id = g and bio_id = p_bio and id <> p_staff);
  end if;
  update staff set bio_id = p_bio where id = p_staff;
  update bio_punches set staff_id = null where gym_id = g and staff_id = p_staff and bio_id is distinct from p_bio;
  if p_bio is null then return 0; end if;
  for r in select id, punched_at from bio_punches where gym_id = g and bio_id = p_bio and staff_id is null
             and punched_at > now() - interval '62 days' order by punched_at loop
    update bio_punches set staff_id = p_staff where id = r.id;
    perform bio_apply(p_staff, g, r.punched_at); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_link(uuid, integer) from public, anon;
grant execute on function public.bio_link(uuid, integer) to authenticated;

-- ---------- Late alerts only for today's punches (not for a backlog the laptop sends after being off) ----------
create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; st time; grace int; local_in time;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  if new.work_date < (now() at time zone tz)::date then return new; end if;
  select case when c.staff_id is not null then (case when c.off then null else c.start_time end) else s.start_time end into st
  from staff p
  left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from new.work_date)::int
  left join staff_roster_changes c on c.staff_id = p.id and c.on_date = new.work_date
  where p.id = new.staff_id;
  if st is null then return new; end if;
  grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
  local_in := (new.check_in at time zone tz)::time;
  if local_in > st + make_interval(mins => grace) then
    perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
      format('%s · in at %s (shift %s)', (select full_name from staff where id = new.staff_id), to_char(local_in, 'HH12:MI am'), to_char(st, 'HH12:MI am')),
      'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
  end if;
  return new;
end $$;

-- Done. You should see "Success. No rows returned".


-- ===== 039_member_app.sql =====
-- =====================================================================
-- 039: Member app (member.html)
--   • Members sign in with their phone + a 6-digit PIN. Only members you switch on get a login
--     (member card → Member app login; done through the gym-member-admin function).
--   • A member sees only their own membership, receipts, visits, approved plans and progress.
--   • They can ask to renew (with a payment screenshot), ask for personal training,
--     log weight / measurements and send feedback. Requests arrive in "Member requests".
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- =====================================================================

/* ---------- Security first: staff-only helpers never treat a member as staff ---------- */
-- Before member logins existed, my_gym_id() also returned a member's gym. Now it is staff-only,
-- so every "same gym" rule in the app stays closed to members.
create or replace function public.my_gym_id() returns uuid
language sql stable security definer set search_path = public as $$
  select gym_id from staff where id = auth.uid() and active
$$;

alter table public.members add column if not exists app_login     boolean not null default false;
alter table public.members add column if not exists app_last_seen timestamptz;

-- The signed-in member (only while their login is switched on)
create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from members where user_id = auth.uid() and active and app_login
$$;
create or replace function public.my_access(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (app_access ->> k)::boolean from members where user_id = auth.uid() and active and app_login), false)
$$;

-- Old member self-read rules from 001 are replaced by member_home(); drop the ones that showed
-- everything (approved-only workout rules from 027 stay).
drop policy if exists members_self_read on public.members;
drop policy if exists subs_self_read on public.subscriptions;
drop policy if exists att_self_read on public.attendance;
drop policy if exists log_self_all on public.workout_logs;
drop policy if exists health_self on public.health_screening;
drop policy if exists pay_self    on public.payments;
drop policy if exists meas_self   on public.measurements;
drop policy if exists diet_self   on public.diet_plans;

/* ---------- Requests from the member app ---------- */
create table if not exists public.member_requests (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  section     public.gym_section,
  kind        text not null check (kind in ('renewal', 'pt')),
  plan_id     uuid references public.plans(id) on delete set null,
  amount      numeric(10,2) check (amount is null or amount >= 0),
  method      text check (method in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other')),
  txn_ref     text check (length(txn_ref) <= 60),
  proof_path  text,
  note        text check (length(note) <= 500),
  status      text not null default 'new' check (status in ('new', 'done', 'declined')),
  reply       text check (length(reply) <= 300),
  handled_by  uuid,
  handled_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists member_requests_gym on public.member_requests (gym_id, status, created_at desc);
alter table public.member_requests enable row level security;

create or replace function public.sees_member_request(r public.member_requests) returns boolean
language sql stable security definer set search_path = public as $$
  select r.gym_id = my_gym_id() and (
       is_boss()
    or (r.kind = 'renewal' and has_role('{front_desk}') and (my_section() is null or r.section is null or r.section = my_section()))
    or (r.kind = 'pt' and has_role('{trainer}') and (my_section() is null or r.section is null or r.section = my_section())))
$$;
drop policy if exists mreq_read on public.member_requests;
create policy mreq_read on public.member_requests for select to authenticated using (public.sees_member_request(member_requests));
grant select on public.member_requests to authenticated;
grant all on public.member_requests to service_role;

insert into public.notification_kinds (kind, default_roles, personal)
values ('member_request', '{owner,manager,front_desk}', false), ('member_pt_request', '{owner,manager,trainer}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- Staff: mark a request done / declined
create or replace function public.member_request_handle(p_id uuid, p_status text, p_reply text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r member_requests;
begin
  select * into r from member_requests where id = p_id;
  if not found or not sees_member_request(r) then raise exception 'Request not found'; end if;
  if p_status not in ('new', 'done', 'declined') then raise exception 'Unknown status'; end if;
  update member_requests set status = p_status, reply = nullif(trim(coalesce(p_reply, '')), ''),
         handled_by = case when p_status = 'new' then null else auth.uid() end,
         handled_at = case when p_status = 'new' then null else now() end
   where id = p_id;
end $$;
revoke all on function public.member_request_handle(uuid, text, text) from public, anon;
grant execute on function public.member_request_handle(uuid, text, text) to authenticated;

/* ---------- Payment screenshots: private bucket, one folder per gym / member ---------- */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-proofs', 'member-proofs', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.my_member_folder() returns text
language sql stable security definer set search_path = public as $$
  select gym_id::text || '/' || id::text from members where user_id = auth.uid() and active and app_login
$$;
grant execute on function public.my_member_folder() to authenticated;

drop policy if exists "member proofs upload" on storage.objects;
drop policy if exists "member proofs read"   on storage.objects;
create policy "member proofs upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'member-proofs' and public.my_member_folder() is not null
              and name like public.my_member_folder() || '/%');
create policy "member proofs read" on storage.objects for select to authenticated
  using (bucket_id = 'member-proofs' and (
         (public.my_member_folder() is not null and name like public.my_member_folder() || '/%')
      or ((storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff())));

/* ---------- Everything the member's home screen needs, in one call ---------- */
create or replace function public.member_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; g gyms; s record; tz text; today date; v_balance numeric; v_owed numeric; v_due date;
        v_status text; v_wk jsonb; v_diet jsonb; v_trainer text;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  select * into g from gyms where id = m.gym_id;
  tz := coalesce(g.timezone, 'Asia/Karachi');
  today := (now() at time zone tz)::date;
  update members set app_last_seen = now() where id = m.id;

  select sb.*, p.name as plan_name, p.duration_days, p.includes_pt into s
    from subscriptions sb left join plans p on p.id = sb.plan_id
   where sb.member_id = m.id and not sb.cancelled order by sb.end_date desc limit 1;
  if s.id is not null then
    v_balance := greatest(0, s.price + coalesce(s.admission_fee, 0) - (select coalesce(sum(amount), 0) from payments x where x.subscription_id = s.id));
  end if;
  select coalesce(sum(greatest(0, a.price + coalesce(a.admission_fee, 0) - (select coalesce(sum(amount), 0) from payments x where x.subscription_id = a.id))), 0),
         min(a.balance_due_date) filter (where a.price + coalesce(a.admission_fee, 0) > (select coalesce(sum(amount), 0) from payments x where x.subscription_id = a.id))
    into v_owed, v_due
    from subscriptions a where a.member_id = m.id and not a.cancelled;
  v_status := case when m.registration_status = 'pending' then 'pending'
                   when s.id is null then 'no_plan'
                   when s.end_date < today then 'expired'
                   when s.end_date <= today + 7 then 'expiring_soon'
                   else 'active' end;
  select full_name into v_trainer from staff where id = coalesce(m.pt_trainer, s.trainer_id);

  if coalesce((m.app_access ->> 'workout')::boolean, false) then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', w.id, 'name', w.name, 'goal', w.goal, 'level', w.level, 'split', w.split, 'weeks', w.weeks,
             'days_per_week', w.days_per_week, 'day_names', to_jsonb(w.day_names), 'notes', w.notes, 'precautions', w.precautions,
             'start_date', w.start_date, 'approved_at', w.reviewed_at,
             'items', (select coalesce(jsonb_agg(jsonb_build_object('day', i.day_number, 'exercise', e.name, 'muscle', e.muscle_group,
                         'sets', i.sets, 'reps', i.reps, 'kg', i.weight_kg, 'rest', i.rest_seconds, 'notes', i.notes, 'video', e.video_url)
                         order by i.day_number, i.sort_order), '[]'::jsonb)
                       from workout_plan_items i join exercises e on e.id = i.exercise_id where i.plan_id = w.id))
           order by w.reviewed_at desc nulls last), '[]'::jsonb) into v_wk
      from workout_plans w where w.member_id = m.id and w.status = 'approved' and w.active;
  end if;
  if coalesce((m.app_access ->> 'diet')::boolean, false) then
    select coalesce(jsonb_agg(jsonb_build_object('title', d.title, 'content', d.content, 'date', d.created_at) order by d.created_at desc), '[]'::jsonb)
      into v_diet from diet_plans d where d.member_id = m.id and d.active;
  end if;

  return jsonb_build_object(
    'member', jsonb_build_object('id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'phone', m.phone,
                                 'joined', m.join_date, 'pt', m.pt_active, 'trainer', v_trainer, 'today', today),
    'membership', jsonb_build_object('status', v_status, 'plan', s.plan_name, 'start', s.start_date, 'end', s.end_date,
                                     'days_left', case when s.id is not null then s.end_date - today end,
                                     'total_days', case when s.id is not null then greatest(1, s.end_date - s.start_date) end,
                                     'balance', coalesce(v_balance, 0), 'owed', coalesce(v_owed, 0), 'due_date', v_due, 'includes_pt', s.includes_pt),
    'gym', jsonb_build_object('name', g.name, 'phone', g.phone, 'address', g.address, 'community', g.whatsapp_community_url,
                              'season', gym_season(g.id), 'slots', jsonb_build_object('gents', section_slots(g.id, 'gents'), 'ladies', section_slots(g.id, 'ladies')),
                              'info', g.public_info - 'show_prices'),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'days', p.duration_days,
                                                           'months', p.duration_months, 'pt', p.includes_pt) order by p.price), '[]'::jsonb)
                from plans p where p.gym_id = m.gym_id and p.active and (p.section is null or m.section is null or p.section = m.section)),
    'payments', (select coalesce(jsonb_agg(x order by x.paid_at desc), '[]'::jsonb) from (
                   select py.id, py.receipt_no, py.amount, py.method, py.paid_at, py.note, py.txn_ref, py.verified_at is not null as verified,
                          pl.name as plan, sb.start_date, sb.end_date
                     from payments py left join subscriptions sb on sb.id = py.subscription_id left join plans pl on pl.id = sb.plan_id
                    where py.member_id = m.id order by py.paid_at desc limit 40) x),
    'visits', jsonb_build_object(
                'month', (select count(*) from attendance a where a.member_id = m.id and (a.checked_in_at at time zone tz)::date >= date_trunc('month', today)::date),
                'last30', (select count(*) from attendance a where a.member_id = m.id and a.checked_in_at > now() - interval '30 days'),
                'recent', (select coalesce(jsonb_agg(t order by t desc), '[]'::jsonb) from (select a.checked_in_at as t from attendance a where a.member_id = m.id order by a.checked_in_at desc limit 14) z)),
    'workout', v_wk, 'diet', v_diet,
    'progress', (select coalesce(jsonb_agg(jsonb_build_object('date', me.measured_on, 'weight', me.weight_kg, 'height', me.height_cm, 'fat', me.body_fat_pct,
                                                              'chest', me.chest_cm, 'waist', me.waist_cm, 'arms', me.arms_cm, 'thighs', me.thighs_cm) order by me.measured_on), '[]'::jsonb)
                   from (select * from measurements where member_id = m.id order by measured_on desc limit 60) me),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'reply', r.reply, 'plan', p.name,
                                                              'amount', r.amount, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from member_requests where member_id = m.id order by created_at desc limit 20) r left join plans p on p.id = r.plan_id)
  );
end $$;
revoke all on function public.member_home() from public, anon;
grant execute on function public.member_home() to authenticated;

/* ---------- Member actions ---------- */
create or replace function public.member_request(p_kind text, p_plan uuid default null, p_method text default null,
                                                 p_txn text default null, p_proof text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare m members; v_amount numeric; v_id uuid; v_plan text;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if p_kind not in ('renewal', 'pt') then raise exception 'Unknown request'; end if;
  if exists (select 1 from member_requests where member_id = m.id and kind = p_kind and status = 'new') then
    raise exception 'You already have a % request waiting. Reception will get back to you soon.', case when p_kind = 'pt' then 'personal training' else 'renewal' end;
  end if;
  if p_kind = 'renewal' then
    select price, name into v_amount, v_plan from plans where id = p_plan and gym_id = m.gym_id and active;
    if v_plan is null then raise exception 'Choose a plan'; end if;
    if p_method is not null and p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how you are paying'; end if;
    if p_proof is not null and p_proof not like m.gym_id::text || '/' || m.id::text || '/%' then raise exception 'Upload the screenshot again'; end if;
  end if;
  insert into member_requests (gym_id, member_id, section, kind, plan_id, amount, method, txn_ref, proof_path, note)
  values (m.gym_id, m.id, m.section, p_kind, case when p_kind = 'renewal' then p_plan end, v_amount,
          case when p_kind = 'renewal' then coalesce(p_method, 'cash') end, left(nullif(trim(coalesce(p_txn, '')), ''), 60),
          case when p_kind = 'renewal' then p_proof end, left(nullif(trim(coalesce(p_note, '')), ''), 500))
  returning id into v_id;
  perform notify(m.gym_id, case when p_kind = 'pt' then 'member_pt_request' else 'member_request' end,
    case when p_kind = 'pt' then 'Personal training request' else 'Renewal request' end,
    format('%s%s', m.full_name, case when p_kind = 'renewal' then format(' · %s · Rs %s%s', v_plan, to_char(v_amount, 'FM999,999,990'),
                                                                     case when p_proof is not null then ' · screenshot attached' else '' end) else '' end),
    'requests', 'mreq:' || v_id, null, m.section::text);
  return v_id;
end $$;
revoke all on function public.member_request(text, uuid, text, text, text, text) from public, anon;
grant execute on function public.member_request(text, uuid, text, text, text, text) to authenticated;

create or replace function public.member_log_measure(p_date date, p_weight numeric, p_waist numeric default null, p_chest numeric default null,
                                                     p_arms numeric default null, p_thighs numeric default null, p_fat numeric default null,
                                                     p_height numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if (m.app_access ->> 'progress') = 'false' then raise exception 'Progress logging is not switched on for you'; end if;
  if p_weight is null and p_waist is null and p_chest is null and p_arms is null and p_thighs is null and p_fat is null then
    raise exception 'Enter at least your weight';
  end if;
  if p_weight is not null and (p_weight < 20 or p_weight > 350) then raise exception 'Check the weight (kg)'; end if;
  if p_fat is not null and (p_fat < 2 or p_fat > 70) then raise exception 'Check the body fat %%'; end if;
  if coalesce(p_date, current_date) > current_date + 1 or coalesce(p_date, current_date) < current_date - 400 then raise exception 'Check the date'; end if;
  delete from measurements where member_id = m.id and measured_on = coalesce(p_date, current_date) and recorded_by = auth.uid();
  insert into measurements (gym_id, member_id, measured_on, weight_kg, height_cm, body_fat_pct, chest_cm, waist_cm, arms_cm, thighs_cm, recorded_by)
  values (m.gym_id, m.id, coalesce(p_date, current_date), p_weight, p_height, p_fat, p_chest, p_waist, p_arms, p_thighs, auth.uid());
end $$;
revoke all on function public.member_log_measure(date, numeric, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.member_log_measure(date, numeric, numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

create or replace function public.member_feedback(p_kind text, p_rating int, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if p_kind not in ('feedback', 'complaint', 'suggestion', 'compliment') then raise exception 'Choose a type'; end if;
  if (select count(*) from gym_feedback where gym_id = m.gym_id and member_code is not distinct from m.member_code and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have sent several messages today. Please try again tomorrow or speak to reception.';
  end if;
  insert into gym_feedback (gym_id, kind, rating, message, section, name, phone, member_code)
  values (m.gym_id, p_kind, case when p_rating between 1 and 5 then p_rating end, trim(p_message), m.section, left(m.full_name, 80), left(m.phone, 30), m.member_code);
end $$;
revoke all on function public.member_feedback(text, int, text) from public, anon;
grant execute on function public.member_feedback(text, int, text) to authenticated;

-- Staff can see a member's app status on the member card
create or replace function public.member_app_status(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', m.app_login, 'has_login', m.user_id is not null, 'last_seen', m.app_last_seen)
    from members m where m.id = p_member and m.gym_id = my_gym_id() and is_staff()
$$;
grant execute on function public.member_app_status(uuid) to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 040_receipt_links.sql =====
-- 040: Send the receipt on WhatsApp
-- Every payment gets a private, unguessable link (receipt.html?r=…). Reception sends it to the member's
-- WhatsApp straight after registering or renewing; the member opens it to see, save or print the receipt.
-- The link shows only that one receipt. Safe to run more than once.

alter table public.payments add column if not exists share_token uuid not null default gen_random_uuid();
create unique index if not exists payments_share_token on public.payments (share_token);

-- Staff: the link token for a receipt they can see (by receipt number)
create or replace function public.receipt_token(p_receipt bigint) returns uuid
language sql stable security definer set search_path = public as $$
  select p.share_token from payments p
   where p.receipt_no = p_receipt and p.gym_id = my_gym_id() and is_staff() and my_staff_role()::text <> 'trainer'
$$;
revoke all on function public.receipt_token(bigint) from public, anon;
grant execute on function public.receipt_token(bigint) to authenticated;

-- Anyone with the link: just that receipt (no phone number, no other member data)
create or replace function public.public_receipt(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'gym', jsonb_build_object('name', g.name, 'phone', g.phone, 'address', g.address),
    'receipt_no', p.receipt_no, 'paid_at', p.paid_at, 'time_unknown', p.time_unknown,
    'amount', p.amount, 'method', p.method, 'txn_ref', p.txn_ref, 'verified', p.verified_at is not null, 'note', p.note,
    'member', jsonb_build_object('name', m.full_name, 'code', m.member_code, 'section', m.section),
    'plan', pl.name, 'start', s.start_date, 'end', s.end_date,
    'fee', case when s.id is not null then s.price + coalesce(s.discount, 0) end, 'discount', s.discount, 'admission', s.admission_fee,
    'total', case when s.id is not null then s.price + coalesce(s.admission_fee, 0) end,
    'paid_total', case when s.id is not null then (select sum(x.amount) from payments x where x.subscription_id = s.id and x.paid_at <= p.paid_at) end,
    'balance', case when s.id is not null then greatest(0, s.price + coalesce(s.admission_fee, 0) - (select coalesce(sum(x.amount), 0) from payments x where x.subscription_id = s.id and x.paid_at <= p.paid_at)) end,
    'due_by', s.balance_due_date,
    'received_by', (select full_name from staff where id = p.received_by))
  from payments p
  join gyms g on g.id = p.gym_id
  join members m on m.id = p.member_id
  left join subscriptions s on s.id = p.subscription_id
  left join plans pl on pl.id = s.plan_id
  where p.share_token = p_token
$$;
revoke all on function public.public_receipt(uuid) from public;
grant execute on function public.public_receipt(uuid) to anon, authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 041_member_videos.sql =====
-- 041: Exercise videos for the member app
--   • The administrator, managers and trainers add exercise videos (upload, up to 50 MB, or a YouTube link).
--   • A trainer's video waits for the administrator (medical supervisor) to approve it before members see it.
--   • Each video can be for all members or personal-training members only, and for Gents, Ladies or both.
--   • Members see them in the Training tab of the member app; a video linked to an exercise also
--     plays from that exercise in their workout plan.
-- Run after 039. Safe to run more than once.

create table if not exists public.member_videos (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  title        text not null check (length(title) between 1 and 120),
  description  text check (length(description) <= 2000),
  category     text not null default 'Other' check (length(category) <= 40),
  exercise_id  uuid references public.exercises(id) on delete set null,
  section      public.gym_section,                         -- null = both sections
  audience     text not null default 'all' check (audience in ('all', 'pt')),
  video_path   text,                                       -- private 'member-videos' bucket: <gym id>/<file>
  thumb_path   text,
  video_url    text check (video_url is null or video_url ~* '^https?://'),
  duration_s   int check (duration_s is null or duration_s >= 0),
  status       text not null default 'live' check (status in ('live', 'pending', 'hidden')),
  pinned       boolean not null default false,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  approved_by  uuid,
  approved_at  timestamptz,
  check (video_path is not null or video_url is not null)
);
create index if not exists member_videos_gym on public.member_videos (gym_id, status, created_at desc);
alter table public.member_videos enable row level security;

-- Trainers' videos wait for the administrator; only the administrator / a manager can publish or hide
create or replace function public.guard_member_video() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if auth.uid() is not null and not is_boss() then new.status := 'pending'; new.approved_by := null; new.approved_at := null;
    elsif new.status = 'live' then new.approved_by := auth.uid(); new.approved_at := now(); end if;
    return new;
  end if;
  if auth.uid() is not null and not is_boss() then
    if old.status <> 'pending' or old.created_by is distinct from auth.uid() then raise exception 'Only the administrator can change a published video'; end if;
    new.status := 'pending';
  elsif new.status = 'live' and old.status is distinct from 'live' then
    new.approved_by := auth.uid(); new.approved_at := now();
  end if;
  return new;
end $$;
drop trigger if exists member_videos_guard on public.member_videos;
create trigger member_videos_guard before insert or update on public.member_videos for each row execute function public.guard_member_video();

drop policy if exists mv_read   on public.member_videos;
drop policy if exists mv_insert on public.member_videos;
drop policy if exists mv_update on public.member_videos;
drop policy if exists mv_delete on public.member_videos;
create policy mv_read   on public.member_videos for select to authenticated using (gym_id = public.my_gym_id() and public.is_coach());
create policy mv_insert on public.member_videos for insert to authenticated with check (gym_id = public.my_gym_id() and public.is_coach());
create policy mv_update on public.member_videos for update to authenticated
  using (gym_id = public.my_gym_id() and (public.is_boss() or (public.is_coach() and created_by = auth.uid() and status = 'pending')))
  with check (gym_id = public.my_gym_id());
create policy mv_delete on public.member_videos for delete to authenticated
  using (gym_id = public.my_gym_id() and (public.is_boss() or (public.is_coach() and created_by = auth.uid() and status = 'pending')));
grant select, insert, update, delete on public.member_videos to authenticated;
grant all on public.member_videos to service_role;

insert into public.notification_kinds (kind, default_roles, personal)
values ('member_video_pending', '{owner}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.notify_member_video() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    perform notify(new.gym_id, 'member_video_pending', 'Exercise video to approve',
      format('%s · by %s', new.title, coalesce((select full_name from staff where id = new.created_by), 'a trainer')),
      'mvideos', 'mvid:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists member_videos_notify on public.member_videos;
create trigger member_videos_notify after insert or update of status on public.member_videos for each row execute function public.notify_member_video();

-- ---------- What the signed-in member can watch ----------
create or replace function public.member_videos_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', v.id, 'title', v.title, 'description', v.description, 'category', v.category,
            'exercise', e.name, 'video_path', v.video_path, 'thumb_path', v.thumb_path, 'video_url', v.video_url,
            'duration', v.duration_s, 'pt', v.audience = 'pt', 'pinned', v.pinned, 'date', v.created_at)
          order by v.pinned desc, v.created_at desc), '[]'::jsonb)
    from member_videos v left join exercises e on e.id = v.exercise_id
   where v.gym_id = m.gym_id and v.status = 'live'
     and (v.section is null or m.section is null or v.section = m.section)
     and (v.audience = 'all' or m.pt_active));
end $$;
revoke all on function public.member_videos_list() from public, anon;
grant execute on function public.member_videos_list() to authenticated;

-- ---------- Private video storage (50 MB a file) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-videos', 'member-videos', false, 52428800, array['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.my_member_gym() returns text
language sql stable security definer set search_path = public as $$
  select gym_id::text from members where user_id = auth.uid() and active and app_login
$$;
grant execute on function public.my_member_gym() to authenticated;

drop policy if exists "member videos read"   on storage.objects;
drop policy if exists "member videos upload" on storage.objects;
drop policy if exists "member videos delete" on storage.objects;
create policy "member videos read" on storage.objects for select to authenticated
  using (bucket_id = 'member-videos' and (
         ((storage.foldername(name))[1] = public.my_gym_id()::text and public.is_coach())
      or (storage.foldername(name))[1] = public.my_member_gym()));
create policy "member videos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'member-videos' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_coach());
create policy "member videos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'member-videos' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_coach());

-- Done. You should see "Success. No rows returned".


-- ===== 042_video_language.sql =====
-- 042: English and Urdu exercise videos
--   • Every exercise video is marked English, Urdu, or "Both / no speech" (captions only, or both languages).
--   • Members choose English or اردو in the Training tab; an exercise can have one video in each language.
-- Run after 041. Safe to run more than once.

alter table public.member_videos add column if not exists language text not null default 'en';
do $$ begin
  alter table public.member_videos add constraint member_videos_language_chk check (language in ('en', 'ur', 'both'));
exception when duplicate_object then null; end $$;

create or replace function public.member_videos_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', v.id, 'title', v.title, 'description', v.description, 'category', v.category,
            'exercise', e.name, 'video_path', v.video_path, 'thumb_path', v.thumb_path, 'video_url', v.video_url,
            'duration', v.duration_s, 'pt', v.audience = 'pt', 'pinned', v.pinned, 'date', v.created_at,
            'language', v.language)
          order by v.pinned desc, v.created_at desc), '[]'::jsonb)
    from member_videos v left join exercises e on e.id = v.exercise_id
   where v.gym_id = m.gym_id and v.status = 'live'
     and (v.section is null or m.section is null or v.section = m.section)
     and (v.audience = 'all' or m.pt_active));
end $$;
revoke all on function public.member_videos_list() from public, anon;
grant execute on function public.member_videos_list() to authenticated;

notify pgrst, 'reload schema';


-- ===== 043_bio_roster.sql =====
-- 043: Send staff from the app to the fingerprint machine
--   • The laptop sync program asks for the staff list (name + Machine ID) and writes it into the K50,
--     so nobody has to type names on the machine. Only the fingerprint is scanned at the machine.
--   • Staff who are switched off (left) are removed from the machine, so they can no longer punch.
--   • "Give Machine IDs" numbers everyone who does not have one yet.
-- Run after 038. Safe to run more than once.

-- ---------- Staff list for the machine (called by the laptop with the sync key) ----------
create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'users', (select coalesce(jsonb_agg(jsonb_build_object('id', s.bio_id, 'name', s.full_name) order by s.bio_id), '[]'::jsonb)
                from staff s where s.gym_id = dev.gym_id and s.active and s.bio_id is not null),
    'remove', (select coalesce(jsonb_agg(s.bio_id order by s.bio_id), '[]'::jsonb)
                 from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
                   and not exists (select 1 from staff o where o.gym_id = s.gym_id and o.active and o.bio_id = s.bio_id)));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

-- ---------- Number everyone without a Machine ID (owner / manager) ----------
create or replace function public.bio_autonumber() returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); nxt int; r record; n int := 0;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  -- next number after the highest one in use: by staff, seen punching, or already on a machine
  -- (so a new number never lands on someone already enrolled there with their own fingerprint)
  select greatest(coalesce((select max(bio_id) from staff where gym_id = g), 0),
                  coalesce((select max(bio_id) from bio_punches where gym_id = g), 0),
                  coalesce((select max((u->>'id')::int) from bio_devices d, jsonb_array_elements(case when jsonb_typeof(d.last_info->'users') = 'array' then d.last_info->'users' else '[]'::jsonb end) u
                             where d.gym_id = g and (u->>'id') ~ '^[0-9]{1,9}$'), 0)) + 1 into nxt;
  for r in select id from staff where gym_id = g and active and bio_id is null
           and role <> 'owner' order by created_at, full_name loop
    update staff set bio_id = nxt where id = r.id;
    nxt := nxt + 1; n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_autonumber() from public, anon;
grant execute on function public.bio_autonumber() to authenticated;

notify pgrst, 'reload schema';


-- ===== 044_member_biometric.sql =====
-- 044: Members on the fingerprint machine → Check-in
--   • Machine IDs 1–10 are for staff. Members get 11 and up, automatically (new members as they are
--     registered; existing members with one tap in Settings > Biometric).
--   • The laptop writes members' names and IDs into the machine; members scan their finger once.
--   • A member's punch becomes a check-in (Check-in section, member card, member app visits).
--     Punching again within 3 hours (leaving) does not make a second check-in.
--   • A member whose membership has ended (or who has no plan) and punches today → alert to the desk.
--   • Members whose membership ended more than 90 days ago are taken off the machine (to keep space);
--     when they renew they go back on and scan their finger again.
-- Run after 043. Safe to run more than once.

-- ---------- Machine ID on members ----------
alter table public.members add column if not exists bio_id integer;
do $$ begin
  alter table public.members add constraint members_bio_id_range check (bio_id is null or bio_id between 11 and 999999999);
exception when duplicate_object then null; end $$;
create unique index if not exists members_bio_id_uniq on public.members (gym_id, bio_id) where bio_id is not null;

alter table public.bio_punches add column if not exists member_id uuid references public.members(id) on delete set null;

-- IDs taken off people (member deleted, ID changed, staff switched off). The laptop removes them from the
-- machine; the row is cleared once the machine no longer has that ID. Until then the ID is not given again,
-- so a new person never inherits someone else's fingerprint.
create table if not exists public.bio_retired (
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  bio_id     integer not null,
  name       text,
  retired_at timestamptz not null default now(),
  primary key (gym_id, bio_id)
);
alter table public.bio_retired enable row level security;
grant all on public.bio_retired to service_role;

-- How many days after a membership ends a member stays on the machine
create or replace function public.bio_keep_days() returns integer language sql immutable as $$ select 90 $$;

-- ---------- Next free number ----------
create or replace function public.bio_next_member_id(g uuid) returns integer
language sql stable security definer set search_path = public as $$
  select greatest(10,
    coalesce((select max(bio_id) from staff   where gym_id = g), 0),
    coalesce((select max(bio_id) from members where gym_id = g), 0),
    coalesce((select max(bio_id) from bio_punches where gym_id = g), 0),
    coalesce((select max(bio_id) from bio_retired where gym_id = g), 0),
    coalesce((select max((u->>'id')::int) from bio_devices d,
               jsonb_array_elements(case when jsonb_typeof(d.last_info->'users') = 'array' then d.last_info->'users' else '[]'::jsonb end) u
              where d.gym_id = g and (u->>'id') ~ '^[0-9]{1,9}$'), 0)) + 1
$$;
revoke all on function public.bio_next_member_id(uuid) from public, anon, authenticated;

create or replace function public.bio_free_staff_id(g uuid) returns integer
language sql stable security definer set search_path = public as $$
  select min(n) from generate_series(1, 10) n
   where not exists (select 1 from staff s where s.gym_id = g and s.bio_id = n)
     and not exists (select 1 from bio_retired r where r.gym_id = g and r.bio_id = n)
$$;
revoke all on function public.bio_free_staff_id(uuid) from public, anon, authenticated;

-- ---------- Rules on IDs ----------
create or replace function public.bio_id_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare is_staff_row boolean := tg_table_name = 'staff'; v_name text;
begin
  -- staff switched off give their number back (it comes off the machine, then can be reused)
  if is_staff_row and tg_op = 'UPDATE' and old.active and not new.active then
    new.bio_id := null;
  end if;
  -- new members get the next number automatically
  if not is_staff_row and tg_op = 'INSERT' and new.bio_id is null and coalesce(to_jsonb(new)->>'registration_status', '') <> 'rejected' then
    new.bio_id := bio_next_member_id(new.gym_id);
  end if;
  if new.bio_id is not null and (tg_op = 'INSERT' or new.bio_id is distinct from old.bio_id) then
    if is_staff_row and new.bio_id > 10 then
      raise exception 'Staff Machine IDs are 1 to 10. Numbers from 11 are for members.' using errcode = '22023';
    end if;
    if not is_staff_row and new.bio_id <= 10 then
      raise exception 'Member Machine IDs start at 11. 1 to 10 are for staff.' using errcode = '22023';
    end if;
    if is_staff_row then select full_name into v_name from members where gym_id = new.gym_id and bio_id = new.bio_id;
    else select full_name into v_name from staff where gym_id = new.gym_id and bio_id = new.bio_id; end if;
    if v_name is not null then raise exception 'Machine ID % is already %', new.bio_id, v_name using errcode = '23505'; end if;
    if exists (select 1 from bio_retired where gym_id = new.gym_id and bio_id = new.bio_id) then
      raise exception 'Machine ID % is still being removed from the machine (someone used it before). Try again after the next sync, or pick another number.', new.bio_id using errcode = '23505';
    end if;
  end if;
  -- the old number comes off the machine
  if tg_op = 'UPDATE' and old.bio_id is not null and new.bio_id is distinct from old.bio_id then
    insert into bio_retired (gym_id, bio_id, name) values (old.gym_id, old.bio_id, old.full_name) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists staff_bio_guard on public.staff;
create trigger staff_bio_guard before insert or update of bio_id, active on public.staff for each row execute function public.bio_id_guard();
drop trigger if exists members_bio_guard on public.members;
create trigger members_bio_guard before insert or update of bio_id on public.members for each row execute function public.bio_id_guard();

create or replace function public.bio_member_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.bio_id is not null then
    insert into bio_retired (gym_id, bio_id, name) values (old.gym_id, old.bio_id, old.full_name) on conflict do nothing;
  end if;
  return old;
end $$;
drop trigger if exists members_bio_gone on public.members;
create trigger members_bio_gone after delete on public.members for each row execute function public.bio_member_gone();

-- ---------- Who should be on the machine ----------
create or replace function public.bio_member_keep(m members) returns boolean
language sql stable security definer set search_path = public as $$
  select m.active and m.bio_id is not null and coalesce(m.registration_status::text, 'approved') not in ('pending', 'rejected')
     and coalesce((select max(s.end_date) from subscriptions s where s.member_id = m.id and not s.cancelled), m.join_date + 30)
         >= current_date - bio_keep_days()
$$;
revoke all on function public.bio_member_keep(members) from public, anon, authenticated;

create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'users',
      (select coalesce(jsonb_agg(u order by (u->>'id')::int), '[]'::jsonb) from (
         select jsonb_build_object('id', s.bio_id, 'name', s.full_name) u from staff s
          where s.gym_id = dev.gym_id and s.active and s.bio_id is not null
         union all
         select jsonb_build_object('id', m.bio_id, 'name', m.full_name) from members m
          where m.gym_id = dev.gym_id and bio_member_keep(m)) x),
    'remove',
      (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (
         select s.bio_id i from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
         union select m.bio_id from members m where m.gym_id = dev.gym_id and m.bio_id is not null and not bio_member_keep(m)
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

-- ---------- Member check-in from a punch ----------
create or replace function public.bio_member_checkin(p_member uuid, p_gym uuid, p_at timestamptz, p_alert boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare m members; last_end date; tz text; d date;
begin
  if exists (select 1 from attendance where member_id = p_member and checked_in_at between p_at - interval '3 hours' and p_at + interval '3 hours') then
    return false;                       -- already checked in for this visit (or leaving)
  end if;
  insert into attendance (gym_id, member_id, checked_in_at, method) values (p_gym, p_member, p_at, 'biometric');
  if p_alert then
    select * into m from members where id = p_member;
    tz := coalesce((select timezone from gyms where id = p_gym), 'Asia/Karachi');
    d := (now() at time zone tz)::date;
    select max(end_date) into last_end from subscriptions where member_id = p_member and not cancelled;
    if (p_at at time zone tz)::date = d and (last_end is null or last_end < d) then
      perform notify(p_gym, 'member_expired_in',
        case when last_end is null then 'Checked in without a plan' else 'Expired member checked in' end,
        format('%s · %s%s', m.full_name, coalesce(m.member_code, ''),
               case when last_end is null then '' else format(' · ended %s (%s days ago)', to_char(last_end, 'DD Mon'), d - last_end) end),
        'member:' || m.id, 'expin:' || m.id || ':' || d, null, m.section::text);
    end if;
  end if;
  return true;
end $$;
revoke all on function public.bio_member_checkin(uuid, uuid, timestamptz, boolean) from public, anon, authenticated;

insert into public.notification_kinds (kind, default_roles, personal)
values ('member_expired_in', '{owner,manager,front_desk}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- ---------- Upload from the laptop (replaces 038's) ----------
create or replace function public.bio_upload(p_key text, p_punches jsonb, p_info jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices; p jsonb; v_id int; v_at timestamptz; v_staff uuid; v_member uuid; n_new int := 0; n_match int := 0;
        n_member int := 0; n_checkin int := 0; unknown int[] := '{}'; newid bigint;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  if jsonb_typeof(coalesce(p_punches, '[]')) <> 'array' or jsonb_array_length(coalesce(p_punches, '[]')) > 2000 then
    raise exception 'Send at most 2000 punches at a time';
  end if;
  for p in select * from jsonb_array_elements(coalesce(p_punches, '[]')) order by (value->>'t') loop
    begin
      v_id := (p->>'id')::int;
      v_at := (p->>'t')::timestamptz;
    exception when others then continue;   -- skip a malformed record, keep the rest
    end;
    if v_id is null or v_at is null or v_at > now() + interval '1 day' or v_at < now() - interval '400 days' then continue; end if;
    v_staff := null; v_member := null;
    select id into v_staff from staff where gym_id = dev.gym_id and bio_id = v_id;
    if v_staff is null then select id into v_member from members where gym_id = dev.gym_id and bio_id = v_id; end if;
    insert into bio_punches (gym_id, device_id, bio_id, punched_at, state, staff_id, member_id)
    values (dev.gym_id, dev.id, v_id, v_at, nullif(p->>'s', '')::smallint, v_staff, v_member)
    on conflict (gym_id, bio_id, punched_at) do nothing
    returning id into newid;
    if newid is null then continue; end if;
    n_new := n_new + 1; newid := null;
    if v_staff is not null then
      n_match := n_match + 1;
      perform bio_apply(v_staff, dev.gym_id, v_at);
    elsif v_member is not null then
      n_member := n_member + 1;
      if bio_member_checkin(v_member, dev.gym_id, v_at, v_at > now() - interval '30 minutes') then n_checkin := n_checkin + 1; end if;
    elsif not v_id = any (unknown) then
      unknown := unknown || v_id;
    end if;
  end loop;
  update bio_devices set last_seen = now(), last_info = coalesce(p_info, last_info), punches_total = punches_total + n_new where id = dev.id;
  -- IDs that are now gone from the machine can be given again
  if jsonb_typeof(p_info->'users') = 'array' and p_info->>'roster_error' is null then
    delete from bio_retired r where r.gym_id = dev.gym_id
       and not exists (select 1 from jsonb_array_elements(p_info->'users') u where (u->>'id') ~ '^[0-9]{1,9}$' and (u->>'id')::int = r.bio_id);
  end if;
  return jsonb_build_object('ok', true, 'received', jsonb_array_length(coalesce(p_punches, '[]')), 'new', n_new,
                            'matched', n_match, 'members', n_member, 'checkins', n_checkin,
                            'unknown_ids', to_jsonb(unknown), 'machine', dev.name);
end $$;
revoke all on function public.bio_upload(text, jsonb, jsonb) from public;
grant execute on function public.bio_upload(text, jsonb, jsonb) to anon, authenticated;

-- ---------- Staff: numbering only 1–10 (replaces 043's) ----------
create or replace function public.bio_autonumber() returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); nxt int; r record; n int := 0;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  for r in select id from staff where gym_id = g and active and bio_id is null and role <> 'owner' order by created_at, full_name loop
    nxt := bio_free_staff_id(g);
    if nxt is null then
      if n = 0 then raise exception 'All 10 staff Machine IDs (1 to 10) are in use. Switch off staff who left, then try again after the next sync.' using errcode = '22023'; end if;
      exit;
    end if;
    update staff set bio_id = nxt where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_autonumber() from public, anon;
grant execute on function public.bio_autonumber() to authenticated;

-- ---------- Members: number everyone who doesn't have an ID ----------
create or replace function public.bio_member_autonumber() returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); nxt int; r record; n int := 0;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  nxt := bio_next_member_id(g);
  for r in select id from members where gym_id = g and active and bio_id is null
              and coalesce(registration_status::text, 'approved') <> 'rejected'
            order by member_code nulls last, created_at loop
    update members set bio_id = nxt where id = r.id;
    nxt := nxt + 1; n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_member_autonumber() from public, anon;
grant execute on function public.bio_member_autonumber() to authenticated;

-- ---------- Link / change a member's Machine ID (fills in check-ins from stored punches) ----------
create or replace function public.bio_link_member(p_member uuid, p_bio integer) returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); m members; r record; n int := 0;
begin
  select * into m from members where id = p_member and gym_id = g;
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_bio is null then
    if not is_boss() then raise exception 'Only the administrator or a manager can remove a Machine ID' using errcode = '42501'; end if;
    update members set bio_id = null where id = m.id;
    return 0;
  end if;
  update members set bio_id = p_bio where id = m.id;
  update bio_punches set member_id = null where gym_id = g and member_id = m.id and bio_id is distinct from p_bio;
  for r in select id, punched_at from bio_punches where gym_id = g and bio_id = p_bio and staff_id is null and member_id is null
            and punched_at > now() - interval '62 days' order by punched_at loop
    update bio_punches set member_id = m.id where id = r.id;
    if bio_member_checkin(m.id, g, r.punched_at, false) then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.bio_link_member(uuid, integer) from public, anon;
grant execute on function public.bio_link_member(uuid, integer) to authenticated;

-- staff links (038's bio_link) must stay in 1–10: the trigger above enforces it.

-- ---------- Fingerprint status for the desk (numbers only, no names) ----------
create or replace function public.bio_fp_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_staff() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  if not found then return jsonb_build_object('connected', exists (select 1 from bio_devices where gym_id = g)); end if;
  return jsonb_build_object('connected', true, 'synced_at', d.last_seen,
    'fp', (select coalesce(jsonb_object_agg(u->>'id', coalesce((u->>'fp')::int, -1)), '{}'::jsonb)
             from jsonb_array_elements(d.last_info->'users') u where (u->>'id') ~ '^[0-9]{1,9}$'));
end $$;
revoke all on function public.bio_fp_status() from public, anon;
grant execute on function public.bio_fp_status() to authenticated;

notify pgrst, 'reload schema';


-- ===== 045_bio_expiry.sql =====
-- 045: Fingerprint follows the membership plan
--   • When a member's plan ends, their fingerprint is switched OFF on the machine (the scan is kept).
--     When they renew, it switches back ON by itself — no new scan needed.
--   • Optional grace days after the end date (Settings > Biometric), 0 by default.
--   • Members with no plan yet are on the machine but switched off until their first plan.
--   • After 90 days without renewing they are taken off the machine (as before, to keep space).
-- Run after 044. Safe to run more than once.

alter table public.gyms add column if not exists bio_grace_days integer not null default 0;
do $$ begin
  alter table public.gyms add constraint gyms_bio_grace_chk check (bio_grace_days between 0 and 30);
exception when duplicate_object then null; end $$;

-- Is the member's fingerprint allowed today?
create or replace function public.bio_member_valid(m members) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select max(s.end_date) from subscriptions s where s.member_id = m.id and not s.cancelled and s.start_date <= d.today), date '1900-01-01')
         >= d.today - (select bio_grace_days from gyms where id = m.gym_id)
  from (select (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date as today) d
$$;
revoke all on function public.bio_member_valid(members) from public, anon, authenticated;

create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'users',
      (select coalesce(jsonb_agg(u order by (u->>'id')::int), '[]'::jsonb) from (
         select jsonb_build_object('id', s.bio_id, 'name', s.full_name, 'on', true) u from staff s
          where s.gym_id = dev.gym_id and s.active and s.bio_id is not null
         union all
         select jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'on', bio_member_valid(m)) from members m
          where m.gym_id = dev.gym_id and bio_member_keep(m)) x),
    'remove',
      (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (
         select s.bio_id i from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
         union select m.bio_id from members m where m.gym_id = dev.gym_id and m.bio_id is not null and not bio_member_keep(m)
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

-- Grace days (owner / manager)
create or replace function public.bio_set_grace(p_days integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if p_days is null or p_days < 0 or p_days > 30 then raise exception 'Use 0 to 30 days'; end if;
  update gyms set bio_grace_days = p_days where id = my_gym_id();
end $$;
revoke all on function public.bio_set_grace(integer) from public, anon;
grant execute on function public.bio_set_grace(integer) to authenticated;

-- Fingerprint status for the desk now also says whose fingerprint is switched off
create or replace function public.bio_fp_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_staff() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  if not found then return jsonb_build_object('connected', exists (select 1 from bio_devices where gym_id = g),
                                              'grace', (select bio_grace_days from gyms where id = g)); end if;
  return jsonb_build_object('connected', true, 'synced_at', d.last_seen, 'grace', (select bio_grace_days from gyms where id = g),
    'fp', (select coalesce(jsonb_object_agg(u->>'id', coalesce((u->>'fp')::int, -1)), '{}'::jsonb)
             from jsonb_array_elements(d.last_info->'users') u where (u->>'id') ~ '^[0-9]{1,9}$'),
    'off', (select coalesce(jsonb_agg((u->>'id')::int), '[]'::jsonb)
              from jsonb_array_elements(d.last_info->'users') u where (u->>'id') ~ '^[0-9]{1,9}$' and (u->>'off')::boolean));
end $$;
revoke all on function public.bio_fp_status() from public, anon;
grant execute on function public.bio_fp_status() to authenticated;

notify pgrst, 'reload schema';


-- ===== 046_overnight_shifts.sql =====
-- 046: Overnight shifts (e.g. 11 pm to 8 am)
--   • A shift whose end time is earlier than its start time ends the NEXT morning.
--   • The duty belongs to the day it starts: punching out at 8 am closes last night's duty
--     (fingerprint machine and attendance QR), instead of starting a new day.
--   • Late alerts, "not checked in yet" alerts and "On duty" work across midnight.
-- Run after 038 (and 012). Safe to run more than once.

-- Shift for one person on one date (roster change for that date wins over the weekly roster)
create or replace function public.staff_shift_on(p_staff uuid, p_day date, out start_time time, out end_time time)
language sql stable security definer set search_path = public as $$
  select case when c.staff_id is not null then (case when c.off then null else c.start_time end) else s.start_time end,
         case when c.staff_id is not null then (case when c.off then null else c.end_time end) else s.end_time end
  from (select 1) one
  left join staff_shifts s on s.staff_id = p_staff and s.weekday = extract(dow from p_day)::int
  left join staff_roster_changes c on c.staff_id = p_staff and c.on_date = p_day
$$;
revoke all on function public.staff_shift_on(uuid, date) from public, anon, authenticated;

-- Which day's duty a punch belongs to
create or replace function public.staff_work_date(p_staff uuid, p_at timestamptz) returns date
language plpgsql stable security definer set search_path = public as $$
declare tz text; d date; t time; y record; a staff_attendance;
begin
  tz := coalesce((select g.timezone from gyms g join staff s on s.gym_id = g.id where s.id = p_staff), 'Asia/Karachi');
  d := (p_at at time zone tz)::date; t := (p_at at time zone tz)::time;
  select * into y from staff_shift_on(p_staff, d - 1);
  if y.start_time is not null and y.end_time <= y.start_time            -- yesterday's shift runs overnight
     and t <= y.end_time + interval '4 hours' and t < y.start_time then  -- ...and this punch is in its morning part
    select * into a from staff_attendance where staff_id = p_staff and work_date = d - 1;
    -- they came in last night (or after midnight, still for last night's duty): this punch is theirs
    if found and a.check_in is not null and (a.check_out is null or p_at > a.check_out)
       and p_at - a.check_in < interval '20 hours' then
      return d - 1;
    end if;
    -- no punch yet and it's before the shift ends: a late arrival for last night's duty
    if not found and t < y.end_time then
      return d - 1;
    end if;
  end if;
  return d;
end $$;
revoke all on function public.staff_work_date(uuid, timestamptz) from public, anon, authenticated;

-- Fingerprint punches (replaces 038's)
create or replace function public.bio_apply(p_staff uuid, p_gym uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare d date; a staff_attendance;
begin
  d := staff_work_date(p_staff, p_at);
  select * into a from staff_attendance where staff_id = p_staff and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, gym_id, work_date, check_in, source) values (p_staff, p_gym, d, p_at, 'device');
  elsif a.check_in is null or p_at < a.check_in then
    update staff_attendance
       set check_in = p_at, source = 'device',
           check_out = case when a.check_in is not null and a.check_in - p_at >= interval '2 minutes'
                            then greatest(coalesce(a.check_out, a.check_in), a.check_in) else a.check_out end
     where id = a.id;
  elsif p_at - a.check_in >= interval '2 minutes' and (a.check_out is null or p_at > a.check_out) then
    update staff_attendance set check_out = p_at where id = a.id;
  end if;
end $$;
revoke all on function public.bio_apply(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Attendance QR (replaces 006's)
create or replace function public.staff_punch(p_code text)
returns table (action text, at timestamptz, checked_in timestamptz)
language plpgsql security definer set search_path = public as $$
declare me staff; d date; a staff_attendance;
begin
  select * into me from staff where id = auth.uid() and active;
  if not found then raise exception 'Sign in with your staff login first'; end if;
  if p_code is distinct from (select q.code from staff_qr q where q.gym_id = me.gym_id) then
    raise exception 'This isn''t the gym''s current attendance QR code. It may be an old print; ask the administrator or manager for the new one.';
  end if;
  d := staff_work_date(me.id, now());
  select * into a from staff_attendance where staff_id = me.id and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, work_date, check_in, source) values (me.id, d, now(), 'qr') returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_in is null then
    update staff_attendance set check_in = now(), source = 'qr' where id = a.id returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_out is null then
    if now() - a.check_in < interval '2 minutes' then
      return query select 'already_in'::text, a.check_in, a.check_in; return;
    end if;
    update staff_attendance set check_out = now() where id = a.id returning * into a;
    return query select 'out'::text, a.check_out, a.check_in; return;
  end if;
  return query select 'done'::text, a.check_out, a.check_in;
end $$;
revoke all on function public.staff_punch(text) from public, anon;
grant execute on function public.staff_punch(text) to authenticated;

-- Late alert: compare with the real start moment (works after midnight too)
create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; sh record; grace int; start_at timestamptz;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  if new.check_in < now() - interval '3 hours' then return new; end if;     -- old punches arriving late: no alert
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  select * into sh from staff_shift_on(new.staff_id, new.work_date);
  if sh.start_time is null then return new; end if;
  grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
  start_at := (new.work_date + sh.start_time) at time zone tz;
  if new.check_in > start_at + make_interval(mins => grace) then
    perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
      format('%s · in at %s (shift %s)', (select full_name from staff where id = new.staff_id),
             to_char(new.check_in at time zone tz, 'HH12:MI am'), to_char(sh.start_time, 'HH12:MI am')),
      'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
  end if;
  return new;
end $$;

-- Time-based alerts (replaces 012's): "not checked in yet" works for shifts that cross midnight
create or replace function public.notify_due() returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); tz text; d date; nowt time; r record; start_at timestamptz;
begin
  if g is null or not is_staff() then return; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  d := (now() at time zone tz)::date; nowt := (now() at time zone tz)::time;

  -- staff not in 30 minutes after their shift started (today's shift, or last night's overnight one)
  for r in
    select p.id, p.full_name, x.day, sh.start_time as st
    from staff p
    cross join (values (d), (d - 1)) x(day)
    cross join lateral staff_shift_on(p.id, x.day) sh
    where p.gym_id = g and p.active and sh.start_time is not null
      and not exists (select 1 from staff_leave l where l.staff_id = p.id and l.status = 'approved' and x.day between l.from_date and l.to_date)
      and not exists (select 1 from staff_attendance a where a.staff_id = p.id and a.work_date = x.day and a.check_in is not null)
  loop
    start_at := (r.day + r.st) at time zone tz;
    if now() > start_at + interval '30 minutes' and now() < start_at + interval '6 hours' then
      perform notify(g, 'staff_not_in', 'Not checked in yet', format('%s · shift started %s', r.full_name, to_char(r.st, 'HH12:MI am')),
        'staff', 'notin:' || r.id || ':' || r.day, null, null, true);
    end if;
  end loop;

  -- once a day from 9 am: memberships ending in the next 3 days, per section
  if nowt >= time '09:00' then
    for r in
      select to_jsonb(m)->>'section' as sec, count(*) as n
      from members m
      join lateral (select max(x.end_date) as end_date from subscriptions x where x.member_id = m.id and not x.cancelled) s on true
      where m.gym_id = g and m.active and s.end_date between d and d + 3
      group by 1
    loop
      perform notify(g, 'renewals_due', 'Renewals due',
        format('%s %s member%s end%s in the next 3 days', r.n, coalesce(initcap(r.sec), ''), case when r.n = 1 then '' else 's' end, case when r.n = 1 then 's' else '' end),
        'members:due', 'due:' || coalesce(r.sec, '') || ':' || d, null, r.sec, true);
    end loop;
  end if;
end $$;
revoke all on function public.notify_due() from public, anon;
grant execute on function public.notify_due() to authenticated;

-- Who is on duty now: today's shifts, plus last night's overnight shift until it ends
create or replace function public.staff_on_duty()
returns table (staff_id uuid, full_name text, role text, start_time time, end_time time, on_leave boolean, checked_in boolean)
language sql stable security definer set search_path = public as $$
  with d as (select gym_today() as day, (now() at time zone coalesce((select timezone from gyms where id = my_gym_id()), 'Asia/Karachi'))::time as t),
  rows as (
    select distinct on (p.id) p.id, p.full_name, p.role::text as role, sh.start_time, sh.end_time,
           exists (select 1 from staff_leave l where l.staff_id = p.id and l.status = 'approved' and x.day between l.from_date and l.to_date) as on_leave,
           exists (select 1 from staff_attendance a where a.staff_id = p.id and a.work_date = x.day and a.check_in is not null) as checked_in
    from staff p cross join d
    cross join lateral (values (d.day), (d.day - 1)) x(day)
    cross join lateral staff_shift_on(p.id, x.day) sh
    where p.active and p.gym_id = my_gym_id() and is_staff() and sh.start_time is not null
      and (x.day = d.day or (sh.end_time <= sh.start_time and d.t < sh.end_time))
    order by p.id, x.day                       -- last night's shift that is still running comes first
  )
  select * from rows order by start_time, full_name
$$;
revoke all on function public.staff_on_duty() from public, anon;
grant execute on function public.staff_on_duty() to authenticated;

notify pgrst, 'reload schema';


-- ===== 047_training_access.sql =====
-- 047: Training access for receptionists
--   • A switch on a receptionist's staff page (Staff > People > their name).
--   • While it is ON, their app works outside their section's hours (their own section only),
--     so you can train them. It stays on until you switch it OFF.
--   • Only the administrator or a manager can switch it. The receptionist is told when it changes.
-- Run after 033. Safe to run more than once.

alter table public.staff add column if not exists training_access boolean not null default false;
alter table public.staff add column if not exists training_access_at timestamptz;
alter table public.staff add column if not exists training_access_by uuid;

-- Receptionist access to their section: during its hours, or any time while training access is on
create or replace function public.desk_ok(p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff s
     where s.id = auth.uid() and s.active and s.role = 'front_desk'
       and (s.section is null or s.section = p_sec)
       and (s.training_access or section_open(s.gym_id, p_sec)))
$$;

create or replace function public.desk_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', s.role, 'section', s.section, 'active', s.active,
    'open', case when s.role = 'front_desk' and s.section is not null then s.training_access or section_open(s.gym_id, s.section) else true end,
    'hours_open', case when s.section is not null then section_open(s.gym_id, s.section) else true end,
    'training', s.role = 'front_desk' and s.training_access,
    'opens',  case when s.section is not null then section_slots(s.gym_id, s.section) -> 0 ->> 0 end,
    'closes', case when s.section is not null then section_slots(s.gym_id, s.section) -> -1 ->> 1 end,
    'slots',  case when s.section is not null then section_slots(s.gym_id, s.section) end,
    'season', gym_season(s.gym_id))
  from staff s join gyms g on g.id = s.gym_id
  where s.id = auth.uid()
$$;

insert into public.notification_kinds (kind, default_roles, personal)
values ('training_access', '{}', true)
on conflict (kind) do update set personal = true;

create or replace function public.staff_set_training(p_staff uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where id = p_staff;
  if not found or not manages_staff(p_staff) then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  if s.role::text <> 'front_desk' then raise exception 'Training access is for receptionists'; end if;
  update staff set training_access = coalesce(p_on, false),
                   training_access_at = case when p_on then now() else null end,
                   training_access_by = case when p_on then auth.uid() else null end
   where id = p_staff;
  perform notify(s.gym_id, 'training_access',
    case when p_on then 'Training access is on' else 'Training access is off' end,
    case when p_on then 'You can use the app outside your section''s hours until it is switched off.'
         else 'The app follows your section''s hours again.' end,
    'dashboard', 'training:' || p_staff || ':' || extract(epoch from now())::bigint, p_staff, null, false);
  return coalesce(p_on, false);
end $$;
revoke all on function public.staff_set_training(uuid, boolean) from public, anon;
grant execute on function public.staff_set_training(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';


-- ===== 048_member_plus.sql =====
-- 048: Giants Plus — paid extras in the member app (free for now)
--   • One package with the extras you choose: exercise videos, workout plan in the app,
--     and consultation with the clinic (nutrition / training advice).
--   • "Free for everyone" switch (on to start, for marketing) with an optional end date.
--     When it's off, members need an active Giants Plus to use the extras.
--   • Reception sells it from the member card (price per month × months); the money is
--     "Other income" of type Giants Plus, so it shows in closing the day and the reports.
--   • Members on personal training always see their own workout plan.
--   • New member request: "Clinic consultation" (and "Get Giants Plus" with payment proof).
-- Run after 042. Safe to run more than once.

-- ---------- Settings ----------
alter table public.gyms add column if not exists plus jsonb not null default
  '{"name": "Giants Plus", "free": true, "free_until": null, "price": 0, "videos": true, "workout": true, "consult": true}'::jsonb;

-- ---------- Who has it ----------
create table if not exists public.member_plus (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  start_date  date not null,
  end_date    date not null,
  months      integer not null check (months between 1 and 24),
  amount      numeric(10,2) not null default 0,
  sale_id     uuid references public.sales(id) on delete set null,
  created_by  uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists member_plus_member_idx on public.member_plus (member_id, end_date desc);
alter table public.member_plus enable row level security;
drop policy if exists member_plus_read on public.member_plus;
create policy member_plus_read on public.member_plus for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or exists (select 1 from members m where m.id = member_id and desk_ok(m.section))));
drop policy if exists member_plus_delete on public.member_plus;
create policy member_plus_delete on public.member_plus for delete to authenticated using (gym_id = my_gym_id() and is_owner());
grant select, delete on public.member_plus to authenticated;
grant all on public.member_plus to service_role;

-- Giants Plus is a kind of "other income"
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.sales'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%personal_training%';
  if c is not null and not exists (select 1 from pg_constraint where conname = c and pg_get_constraintdef(oid) like '%member_plus%') then
    execute format('alter table public.sales drop constraint %I', c);
    alter table public.sales add constraint sales_kind_check check (kind in ('personal_training', 'supplement', 'day_pass', 'locker', 'merchandise', 'other', 'member_plus'));
  end if;
end $$;

-- ---------- Status for one member ----------
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)),
       next as (select max(end_date) as until from member_plus where member_id = p_member)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today),
    'free_until', nullif(cfg.c->>'free_until', ''),
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'on', (coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today))
          or coalesce(paid.until >= cfg.today, false))
  from cfg, paid, next
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;   -- staff use it on the member card

-- may this member use one extra right now? (benefit not in the package = always allowed)
create or replace function public.plus_allows(p_member uuid, p_benefit text) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((s->>p_benefit)::boolean, false) or (s->>'on')::boolean
  from (select plus_state(p_member) s) x
$$;
revoke all on function public.plus_allows(uuid, text) from public, anon, authenticated;

-- ---------- Settings (owner / manager) ----------
create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

-- ---------- Reception sells it ----------
create or replace function public.plus_sell(p_member uuid, p_months integer, p_amount numeric, p_method text default 'cash', p_txn text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m members; s jsonb; d date; st date; en date; sid uuid; rno bigint;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'Choose 1 to 24 months'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Enter the amount'; end if;
  if p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how they paid'; end if;
  s := plus_state(m.id);
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  st := greatest(d, coalesce((s->>'last_until')::date + 1, d));     -- runs on from the current one
  en := (st + make_interval(months => p_months))::date - 1;
  if p_amount > 0 then
    insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by)
    values (m.gym_id, 'member_plus', format('%s · %s month%s · %s', coalesce(s->>'name', 'Giants Plus'), p_months, case when p_months = 1 then '' else 's' end, m.full_name),
            p_amount, p_method::payment_method, m.id, m.section, nullif(trim(coalesce(p_txn, '')), ''), auth.uid())
    returning id, receipt_no into sid, rno;
  end if;
  insert into member_plus (gym_id, member_id, start_date, end_date, months, amount, sale_id)
  values (m.gym_id, m.id, st, en, p_months, p_amount, sid);
  return jsonb_build_object('start', st, 'end', en, 'receipt_no', rno, 'amount', p_amount, 'name', s->>'name');
end $$;
revoke all on function public.plus_sell(uuid, integer, numeric, text, text) from public, anon;
grant execute on function public.plus_sell(uuid, integer, numeric, text, text) to authenticated;

-- ---------- Member app: status + locked extras ----------
-- member_home() from 039 is kept as member_home_base(); the new member_home() adds Giants Plus
-- and leaves out the workout plan when it's a paid extra the member doesn't have (PT members keep theirs).
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'member_home_base' and pronamespace = 'public'::regnamespace) then
    alter function public.member_home() rename to member_home_base;
  end if;
end $$;
revoke all on function public.member_home_base() from public, anon, authenticated;

create or replace function public.member_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare h jsonb; m members; s jsonb;
begin
  h := member_home_base();
  select * into m from members where user_id = auth.uid() and active and app_login;
  s := plus_state(m.id);
  if (s->>'workout')::boolean and not (s->>'on')::boolean and not coalesce(m.pt_active, false) then
    h := h - 'workout' || jsonb_build_object('workout_locked', true);
  end if;
  return h || jsonb_build_object('plus', s);
end $$;
revoke all on function public.member_home() from public, anon;
grant execute on function public.member_home() to authenticated;

-- exercise videos: only with Giants Plus when videos are a paid extra (replaces 042's)
create or replace function public.member_videos_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'videos') then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', v.id, 'title', v.title, 'description', v.description, 'category', v.category,
            'exercise', e.name, 'video_path', v.video_path, 'thumb_path', v.thumb_path, 'video_url', v.video_url,
            'duration', v.duration_s, 'pt', v.audience = 'pt', 'pinned', v.pinned, 'date', v.created_at,
            'language', v.language)
          order by v.pinned desc, v.created_at desc), '[]'::jsonb)
    from member_videos v left join exercises e on e.id = v.exercise_id
   where v.gym_id = m.gym_id and v.status = 'live'
     and (v.section is null or m.section is null or v.section = m.section)
     and (v.audience = 'all' or m.pt_active));
end $$;
revoke all on function public.member_videos_list() from public, anon;
grant execute on function public.member_videos_list() to authenticated;

-- ---------- Requests: clinic consultation, Giants Plus ----------
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.member_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%renewal%' and pg_get_constraintdef(oid) like '%pt%';
  if c is not null and not exists (select 1 from pg_constraint where conname = c and pg_get_constraintdef(oid) like '%consult%') then
    execute format('alter table public.member_requests drop constraint %I', c);
    alter table public.member_requests add constraint member_requests_kind_check check (kind in ('renewal', 'pt', 'consult', 'plus'));
  end if;
end $$;
alter table public.member_requests add column if not exists months integer;

insert into public.notification_kinds (kind, default_roles, personal) values
  ('member_consult', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.member_request(p_kind text, p_plan uuid default null, p_method text default null,
                                                 p_txn text default null, p_proof text default null, p_note text default null,
                                                 p_months integer default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare m members; v_amount numeric; v_id uuid; v_plan text; s jsonb; pay boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if p_kind not in ('renewal', 'pt', 'consult', 'plus') then raise exception 'Unknown request'; end if;
  if exists (select 1 from member_requests where member_id = m.id and kind = p_kind and status = 'new') then
    raise exception 'You already have a % request waiting. We will get back to you soon.',
      case p_kind when 'pt' then 'personal training' when 'consult' then 'consultation' when 'plus' then 'Giants Plus' else 'renewal' end;
  end if;
  s := plus_state(m.id);
  if p_kind = 'consult' and not plus_allows(m.id, 'consult') then
    raise exception 'Clinic consultation is part of %. Ask at reception to add it.', s->>'name';
  end if;
  if p_kind = 'consult' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Tell us briefly what you''d like advice on'; end if;
  if p_kind = 'renewal' then
    select price, name into v_amount, v_plan from plans where id = p_plan and gym_id = m.gym_id and active;
    if v_plan is null then raise exception 'Choose a plan'; end if;
  end if;
  if p_kind = 'plus' then
    if p_months is null or p_months not in (1, 3, 6, 12) then raise exception 'Choose how many months'; end if;
    v_amount := (s->>'price')::numeric * p_months;
    v_plan := format('%s · %s month%s', s->>'name', p_months, case when p_months = 1 then '' else 's' end);
  end if;
  pay := p_kind in ('renewal', 'plus');
  if pay and p_method is not null and p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how you are paying'; end if;
  if pay and p_proof is not null and p_proof not like m.gym_id::text || '/' || m.id::text || '/%' then raise exception 'Upload the screenshot again'; end if;
  insert into member_requests (gym_id, member_id, section, kind, plan_id, amount, method, txn_ref, proof_path, note, months)
  values (m.gym_id, m.id, m.section, p_kind, case when p_kind = 'renewal' then p_plan end, v_amount,
          case when pay then coalesce(p_method, 'cash') end, case when pay then left(nullif(trim(coalesce(p_txn, '')), ''), 60) end,
          case when pay then p_proof end, left(nullif(trim(coalesce(p_note, '')), ''), 500), case when p_kind = 'plus' then p_months end)
  returning id into v_id;
  perform notify(m.gym_id,
    case p_kind when 'pt' then 'member_pt_request' when 'consult' then 'member_consult' else 'member_request' end,
    case p_kind when 'pt' then 'Personal training request' when 'consult' then 'Clinic consultation request'
                when 'plus' then (s->>'name') || ' request' else 'Renewal request' end,
    format('%s%s', m.full_name,
      case when pay then format(' · %s · Rs %s%s', v_plan, to_char(v_amount, 'FM999,999,990'), case when p_proof is not null then ' · screenshot attached' else '' end)
           when p_kind = 'consult' then ' · ' || left(trim(p_note), 80) else '' end),
    'requests', 'mreq:' || v_id, null, case when p_kind = 'consult' then null else m.section::text end);
  return v_id;
end $$;
drop function if exists public.member_request(text, uuid, text, text, text, text);
revoke all on function public.member_request(text, uuid, text, text, text, text, integer) from public, anon;
grant execute on function public.member_request(text, uuid, text, text, text, text, integer) to authenticated;

create or replace function public.sees_member_request(r public.member_requests) returns boolean
language sql stable security definer set search_path = public as $$
  select r.gym_id = my_gym_id() and (
       is_boss()
    or (r.kind in ('renewal', 'plus') and has_role('{front_desk}') and (my_section() is null or r.section is null or r.section = my_section()))
    or (r.kind = 'pt' and has_role('{trainer}') and (my_section() is null or r.section is null or r.section = my_section())))
$$;

notify pgrst, 'reload schema';


-- ===== 049_clinic_link.sql =====
-- 049: Link to the clinic app (Dr Rasheed Wellness Clinic)
--   • Settings > Giants Plus > Clinic app link: make a link key (shown once) and paste it into the
--     clinic app (Settings > Giants Gym link). Only the administrator can make or remove it.
--   • With the key, the clinic app reads members' "Clinic consultation" requests (name, phone, age,
--     membership, latest weight, health notes) and answers them: the reply reaches the member's app.
--   • Nothing else in the gym app can be read with the key.
-- Run after 048. Safe to run more than once.

create table if not exists public.clinic_links (
  gym_id     uuid primary key references public.gyms(id) on delete cascade,
  key_hash   text not null unique,
  key_hint   text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  last_seen  timestamptz
);
alter table public.clinic_links enable row level security;   -- no policies: only through the functions below
grant all on public.clinic_links to service_role;

create or replace function public.clinic_link_new() returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can link the clinic app' using errcode = '42501'; end if;
  k := 'gc_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into clinic_links (gym_id, key_hash, key_hint) values (my_gym_id(), encode(sha256(convert_to(k, 'UTF8')), 'hex'), right(k, 4))
  on conflict (gym_id) do update set key_hash = excluded.key_hash, key_hint = excluded.key_hint, created_at = now(), created_by = auth.uid(), last_seen = null;
  return k;   -- shown once; only its fingerprint is kept
end $$;
revoke all on function public.clinic_link_new() from public, anon;
grant execute on function public.clinic_link_new() to authenticated;

create or replace function public.clinic_link_off() returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can do this' using errcode = '42501'; end if;
  delete from clinic_links where gym_id = my_gym_id();
end $$;
revoke all on function public.clinic_link_off() from public, anon;
grant execute on function public.clinic_link_off() to authenticated;

create or replace function public.clinic_link_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_boss() then null else
    (select jsonb_build_object('linked', true, 'hint', key_hint, 'created_at', created_at, 'last_seen', last_seen)
       from clinic_links where gym_id = my_gym_id()) end
$$;
revoke all on function public.clinic_link_status() from public, anon;
grant execute on function public.clinic_link_status() to authenticated;

-- which gym a key belongs to (and note that the clinic app was here)
create or replace function public.clinic_key_gym(p_key text) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  update clinic_links set last_seen = now()
   where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex')
  returning gym_id into g;
  if g is null then raise exception 'This gym link key is not recognised. Make a new one in the gym app (Settings > Giants Plus).' using errcode = '28000'; end if;
  return g;
end $$;
revoke all on function public.clinic_key_gym(text) from public, anon, authenticated;

-- ---------- For the clinic app ----------
create or replace function public.clinic_consults(p_key text, p_status text default 'new') returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := clinic_key_gym(p_key); tz text;
begin
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  return jsonb_build_object(
    'gym', (select name from gyms where id = g),
    'new', (select count(*) from member_requests where gym_id = g and kind = 'consult' and status = 'new'),
    'items', (select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) from (
      select jsonb_build_object(
        'id', r.id, 'created_at', r.created_at, 'status', r.status, 'note', r.note, 'reply', r.reply, 'handled_at', r.handled_at,
        'member', jsonb_build_object(
          'name', m.full_name, 'code', m.member_code, 'phone', m.phone, 'section', m.section, 'gender', m.gender,
          'age', case when m.date_of_birth is not null then extract(year from age(m.date_of_birth))::int end,
          'joined', m.join_date, 'pt', coalesce(m.pt_active, false),
          'plan', st.plan_name, 'plan_status', st.status, 'days_left', st.days_left,
          'weight', w.weight_kg, 'height', w.height_cm, 'weighed_on', w.measured_on,
          'health', case when h.member_id is not null then jsonb_strip_nulls(jsonb_build_object(
              'bp', nullif(h.blood_pressure, ''), 'conditions', nullif(h.conditions, ''), 'injuries', nullif(h.injuries, ''),
              'medications', nullif(h.medications, ''))) end,
          'visits_30d', (select count(*) from attendance a where a.member_id = m.id and a.checked_in_at > now() - interval '30 days'))
      ) x
      from member_requests r
      join members m on m.id = r.member_id
      left join member_status st on st.member_id = m.id
      left join health_screening h on h.member_id = m.id
      left join lateral (select weight_kg, height_cm, measured_on from measurements where member_id = m.id order by measured_on desc, created_at desc limit 1) w on true
      where r.gym_id = g and r.kind = 'consult'
        and (coalesce(p_status, 'all') = 'all' or r.status = p_status)
      order by r.created_at desc
      limit 200) q));
end $$;
revoke all on function public.clinic_consults(text, text) from public;
grant execute on function public.clinic_consults(text, text) to anon, authenticated;

create or replace function public.clinic_consult_update(p_key text, p_id uuid, p_status text, p_reply text default null) returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := clinic_key_gym(p_key); r member_requests;
begin
  select * into r from member_requests where id = p_id and gym_id = g and kind = 'consult';
  if not found then raise exception 'Request not found'; end if;
  if p_status not in ('new', 'done', 'declined') then raise exception 'Unknown status'; end if;
  update member_requests
     set status = p_status, reply = coalesce(left(nullif(trim(coalesce(p_reply, '')), ''), 500), case when p_status = 'new' then null else reply end),
         handled_by = null, handled_at = case when p_status = 'new' then null else now() end
   where id = r.id;
end $$;
revoke all on function public.clinic_consult_update(text, uuid, text, text) from public;
grant execute on function public.clinic_consult_update(text, uuid, text, text) to anon, authenticated;

notify pgrst, 'reload schema';


-- ===== 050_member_import.sql =====
-- 050: Add members from an Excel sheet
--   • Members > Import from Excel (administrator and manager).
--   • Each row: name (required), phone, gender, section, date of birth, joining date, member number,
--     plan, start / end (expiry) date, fee still owed, notes, emergency contact.
--   • The app first checks every row without saving anything (preview), then imports.
--   • Their current plan is recorded as "imported": it is NOT counted as income today; only a fee
--     still owed shows as due. Rows whose name AND phone already belong to a member are skipped;
--     a shared phone with a different name (brothers, friends) is imported with a note.
--   • Paper receipt number (R.No) is kept as the member's gym receipt no.
--   • Old card numbers can be kept; new members continue numbering after the highest one.
-- Run after 044. Safe to run more than once.

alter table public.subscriptions add column if not exists imported boolean not null default false;

drop function if exists public.import_members(jsonb, boolean);
create or replace function public.import_members(p_rows jsonb, p_dry boolean default true, p_section text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g gyms; r jsonb; i int := 0; res jsonb := '[]'::jsonb; ok int := 0; skipped int := 0; bad int := 0;
  v_name text; v_phone text; v_gender text; v_sec text; v_code text; v_dob date; v_join date; v_start date; v_end date;
  v_due numeric; v_plan plans; v_plan_txt text; v_id uuid; warn text[]; v_dup text; v_today date; n int;
begin
  select * into g from gyms where id = my_gym_id();
  if g.id is null or not is_boss() then raise exception 'Only the administrator or a manager can import members' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Send at most 500 rows at a time'; end if;
  v_today := (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date;

  begin   -- everything below is undone at the end of a check (p_dry)
    -- make sure new numbers start after the highest one already in use
    update gyms set next_member_no = greatest(next_member_no,
      coalesce((select max(substring(member_code from '(\d+)$')::int) + 1 from members where gym_id = g.id and member_code like g.member_prefix || '-%'), 1))
     where id = g.id;
    for r in select * from jsonb_array_elements(p_rows) loop
      i := i + 1; warn := '{}'; v_plan := null; v_id := null;
      begin
        v_name := regexp_replace(trim(coalesce(r->>'name', '')), '\s+', ' ', 'g');
        if v_name = '' then raise exception 'Name is missing'; end if;
        v_phone := nullif(regexp_replace(coalesce(r->>'phone', ''), '[^0-9+]', '', 'g'), '');
        if v_phone ~ '^3\d{9}$' then v_phone := '0' || v_phone; end if;                 -- Excel drops the leading 0
        if v_phone ~ '^923\d{9}$' then v_phone := '0' || substr(v_phone, 3); end if;
        if v_phone is not null and length(regexp_replace(v_phone, '\D', '', 'g')) < 10 then warn := array_append(warn, format('Phone %s looks short', v_phone)::text); end if;
        -- same name AND same phone already in the app (or earlier in this sheet)? skip it.
        -- Brothers or friends often share one phone: a different name is imported, with a note.
        select full_name into v_dup from members where gym_id = g.id and active and v_phone is not null
           and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(v_phone, '\D', '', 'g'), 10)
         order by (lower(regexp_replace(full_name, '\W', '', 'g')) = lower(regexp_replace(v_name, '\W', '', 'g'))) desc limit 1;
        if v_dup is not null and lower(regexp_replace(v_dup, '\W', '', 'g')) <> lower(regexp_replace(v_name, '\W', '', 'g')) then
          warn := array_append(warn, format('Same phone as %s', v_dup)::text); v_dup := null;
        end if;
        if v_dup is not null then
          skipped := skipped + 1;
          res := res || jsonb_build_object('row', i, 'status', 'skip', 'name', v_name, 'note', format('Already a member: %s (same phone)', v_dup));
          continue;
        end if;

        v_gender := case lower(left(trim(coalesce(r->>'gender', '')), 1)) when 'm' then 'male' when 'f' then 'female' else null end;
        v_sec := case when lower(coalesce(r->>'section', '')) ~ '^\s*(l|f|w)' then 'ladies'
                      when lower(coalesce(r->>'section', '')) ~ '^\s*(g|m)' then 'gents' end;
        v_sec := coalesce(v_sec, case v_gender when 'female' then 'ladies' when 'male' then 'gents' end, case when p_section in ('gents', 'ladies') then p_section end);
        if v_sec is null then raise exception 'Section (Gents/Ladies) or gender is missing'; end if;
        v_gender := coalesce(v_gender, case v_sec when 'ladies' then 'female' else 'male' end);
        if (v_gender = 'female' and v_sec = 'gents') or (v_gender = 'male' and v_sec = 'ladies') then
          raise exception 'Gender (%) doesn''t match the section (%)', v_gender, v_sec;
        end if;

        v_dob := nullif(r->>'dob', '')::date;
        if v_dob is not null and (v_dob > v_today - 365 * 5 or v_dob < date '1920-01-01') then warn := array_append(warn, 'Date of birth ignored (not a believable date)'::text); v_dob := null; end if;
        v_join := nullif(r->>'joined', '')::date;
        v_start := nullif(r->>'start', '')::date;
        v_end := nullif(r->>'end', '')::date;
        v_due := greatest(0, coalesce(nullif(regexp_replace(coalesce(r->>'due', ''), '[^0-9.]', '', 'g'), '')::numeric, 0));

        -- plan: by name, else by length in months ("3", "3 months", "quarterly"), else from the start/end dates
        v_plan_txt := lower(trim(coalesce(r->>'plan', '')));
        if v_plan_txt <> '' then
          select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec)
             and lower(p.name) = v_plan_txt limit 1;
          if v_plan.id is null then
            n := case when v_plan_txt ~ 'year|annual|12' then 12 when v_plan_txt ~ 'half|six|6' then 6 when v_plan_txt ~ 'quarter|three|3' then 3
                      when v_plan_txt ~ 'four|4' then 4 when v_plan_txt ~ 'two|2' then 2 when v_plan_txt ~ 'month|one|1' then 1 end;
            if n is not null then
              select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec)
                 and coalesce(p.duration_months, round(p.duration_days / 30.0)) = n order by p.includes_pt, p.price limit 1;
            end if;
          end if;
          if v_plan.id is null then raise exception 'Plan "%" isn''t in Plans & Fees. Add it there first, or change the plan in the sheet', trim(r->>'plan'); end if;
        end if;
        if v_plan.id is null and v_start is not null and v_end is not null then
          select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec) and not p.includes_pt
           order by abs(coalesce(p.duration_months * 30, p.duration_days) - (v_end - v_start + 1)), p.price limit 1;
          if v_plan.id is not null and v_plan_txt = '' then warn := array_append(warn, format('Plan set to %s from the dates', v_plan.name)::text); end if;
        elsif v_plan.id is null and (v_start is not null or v_end is not null) then
          -- only one date and no plan: use the shortest plan, so the expiry date is kept
          select * into v_plan from plans p where p.gym_id = g.id and p.active and (p.section is null or p.section::text = v_sec) and not p.includes_pt
           order by coalesce(p.duration_months * 30, p.duration_days), p.price limit 1;
          if v_plan.id is not null then warn := array_append(warn, format('No plan in the sheet, so %s was used', v_plan.name)::text); end if;
        end if;
        if v_plan.id is not null then
          if v_start is null and v_end is not null then
            v_start := case when v_plan.duration_months is not null then (v_end + 1 - make_interval(months => v_plan.duration_months))::date
                            else v_end - v_plan.duration_days + 1 end;
          end if;
          v_start := coalesce(v_start, v_join, v_today);
          v_end := coalesce(v_end, plan_end(v_plan, v_start));
          if v_end < v_start then raise exception 'End date is before the start date'; end if;
        elsif v_end is not null or v_start is not null then
          warn := array_append(warn, 'No plan matched, so the dates were left out (member added without a plan)'::text);
        end if;
        if v_plan.id is null and v_due > 0 then warn := array_append(warn, 'Fee owed left out (no plan)'::text); end if;
        v_join := least(coalesce(v_join, v_start, v_today), coalesce(v_start, v_join, v_today));

        v_code := nullif(upper(trim(coalesce(r->>'code', ''))), '');
        if v_code ~ '^\d+$' then v_code := g.member_prefix || '-' || lpad(v_code, 4, '0'); end if;
        if v_code is not null and exists (select 1 from members where gym_id = g.id and member_code = v_code) then
          warn := array_append(warn, format('Member number %s is taken; a new number is given', v_code)::text); v_code := null;
        end if;

        insert into members (gym_id, full_name, phone, gender, section, date_of_birth, join_date, member_code, notes,
                             emergency_contact_name, emergency_contact_phone, registration_status, details_pending)
        values (g.id, v_name, v_phone, v_gender, v_sec::gym_section, v_dob, v_join, v_code, nullif(trim(coalesce(r->>'notes', '')), ''),
                nullif(trim(coalesce(r->>'emergency_name', '')), ''), nullif(regexp_replace(coalesce(r->>'emergency_phone', ''), '[^0-9+]', '', 'g'), ''),
                'approved', false)
        returning id, member_code into v_id, v_code;
        -- the gym's paper receipt number (R.No) and its date
        if nullif(trim(coalesce(r->>'receipt', '')), '') is not null then
          update members set paper_receipt_no = trim(r->>'receipt'), paper_receipt_date = coalesce(v_start, v_join, v_today) where id = v_id;
        end if;
        if v_plan.id is not null then
          insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, discount, created_by, imported)
          values (g.id, v_id, v_plan.id, v_start, v_end, v_due, 0, 0, auth.uid(), true);
        end if;
        ok := ok + 1;
        res := res || jsonb_build_object('row', i, 'status', case when cardinality(warn) > 0 then 'warn' else 'ok' end, 'name', v_name, 'code', v_code,
                 'section', v_sec, 'plan', v_plan.name, 'start', v_start, 'end', v_end, 'due', v_due, 'note', array_to_string(warn, '; '));
      exception when others then
        bad := bad + 1;
        res := res || jsonb_build_object('row', i, 'status', 'error', 'name', coalesce(nullif(v_name, ''), r->>'name'),
                 'note', case when sqlstate = '22007' or sqlstate = '22008' then 'A date can''t be read (use day/month/year)' else sqlerrm end);
      end;
    end loop;

    -- new members continue numbering after the highest number now in use
    update gyms set next_member_no = greatest(next_member_no,
      coalesce((select max(substring(member_code from '(\d+)$')::int) + 1 from members where gym_id = g.id and member_code like g.member_prefix || '-%'), 1))
     where id = g.id;

    if p_dry then raise exception using errcode = 'P0001', message = 'gg_import_check'; end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'gg_import_check' then raise; end if;   -- a check: undo everything, keep the results
  end;
  return jsonb_build_object('dry', p_dry, 'ok', ok, 'skipped', skipped, 'errors', bad, 'rows', res);
end $$;
revoke all on function public.import_members(jsonb, boolean, text) from public, anon;
grant execute on function public.import_members(jsonb, boolean, text) to authenticated;

notify pgrst, 'reload schema';


-- ===== 051_bio_admin.sql =====
-- =====================================================================
-- Giants Gym: choose each staff member's role on the fingerprint machine from the app
--   • Settings > Biometric > Staff on the machine: Normal user or Super admin.
--   • The laptop program (version 1.5) applies it on the machine at the next sync (about 2 minutes).
--   • Only the administrator can change it. Staff with no choice made keep whatever role
--     they have on the machine now.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 038-045 first. Safe to run again.)
-- =====================================================================

alter table public.staff add column if not exists bio_admin boolean;   -- null = leave as on the machine

create or replace function public.bio_set_admin(p_staff uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s staff;
begin
  if my_gym_id() is null or not is_owner() then
    raise exception 'Only the administrator can change who is a super admin on the machine' using errcode = '42501';
  end if;
  select * into s from staff where id = p_staff and gym_id = my_gym_id();
  if not found then raise exception 'Staff member not found'; end if;
  if s.bio_id is null then raise exception 'Give % a Machine ID first', s.full_name; end if;
  update staff set bio_admin = p_admin where id = s.id;
end $$;
revoke all on function public.bio_set_admin(uuid, boolean) from public, anon;
grant execute on function public.bio_set_admin(uuid, boolean) to authenticated;

-- The list the laptop asks for: staff now say whether they should be a super admin
create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'users',
      (select coalesce(jsonb_agg(u order by (u->>'id')::int), '[]'::jsonb) from (
         select jsonb_build_object('id', s.bio_id, 'name', s.full_name, 'on', true, 'staff', true)
                || case when s.bio_admin is null then '{}'::jsonb else jsonb_build_object('admin', s.bio_admin) end u
           from staff s
          where s.gym_id = dev.gym_id and s.active and s.bio_id is not null
         union all
         select jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'on', bio_member_valid(m)) from members m
          where m.gym_id = dev.gym_id and bio_member_keep(m)) x),
    'remove',
      (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (
         select s.bio_id i from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
         union select m.bio_id from members m where m.gym_id = dev.gym_id and m.bio_id is not null and not bio_member_keep(m)
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

notify pgrst, 'reload schema';


-- ===== 052_push.sql =====
-- =====================================================================
-- Giants Gym: notifications on phones and computers even when the app is CLOSED (web push)
--   • Each phone / computer where notifications are allowed registers itself here.
--   • Every new notification is sent at once to that person's devices by the
--     Edge Function  gym-push  (deploy it: see the steps in supabase/functions/gym-push/index.ts).
--   • "Not checked in", "memberships ending" and the other timed alerts are now made by the
--     server every 5 minutes, so they arrive even when nobody has the app open.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 012 and 046 first. Safe to run again.)
-- =====================================================================

create extension if not exists pg_net with schema extensions;

-- ---------- devices that receive notifications ----------
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  gym_id     uuid references public.gyms(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  device     text,
  created_at timestamptz not null default now(),
  last_ok    timestamptz,
  fails      integer not null default 0
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for select to authenticated using (user_id = auth.uid());

-- ---------- private settings (only the server can read them) ----------
create table if not exists public.push_config (
  id           integer primary key default 1 check (id = 1),
  secret       text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  function_url text not null default '',
  vapid_public text,
  vapid_private jsonb,
  subject      text not null default 'mailto:giantsgym.rwp@gmail.com'
);
alter table public.push_config enable row level security;          -- no policies: app users can't read it
insert into public.push_config (id) values (1) on conflict (id) do nothing;
revoke all on public.push_config from anon, authenticated;

-- this device wants notifications (called by the app after notifications are allowed)
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_staff() then raise exception 'Log in first' using errcode = '42501'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then raise exception 'Not a push address'; end if;
  insert into push_subscriptions (user_id, gym_id, endpoint, p256dh, auth, device)
  values (auth.uid(), my_gym_id(), p_endpoint, p_p256dh, p_auth, left(p_device, 200))
  on conflict (endpoint) do update set user_id = excluded.user_id, gym_id = excluded.gym_id, p256dh = excluded.p256dh,
    auth = excluded.auth, device = excluded.device, fails = 0;
end $$;
revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;

-- this device should stop (logging out, or notifications switched off)
create or replace function public.push_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_unsubscribe(text) to authenticated;

-- "Send a test" button
create or replace function public.push_test() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or not is_staff() then raise exception 'Log in first' using errcode = '42501'; end if;
  select count(*) into n from push_subscriptions where user_id = auth.uid();
  insert into notifications (gym_id, user_id, kind, title, body, link, dedupe_key)
  values (my_gym_id(), auth.uid(), 'push_test', 'Test notification',
          'Notifications reach this device even when the app is closed.', '', 'pushtest:' || extract(epoch from clock_timestamp()));
  return n;
end $$;
revoke all on function public.push_test() from public, anon;
grant execute on function public.push_test() to authenticated;

-- ---------- every new notification -> push to the person's devices ----------
create or replace function public.push_on_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare c push_config;
begin
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then return new; end if;
  select * into c from push_config where id = 1;
  perform net.http_post(
    url := c.function_url,
    body := jsonb_build_object('id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-gg-push', c.secret),
    timeout_milliseconds := 10000);
  return new;
exception when others then
  return new;                                   -- a push problem never stops the notification itself
end $$;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications for each row execute function public.push_on_notification();

-- ---------- timed alerts made by the server every 5 minutes ----------
-- Runs the same check the app runs (notify_due) for every gym, as that gym's administrator.
create or replace function public.notify_due_all() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in select distinct on (s.gym_id) s.gym_id, s.id from staff s where s.active and s.role = 'owner' order by s.gym_id, s.created_at loop
    begin
      perform set_config('request.jwt.claim.sub', r.id::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
      perform notify_due();
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  return n;
end $$;
revoke all on function public.notify_due_all() from public, anon, authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-notify-due';
  perform cron.schedule('gg-notify-due', '*/5 * * * *', 'select public.notify_due_all()');
exception when others then
  raise notice 'Timed alerts could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';


-- ===== 053_renew_paper_required.sql =====
-- =====================================================================
-- Giants Gym: receptionists must type the paper receipt number when renewing a member
--   • On by default. The administrator can switch it off in Settings > Front desk.
--   • Applies to receptionists and trainers; the administrator and managers can still leave it blank.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (Safe to run again.)
-- =====================================================================
alter table public.gyms add column if not exists renew_paper_required boolean not null default true;
notify pgrst, 'reload schema';


-- ===== 054_nutrition.sql =====
-- =====================================================================
-- Giants Gym: Nutrition (food diary like MyFitnessPal) for Giants Plus members
--   • Built-in list of 211 Pakistani and everyday foods (calories, protein, carbs, fat,
--     fibre, sugar, sodium per serving). Values are typical home / restaurant portions:
--     a guide, not a lab measurement.
--   • Members log Breakfast / Lunch / Dinner / Snacks, water, and set daily goals
--     (or the gym sets them). They can add their own foods.
--   • The administrator, managers and trainers see every member's diary and goals, set goals
--     and add foods to the gym's list. Receptionists don't see it.
--   • Part of Giants Plus (Settings > Giants Plus > "Food diary & nutrition").
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 039 and 048 first. Safe to run again: the built-in food list is updated, not duplicated.)
-- =====================================================================

-- ---------- foods ----------
create table if not exists public.foods (
  id         uuid primary key default gen_random_uuid(),
  code       text unique,                                             -- built-in foods only
  gym_id     uuid references public.gyms(id) on delete cascade,      -- null = built-in list
  member_id  uuid references public.members(id) on delete cascade,   -- a member's own food
  name       text not null check (length(trim(name)) between 1 and 80),
  name_ur    text,
  category   text not null default 'Other',
  serving    text not null default '1 serving',
  grams      numeric check (grams is null or grams > 0),
  kcal       numeric not null check (kcal >= 0 and kcal < 5000),
  protein    numeric not null default 0 check (protein >= 0),
  carbs      numeric not null default 0 check (carbs >= 0),
  fat        numeric not null default 0 check (fat >= 0),
  fiber      numeric check (fiber >= 0),
  sugar      numeric check (sugar >= 0),
  sodium_mg  numeric check (sodium_mg >= 0),
  active     boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists foods_gym_idx on public.foods (gym_id);
create index if not exists foods_member_idx on public.foods (member_id);

-- ---------- diary ----------
create table if not exists public.food_log (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  member_id  uuid not null references public.members(id) on delete cascade,
  day        date not null,
  meal       text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snacks')),
  food_id    uuid references public.foods(id) on delete set null,
  name       text not null,
  serving    text,
  qty        numeric not null default 1 check (qty > 0 and qty <= 50),
  -- totals for this entry (qty x one serving), kept so old days don't change if a food is edited
  kcal       numeric not null default 0, protein numeric not null default 0, carbs numeric not null default 0,
  fat        numeric not null default 0, fiber numeric, sugar numeric, sodium_mg numeric,
  created_at timestamptz not null default now()
);
create index if not exists food_log_member_day_idx on public.food_log (member_id, day);

create table if not exists public.water_log (
  member_id uuid not null references public.members(id) on delete cascade,
  day       date not null,
  glasses   integer not null default 0 check (glasses between 0 and 40),
  primary key (member_id, day)
);

create table if not exists public.nutrition_goals (
  member_id   uuid primary key references public.members(id) on delete cascade,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  kcal        integer not null check (kcal between 800 and 6000),
  protein_g   integer not null check (protein_g between 0 and 500),
  carbs_g     integer not null check (carbs_g between 0 and 900),
  fat_g       integer not null check (fat_g between 0 and 400),
  water       integer not null default 8 check (water between 1 and 30),
  profile     jsonb,                               -- sex, age, height, weight, activity, aim (for the calculator)
  set_by      text not null default 'member' check (set_by in ('member', 'staff')),
  set_by_name text,
  note        text,                                -- a note from the trainer / nutritionist
  updated_at  timestamptz not null default now()
);

-- ---------- who may use it ----------
-- staff who see nutrition: administrator, manager, trainer
create or replace function public.nutrition_staff() returns boolean
language sql stable security definer set search_path = public as $$ select is_coach() $$;
grant execute on function public.nutrition_staff() to authenticated;
-- the logged-in member's gym: my_member_gym() from 041 (my_gym_id() is for staff only)
-- the logged-in member, if Giants Plus allows the food diary
create or replace function public.nutrition_member_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select my_member_id() is not null and plus_allows(my_member_id(), 'nutrition')
$$;
grant execute on function public.nutrition_member_ok() to authenticated;

alter table public.foods enable row level security;
alter table public.food_log enable row level security;
alter table public.water_log enable row level security;
alter table public.nutrition_goals enable row level security;

drop policy if exists foods_read on public.foods;
create policy foods_read on public.foods for select to authenticated using (
  (gym_id is null and member_id is null)
  or (gym_id = my_gym_id() and member_id is null)
  or (gym_id::text = my_member_gym() and (member_id is null or member_id = my_member_id()))
  or (gym_id = my_gym_id() and nutrition_staff()));
drop policy if exists foods_staff_write on public.foods;
create policy foods_staff_write on public.foods for all to authenticated
  using (gym_id = my_gym_id() and member_id is null and nutrition_staff())
  with check (gym_id = my_gym_id() and member_id is null and nutrition_staff());
drop policy if exists foods_member_write on public.foods;
create policy foods_member_write on public.foods for all to authenticated
  using (member_id = my_member_id())
  with check (member_id = my_member_id() and gym_id::text = my_member_gym() and nutrition_member_ok());

drop policy if exists food_log_member on public.food_log;
create policy food_log_member on public.food_log for all to authenticated
  using (member_id = my_member_id())
  with check (member_id = my_member_id() and gym_id::text = my_member_gym() and nutrition_member_ok());
drop policy if exists food_log_staff on public.food_log;
create policy food_log_staff on public.food_log for select to authenticated using (gym_id = my_gym_id() and nutrition_staff());

drop policy if exists water_member on public.water_log;
create policy water_member on public.water_log for all to authenticated
  using (member_id = my_member_id()) with check (member_id = my_member_id() and nutrition_member_ok());
drop policy if exists water_staff on public.water_log;
create policy water_staff on public.water_log for select to authenticated
  using (nutrition_staff() and exists (select 1 from members m where m.id = member_id and m.gym_id = my_gym_id()));

drop policy if exists goals_member on public.nutrition_goals;
create policy goals_member on public.nutrition_goals for all to authenticated
  using (member_id = my_member_id())
  with check (member_id = my_member_id() and gym_id::text = my_member_gym() and nutrition_member_ok());
drop policy if exists goals_staff on public.nutrition_goals;
create policy goals_staff on public.nutrition_goals for all to authenticated
  using (gym_id = my_gym_id() and nutrition_staff())
  with check (gym_id = my_gym_id() and nutrition_staff() and exists (select 1 from members m where m.id = member_id and m.gym_id = my_gym_id()));

grant select, insert, update, delete on public.foods, public.food_log, public.water_log, public.nutrition_goals to authenticated;

-- gym filled in from the member (the app doesn't need to send it)
create or replace function public.nutri_gym_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.member_id is not null then new.gym_id := (select gym_id from members where id = new.member_id);
  elsif new.gym_id is null then new.gym_id := my_gym_id(); end if;
  return new;
end $$;
drop trigger if exists foods_gym_fill on public.foods;
create trigger foods_gym_fill before insert on public.foods for each row when (new.code is null) execute function public.nutri_gym_fill();
drop trigger if exists goals_gym_fill on public.nutrition_goals;
create trigger goals_gym_fill before insert or update on public.nutrition_goals for each row execute function public.nutri_gym_fill();

-- a food logged gets its gym from the member, and its totals from the food (qty x serving)
create or replace function public.food_log_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare f foods;
begin
  new.gym_id := (select gym_id from members where id = new.member_id);
  if new.food_id is not null and (tg_op = 'INSERT' or new.qty is distinct from old.qty or new.food_id is distinct from old.food_id) then
    select * into f from foods where id = new.food_id
      and ((gym_id is null and member_id is null) or (gym_id = new.gym_id and (member_id is null or member_id = new.member_id)));
    if not found then raise exception 'That food isn''t available'; end if;
    if found then
      new.name := f.name; new.serving := f.serving;
      new.kcal := round(f.kcal * new.qty, 1); new.protein := round(f.protein * new.qty, 1);
      new.carbs := round(f.carbs * new.qty, 1); new.fat := round(f.fat * new.qty, 1);
      new.fiber := round(f.fiber * new.qty, 1); new.sugar := round(f.sugar * new.qty, 1);
      new.sodium_mg := round(f.sodium_mg * new.qty);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists food_log_fill on public.food_log;
create trigger food_log_fill before insert or update on public.food_log for each row execute function public.food_log_fill();

-- staff: members' food diary summary (last N days)
create or replace function public.nutrition_overview(p_days integer default 7)
returns table (member_id uuid, full_name text, member_code text, section text, days_logged integer, last_day date,
               avg_kcal numeric, avg_protein numeric, goal_kcal integer, goal_protein integer)
language sql stable security definer set search_path = public as $$
  with d as (select gym_today() - greatest(1, least(p_days, 90)) + 1 as since),
  per as (
    select l.member_id, l.day, sum(l.kcal) kcal, sum(l.protein) protein
    from food_log l, d where l.gym_id = my_gym_id() and l.day >= d.since and l.day <= gym_today()
    group by 1, 2)
  select m.id, m.full_name, m.member_code, to_jsonb(m)->>'section', count(per.day)::int,
         (select max(day) from food_log x where x.member_id = m.id),
         round(avg(per.kcal)), round(avg(per.protein)), g.kcal, g.protein_g
  from members m
  left join per on per.member_id = m.id
  left join nutrition_goals g on g.member_id = m.id
  where m.gym_id = my_gym_id() and nutrition_staff()
    and (exists (select 1 from food_log x where x.member_id = m.id) or g.member_id is not null)
  group by m.id, g.kcal, g.protein_g
  order by max(per.day) desc nulls last, m.full_name
$$;
revoke all on function public.nutrition_overview(integer) from public, anon;
grant execute on function public.nutrition_overview(integer) to authenticated;

-- ---------- Giants Plus: the food diary is one of the extras ----------
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)),
       next as (select max(end_date) as until from member_plus where member_id = p_member)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today),
    'free_until', nullif(cfg.c->>'free_until', ''),
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'on', (coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today))
          or coalesce(paid.until >= cfg.today, false))
  from cfg, paid, next
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true),
    'nutrition', coalesce((p->>'nutrition')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

-- ---------- the built-in food list ----------
insert into public.foods (code, name, name_ur, category, serving, grams, kcal, protein, carbs, fat, fiber, sugar, sodium_mg) values
('pk-chapati-roti', 'Chapati / roti', 'چپاتی / روٹی', 'Breads', '1 medium roti', 40, 101, 3.5, 20, 0.8, 2.5, 0.3, 120),
('pk-roti-with-ghee', 'Roti with ghee', 'گھی والی روٹی', 'Breads', '1 roti', 45, 134, 3.5, 20, 4.5, 2.5, 0.3, 120),
('pk-tandoori-roti', 'Tandoori roti', 'تندوری روٹی', 'Breads', '1 roti', 90, 238, 8, 48, 1.5, 3, 1, 350),
('pk-naan-plain', 'Naan (plain)', 'نان', 'Breads', '1 naan', 100, 279, 8.5, 50, 5, 2, 3, 420),
('pk-roghni-naan', 'Roghni naan', 'روغنی نان', 'Breads', '1 naan', 110, 325, 9, 52, 9, 2, 4, 450),
('pk-garlic-naan', 'Garlic naan', 'لہسن نان', 'Breads', '1 naan', 110, 334, 9, 52, 10, 2, 3, 480),
('pk-kulcha', 'Kulcha', 'کلچہ', 'Breads', '1 kulcha', 90, 249, 7, 44, 5, 1.5, 3, 380),
('pk-sheermal', 'Sheermal', 'شیرمال', 'Breads', '1 piece', 90, 298, 7, 45, 10, 1.5, 8, 300),
('pk-paratha-plain', 'Paratha (plain)', 'پراٹھا', 'Breads', '1 paratha', 80, 274, 5.5, 36, 12, 2.5, 0.5, 280),
('pk-aloo-paratha', 'Aloo paratha', 'آلو پراٹھا', 'Breads', '1 paratha', 130, 334, 7, 45, 14, 3.5, 1, 380),
('pk-anda-paratha-egg-paratha', 'Anda paratha (egg paratha)', 'انڈا پراٹھا', 'Breads', '1 paratha', 150, 358, 13, 36, 18, 2.5, 1, 420),
('pk-lachha-paratha', 'Lachha paratha', 'لچھا پراٹھا', 'Breads', '1 paratha', 90, 320, 6, 38, 16, 2, 0.5, 300),
('pk-puri', 'Puri', 'پوری', 'Breads', '1 puri', 30, 123, 2, 13, 7, 0.8, 0.2, 90),
('pk-bhatura', 'Bhatura', 'بھٹورا', 'Breads', '1 bhatura', 70, 239, 5, 30, 11, 1, 1, 250),
('pk-bread-slice-white', 'Bread slice (white)', 'ڈبل روٹی', 'Breads', '1 slice', 28, 73, 2.5, 13.5, 1, 0.7, 1.5, 140),
('pk-bread-slice-brown', 'Bread slice (brown)', 'براؤن بریڈ', 'Breads', '1 slice', 30, 73, 3.5, 12, 1.2, 2, 1.5, 130),
('pk-bun', 'Bun', 'بن', 'Breads', '1 bun', 50, 144, 4.5, 26, 2.5, 1, 4, 200),
('pk-rusk', 'Rusk', 'رس', 'Breads', '2 pieces', 25, 106, 3, 18, 2.5, 0.8, 4, 80),
('pk-boiled-rice', 'Boiled rice', 'سادہ چاول', 'Rice', '1 cup cooked', 160, 201, 4.3, 45, 0.4, 0.6, 0.1, 5),
('pk-brown-rice', 'Brown rice', 'براؤن چاول', 'Rice', '1 cup cooked', 195, 216, 5, 45, 1.8, 3.5, 0.7, 10),
('pk-chicken-biryani', 'Chicken biryani', 'چکن بریانی', 'Rice', '1 plate', 350, 590, 28, 70, 22, 3, 3, 1100),
('pk-beef-biryani', 'Beef biryani', 'بیف بریانی', 'Rice', '1 plate', 350, 634, 30, 70, 26, 3, 3, 1100),
('pk-mutton-biryani', 'Mutton biryani', 'مٹن بریانی', 'Rice', '1 plate', 350, 644, 28, 70, 28, 3, 3, 1100),
('pk-chicken-pulao', 'Chicken pulao', 'چکن پلاؤ', 'Rice', '1 plate', 300, 488, 24, 62, 16, 2, 2, 900),
('pk-beef-yakhni-pulao', 'Beef / yakhni pulao', 'یخنی پلاؤ', 'Rice', '1 plate', 300, 514, 26, 62, 18, 2, 2, 900),
('pk-matar-pulao', 'Matar pulao', 'مٹر پلاؤ', 'Rice', '1 plate', 250, 370, 8, 62, 10, 4, 3, 700),
('pk-daal-chawal', 'Daal chawal', 'دال چاول', 'Rice', '1 plate', 300, 426, 14, 70, 10, 7, 2, 700),
('pk-khichri', 'Khichri', 'کھچڑی', 'Rice', '1 bowl', 250, 283, 10, 45, 7, 4, 1, 500),
('pk-zarda-sweet-rice', 'Zarda (sweet rice)', 'زردہ', 'Rice', '1 bowl', 150, 333, 3, 60, 9, 1, 28, 40),
('pk-egg-chicken-fried-rice', 'Egg / chicken fried rice', 'فرائیڈ رائس', 'Rice', '1 plate', 300, 458, 18, 65, 14, 2, 2, 1000),
('pk-daal-masoor', 'Daal masoor', 'دال مسور', 'Daal & beans', '1 bowl', 200, 223, 12, 28, 7, 6, 2, 500),
('pk-daal-mash', 'Daal mash', 'دال ماش', 'Daal & beans', '1 bowl', 200, 237, 13, 26, 9, 6, 1, 500),
('pk-daal-chana', 'Daal chana', 'دال چنا', 'Daal & beans', '1 bowl', 200, 252, 13, 32, 8, 9, 3, 500),
('pk-daal-moong', 'Daal moong', 'دال مونگ', 'Daal & beans', '1 bowl', 200, 206, 12, 26, 6, 6, 2, 450),
('pk-daal-makhni', 'Daal makhni', 'دال مکھنی', 'Daal & beans', '1 bowl', 200, 282, 11, 28, 14, 7, 2, 550),
('pk-chanay-cholay', 'Chanay (cholay)', 'چنے', 'Daal & beans', '1 bowl', 200, 289, 12, 40, 9, 10, 4, 600),
('pk-lobia', 'Lobia', 'لوبیا', 'Daal & beans', '1 bowl', 200, 256, 12, 34, 8, 9, 3, 500),
('pk-rajma', 'Rajma', 'راجما', 'Daal & beans', '1 bowl', 200, 259, 13, 36, 7, 10, 3, 500),
('pk-haleem', 'Haleem', 'حلیم', 'Daal & beans', '1 bowl', 250, 352, 22, 30, 16, 6, 2, 800),
('pk-boiled-chickpeas', 'Boiled chickpeas', 'ابلے چنے', 'Daal & beans', '1 cup', 160, 272, 14, 45, 4, 12, 8, 10),
('pk-chicken-karahi', 'Chicken karahi', 'چکن کڑاہی', 'Chicken dishes', '1 bowl', 200, 342, 28, 8, 22, 2, 3, 800),
('pk-chicken-white-karahi', 'Chicken white karahi', 'سفید کڑاہی', 'Chicken dishes', '1 bowl', 200, 384, 27, 6, 28, 1, 2, 750),
('pk-chicken-handi', 'Chicken handi', 'چکن ہانڈی', 'Chicken dishes', '1 bowl', 200, 370, 26, 8, 26, 2, 3, 800),
('pk-chicken-qorma', 'Chicken qorma', 'چکن قورمہ', 'Chicken dishes', '1 bowl', 200, 360, 26, 10, 24, 2, 3, 800),
('pk-chicken-jalfrezi', 'Chicken jalfrezi', 'چکن جلفریزی', 'Chicken dishes', '1 bowl', 200, 288, 26, 10, 16, 3, 4, 750),
('pk-chicken-tikka-masala', 'Chicken tikka masala', 'چکن تکہ مصالحہ', 'Chicken dishes', '1 bowl', 200, 324, 26, 10, 20, 2, 4, 800),
('pk-butter-chicken', 'Butter chicken', 'بٹر چکن', 'Chicken dishes', '1 bowl', 200, 370, 24, 10, 26, 2, 5, 800),
('pk-chicken-salan-shorba', 'Chicken salan (shorba)', 'چکن سالن', 'Chicken dishes', '1 bowl', 250, 246, 22, 8, 14, 2, 3, 750),
('pk-aloo-chicken', 'Aloo chicken', 'آلو چکن', 'Chicken dishes', '1 bowl', 250, 278, 20, 18, 14, 3, 3, 750),
('pk-grilled-chicken-breast', 'Grilled chicken breast', 'گرلڈ چکن بریسٹ', 'Chicken dishes', '1 breast', 150, 229, 46, 0, 5, 0, 0, 110),
('pk-chicken-breast-boiled-grilled', 'Chicken breast (boiled / grilled)', 'چکن بریسٹ', 'Chicken dishes', '100 g', 100, 156, 31, 0, 3.6, 0, 0, 75),
('pk-beef-nihari', 'Beef nihari', 'نہاری', 'Beef, mutton & fish', '1 bowl', 250, 430, 30, 10, 30, 1, 2, 1000),
('pk-beef-qorma', 'Beef qorma', 'بیف قورمہ', 'Beef, mutton & fish', '1 bowl', 200, 396, 28, 8, 28, 1, 3, 800),
('pk-mutton-karahi', 'Mutton karahi', 'مٹن کڑاہی', 'Beef, mutton & fish', '1 bowl', 200, 388, 26, 8, 28, 2, 3, 800),
('pk-mutton-qorma', 'Mutton qorma', 'مٹن قورمہ', 'Beef, mutton & fish', '1 bowl', 200, 410, 26, 9, 30, 1, 3, 800),
('pk-paya', 'Paya', 'پائے', 'Beef, mutton & fish', '1 bowl', 250, 338, 20, 6, 26, 1, 1, 900),
('pk-keema-beef-mince', 'Keema (beef mince)', 'قیمہ', 'Beef, mutton & fish', '1 bowl', 200, 334, 26, 8, 22, 2, 3, 700),
('pk-aloo-keema', 'Aloo keema', 'آلو قیمہ', 'Beef, mutton & fish', '1 bowl', 200, 314, 20, 18, 18, 3, 3, 700),
('pk-matar-keema', 'Matar keema', 'مٹر قیمہ', 'Beef, mutton & fish', '1 bowl', 200, 306, 22, 14, 18, 4, 4, 700),
('pk-kofta-curry', 'Kofta curry', 'کوفتے', 'Beef, mutton & fish', '4 koftay with gravy', 220, 378, 24, 12, 26, 2, 3, 850),
('pk-daal-gosht', 'Daal gosht', 'دال گوشت', 'Beef, mutton & fish', '1 bowl', 250, 346, 22, 24, 18, 6, 2, 750),
('pk-palak-gosht', 'Palak gosht', 'پالک گوشت', 'Beef, mutton & fish', '1 bowl', 200, 326, 24, 8, 22, 3, 2, 700),
('pk-karela-gosht', 'Karela gosht', 'کریلا گوشت', 'Beef, mutton & fish', '1 bowl', 200, 326, 22, 10, 22, 3, 3, 700),
('pk-namkeen-gosht-shinwari', 'Namkeen gosht (Shinwari)', 'نمکین گوشت', 'Beef, mutton & fish', '1 bowl', 200, 362, 30, 2, 26, 0, 0, 900),
('pk-beef-steak-lean-cooked', 'Beef steak (lean, cooked)', 'بیف اسٹیک', 'Beef, mutton & fish', '100 g', 100, 202, 28, 0, 10, 0, 0, 60),
('pk-fish-curry', 'Fish curry', 'مچھلی کا سالن', 'Beef, mutton & fish', '1 bowl', 200, 254, 24, 8, 14, 1, 2, 700),
('pk-fried-fish-lahori', 'Fried fish (Lahori)', 'فرائیڈ فش', 'Beef, mutton & fish', '1 serving', 150, 322, 26, 14, 18, 1, 1, 650),
('pk-grilled-fish', 'Grilled fish', 'گرلڈ فش', 'Beef, mutton & fish', '1 serving', 150, 200, 32, 0, 8, 0, 0, 200),
('pk-prawns-masala', 'Prawns masala', 'جھینگا مصالحہ', 'Beef, mutton & fish', '1 bowl', 200, 244, 26, 8, 12, 1, 2, 800),
('pk-tuna-canned-in-water', 'Tuna (canned in water)', 'ٹونا', 'Beef, mutton & fish', '100 g', 100, 109, 25, 0, 1, 0, 0, 300),
('pk-aloo-sabzi-bhujia', 'Aloo sabzi / bhujia', 'آلو کی سبزی', 'Vegetables', '1 bowl', 150, 205, 3, 28, 9, 3, 2, 400),
('pk-aloo-gobi', 'Aloo gobi', 'آلو گوبھی', 'Vegetables', '1 bowl', 150, 178, 4, 18, 10, 4, 3, 400),
('pk-aloo-matar', 'Aloo matar', 'آلو مٹر', 'Vegetables', '1 bowl', 150, 189, 5, 22, 9, 5, 3, 400),
('pk-bhindi-masala', 'Bhindi masala', 'بھنڈی', 'Vegetables', '1 bowl', 150, 168, 3, 12, 12, 4, 3, 350),
('pk-karela-fry', 'Karela fry', 'کریلے', 'Vegetables', '1 bowl', 150, 160, 3, 10, 12, 4, 3, 350),
('pk-sarson-ka-saag', 'Sarson ka saag', 'ساگ', 'Vegetables', '1 bowl', 200, 198, 6, 12, 14, 6, 2, 450),
('pk-palak-paneer', 'Palak paneer', 'پالک پنیر', 'Vegetables', '1 bowl', 200, 294, 14, 10, 22, 3, 3, 550),
('pk-mixed-vegetables', 'Mixed vegetables', 'مکس سبزی', 'Vegetables', '1 bowl', 150, 170, 4, 16, 10, 5, 4, 400),
('pk-baingan-bharta', 'Baingan bharta', 'بینگن کا بھرتا', 'Vegetables', '1 bowl', 150, 167, 3, 14, 11, 6, 6, 350),
('pk-lauki-tinda', 'Lauki / tinda', 'لوکی / ٹنڈا', 'Vegetables', '1 bowl', 150, 120, 2, 10, 8, 3, 3, 300),
('pk-shimla-mirch-aloo', 'Shimla mirch aloo', 'شملہ مرچ آلو', 'Vegetables', '1 bowl', 150, 165, 3, 18, 9, 3, 3, 350),
('pk-arvi', 'Arvi', 'اروی', 'Vegetables', '1 bowl', 150, 188, 3, 26, 8, 4, 1, 350),
('pk-kadhi-pakora', 'Kadhi pakora', 'کڑھی پکوڑا', 'Vegetables', '1 bowl', 250, 246, 8, 22, 14, 2, 4, 700),
('pk-green-salad', 'Green salad', 'سلاد', 'Vegetables', '1 bowl', 150, 43, 2, 8, 0.3, 3, 4, 20),
('pk-kachumber-salad', 'Kachumber salad', 'کچومر', 'Vegetables', '1 bowl', 150, 37, 1.5, 7, 0.3, 2, 4, 150),
('pk-boiled-potato', 'Boiled potato', 'ابلا آلو', 'Vegetables', '1 medium', 150, 133, 2.9, 30, 0.2, 2.7, 1.3, 10),
('pk-sweet-potato-shakarkandi', 'Sweet potato (shakarkandi)', 'شکرقندی', 'Vegetables', '1 medium', 150, 135, 2.3, 31, 0.2, 4, 10, 60),
('pk-corn-on-the-cob-bhutta', 'Corn on the cob (bhutta)', 'بھٹہ', 'Vegetables', '1 cob', 100, 138, 4, 27, 1.5, 3, 5, 15),
('pk-chicken-tikka', 'Chicken tikka', 'چکن تکہ', 'BBQ & kebabs', '1 leg piece', 120, 222, 30, 3, 10, 0.5, 1, 600),
('pk-chicken-boti', 'Chicken boti', 'چکن بوٹی', 'BBQ & kebabs', '8 pieces', 150, 250, 36, 4, 10, 0.5, 1, 650),
('pk-malai-boti', 'Malai boti', 'ملائی بوٹی', 'BBQ & kebabs', '8 pieces', 150, 288, 32, 4, 16, 0, 2, 600),
('pk-tandoori-chicken', 'Tandoori chicken', 'تندوری چکن', 'BBQ & kebabs', '1 quarter', 150, 294, 38, 4, 14, 0.5, 1, 700),
('pk-seekh-kebab-beef', 'Seekh kebab (beef)', 'سیخ کباب', 'BBQ & kebabs', '1 kebab', 50, 121, 8, 2, 9, 0.3, 0.3, 250),
('pk-chicken-seekh-kebab', 'Chicken seekh kebab', 'چکن سیخ کباب', 'BBQ & kebabs', '1 kebab', 50, 89, 9, 2, 5, 0.3, 0.3, 230),
('pk-chapli-kebab', 'Chapli kebab', 'چپلی کباب', 'BBQ & kebabs', '1 kebab', 100, 254, 17, 6, 18, 1, 1, 450),
('pk-shami-kebab', 'Shami kebab', 'شامی کباب', 'BBQ & kebabs', '1 kebab', 50, 119, 7, 7, 7, 1.5, 0.5, 200),
('pk-reshmi-kebab', 'Reshmi kebab', 'ریشمی کباب', 'BBQ & kebabs', '1 kebab', 60, 120, 10, 2, 8, 0, 1, 250),
('pk-tikka-boti-beef', 'Tikka boti (beef)', 'بیف تکہ بوٹی', 'BBQ & kebabs', '8 pieces', 150, 274, 34, 3, 14, 0.5, 1, 650),
('pk-mutton-chops', 'Mutton chops', 'مٹن چانپ', 'BBQ & kebabs', '2 chops', 120, 324, 26, 1, 24, 0, 0, 350),
('pk-chicken-broast', 'Chicken broast', 'چکن بروسٹ', 'BBQ & kebabs', '1 quarter', 220, 486, 34, 20, 30, 1, 1, 1100),
('pk-zinger-burger', 'Zinger burger', 'زنگر برگر', 'Fast food', '1 burger', 230, 556, 26, 50, 28, 2, 6, 1200),
('pk-beef-burger', 'Beef burger', 'بیف برگر', 'Fast food', '1 burger', 200, 454, 24, 40, 22, 2, 7, 900),
('pk-chicken-shawarma', 'Chicken shawarma', 'شوارما', 'Fast food', '1 shawarma', 200, 420, 24, 45, 16, 2, 4, 900),
('pk-pizza-medium-slice', 'Pizza (medium slice)', 'پیزا', 'Fast food', '1 slice', 110, 279, 12, 33, 11, 2, 4, 640),
('pk-french-fries', 'French fries', 'فرنچ فرائز', 'Fast food', '1 medium', 117, 361, 4, 48, 17, 4, 0.3, 280),
('pk-loaded-fries', 'Loaded fries', 'لوڈڈ فرائز', 'Fast food', '1 serving', 250, 546, 14, 55, 30, 4, 3, 900),
('pk-club-sandwich', 'Club sandwich', 'کلب سینڈوچ', 'Fast food', '1 sandwich', 220, 436, 24, 40, 20, 2, 5, 1000),
('pk-bun-kebab', 'Bun kebab', 'بن کباب', 'Fast food', '1 bun kebab', 180, 334, 14, 38, 14, 2, 5, 700),
('pk-chicken-roll-paratha', 'Chicken roll paratha', 'چکن رول', 'Fast food', '1 roll', 220, 478, 22, 48, 22, 2, 3, 900),
('pk-chicken-nuggets', 'Chicken nuggets', 'نگٹس', 'Fast food', '6 pieces', 100, 286, 15, 16, 18, 1, 0, 500),
('pk-pasta-white-sauce', 'Pasta (white sauce)', 'پاستا', 'Fast food', '1 plate', 300, 528, 18, 60, 24, 3, 5, 900),
('pk-chow-mein', 'Chow mein', 'چاؤمین', 'Fast food', '1 plate', 300, 430, 16, 60, 14, 3, 4, 1200),
('pk-samosa-aloo', 'Samosa (aloo)', 'سموسہ', 'Street food & snacks', '1 samosa', 60, 173, 3, 20, 9, 2, 1, 250),
('pk-chicken-samosa', 'Chicken samosa', 'چکن سموسہ', 'Street food & snacks', '1 samosa', 50, 148, 5, 14, 8, 1, 0.5, 220),
('pk-pakoray', 'Pakoray', 'پکوڑے', 'Street food & snacks', '5 pieces', 75, 200, 5, 18, 12, 2, 1, 300),
('pk-spring-roll', 'Spring roll', 'اسپرنگ رول', 'Street food & snacks', '1 roll', 50, 123, 3, 12, 7, 1, 1, 200),
('pk-chana-chaat', 'Chana chaat', 'چنا چاٹ', 'Street food & snacks', '1 plate', 200, 237, 10, 38, 5, 9, 8, 500),
('pk-fruit-chaat', 'Fruit chaat', 'فروٹ چاٹ', 'Street food & snacks', '1 bowl', 200, 178, 1.5, 42, 0.5, 4, 32, 150),
('pk-dahi-bhallay', 'Dahi bhallay', 'دہی بھلے', 'Street food & snacks', '1 plate', 200, 252, 9, 36, 8, 4, 10, 500),
('pk-gol-gappay', 'Gol gappay', 'گول گپے', 'Street food & snacks', '6 pieces', 120, 208, 4, 30, 8, 2, 4, 400),
('pk-papri-chaat', 'Papri chaat', 'پاپڑی چاٹ', 'Street food & snacks', '1 plate', 200, 300, 8, 40, 12, 3, 8, 550),
('pk-halwa-puri-full-plate', 'Halwa puri (full plate)', 'حلوہ پوری', 'Street food & snacks', '2 puri + halwa + cholay', 400, 944, 18, 110, 48, 9, 30, 900),
('pk-nimko', 'Nimko', 'نمکو', 'Street food & snacks', '1 handful', 30, 170, 5, 15, 10, 2, 1, 250),
('pk-chips-crisps', 'Chips (crisps)', 'چپس', 'Street food & snacks', '1 small pack', 30, 162, 2, 16, 10, 1, 0.3, 170),
('pk-biscuits-plain', 'Biscuits (plain)', 'بسکٹ', 'Street food & snacks', '4 biscuits', 30, 132, 2, 22, 4, 0.5, 7, 100),
('pk-cake-rusk', 'Cake rusk', 'کیک رس', 'Street food & snacks', '2 pieces', 40, 179, 3, 26, 7, 0.5, 10, 90),
('pk-gulab-jamun', 'Gulab jamun', 'گلاب جامن', 'Sweets & desserts', '1 piece', 40, 150, 2, 22, 6, 0, 18, 20),
('pk-jalebi', 'Jalebi', 'جلیبی', 'Sweets & desserts', '100 g', 100, 383, 2, 60, 15, 0.5, 45, 30),
('pk-rasmalai', 'Rasmalai', 'رس ملائی', 'Sweets & desserts', '1 piece', 80, 163, 5, 20, 7, 0, 18, 40),
('pk-kheer', 'Kheer', 'کھیر', 'Sweets & desserts', '1 bowl', 150, 215, 6, 32, 7, 0.5, 22, 80),
('pk-firni', 'Firni', 'فیرنی', 'Sweets & desserts', '1 bowl', 120, 165, 4, 26, 5, 0.3, 18, 60),
('pk-gajar-halwa', 'Gajar halwa', 'گاجر کا حلوہ', 'Sweets & desserts', '1 bowl', 120, 282, 5, 34, 14, 2, 28, 70),
('pk-suji-halwa', 'Suji halwa', 'سوجی کا حلوہ', 'Sweets & desserts', '1 serving', 100, 298, 3, 40, 14, 1, 22, 20),
('pk-barfi', 'Barfi', 'برفی', 'Sweets & desserts', '1 piece', 30, 125, 3, 17, 5, 0, 15, 20),
('pk-laddu', 'Laddu', 'لڈو', 'Sweets & desserts', '1 laddu', 40, 176, 2, 24, 8, 0.5, 18, 15),
('pk-sheer-khurma', 'Sheer khurma', 'شیر خرمہ', 'Sweets & desserts', '1 bowl', 200, 322, 9, 40, 14, 1, 30, 100),
('pk-falooda', 'Falooda', 'فالودہ', 'Sweets & desserts', '1 glass', 300, 400, 8, 65, 12, 1, 50, 120),
('pk-kulfi', 'Kulfi', 'قلفی', 'Sweets & desserts', '1 kulfi', 70, 168, 4, 20, 8, 0, 17, 50),
('pk-ice-cream', 'Ice cream', 'آئس کریم', 'Sweets & desserts', '1 scoop', 65, 137, 2.5, 16, 7, 0.5, 14, 50),
('pk-custard', 'Custard', 'کسٹرڈ', 'Sweets & desserts', '1 bowl', 150, 161, 5, 24, 5, 0, 18, 90),
('pk-nan-khatai', 'Nan khatai', 'نان خطائی', 'Sweets & desserts', '1 piece', 25, 125, 1.5, 14, 7, 0.3, 6, 30),
('pk-chocolate-bar-small', 'Chocolate bar (small)', 'چاکلیٹ', 'Sweets & desserts', '1 bar', 40, 216, 3, 24, 12, 1, 22, 30),
('pk-boiled-egg', 'Boiled egg', 'ابلا انڈا', 'Eggs & dairy', '1 egg', 50, 75, 6.3, 0.6, 5.3, 0, 0.6, 62),
('pk-fried-egg', 'Fried egg', 'فرائی انڈا', 'Eggs & dairy', '1 egg', 50, 95, 6.3, 0.6, 7.5, 0, 0.4, 95),
('pk-egg-white', 'Egg white', 'انڈے کی سفیدی', 'Eggs & dairy', '1 egg white', 33, 15, 3.6, 0.2, 0, 0, 0.2, 55),
('pk-omelette-2-eggs', 'Omelette (2 eggs)', 'آملیٹ', 'Eggs & dairy', '2-egg omelette', 120, 199, 13, 3, 15, 0.5, 1.5, 350),
('pk-anda-bhurji', 'Anda bhurji', 'انڈا بھرجی', 'Eggs & dairy', '2 eggs', 130, 212, 13, 4, 16, 1, 2, 350),
('pk-milk-full-cream', 'Milk (full cream)', 'دودھ', 'Eggs & dairy', '1 glass (250 ml)', 250, 156, 8, 12, 8.5, 0, 12, 105),
('pk-milk-skimmed-low-fat', 'Milk (skimmed / low fat)', 'کم چکنائی دودھ', 'Eggs & dairy', '1 glass (250 ml)', 250, 88, 8.5, 12.5, 0.5, 0, 12.5, 105),
('pk-dahi-yogurt', 'Dahi (yogurt)', 'دہی', 'Eggs & dairy', '1 cup', 200, 127, 7, 9, 7, 0, 9, 90),
('pk-greek-yogurt', 'Greek yogurt', 'گریک یوگرٹ', 'Eggs & dairy', '150 g', 150, 89, 15, 6, 0.6, 0, 5, 55),
('pk-raita', 'Raita', 'رائتہ', 'Eggs & dairy', '1 bowl', 150, 97, 5, 8, 5, 0.5, 6, 250),
('pk-paneer', 'Paneer', 'پنیر', 'Eggs & dairy', '100 g', 100, 264, 18, 3, 20, 0, 2, 20),
('pk-cheese-slice', 'Cheese slice', 'چیز سلائس', 'Eggs & dairy', '1 slice', 20, 70, 4, 1, 5.5, 0, 0.5, 250),
('pk-oats-porridge-with-milk', 'Oats porridge with milk', 'دلیہ', 'Eggs & dairy', '1 bowl', 240, 277, 13, 36, 9, 4, 10, 120),
('pk-cornflakes-with-milk', 'Cornflakes with milk', 'کارن فلیکس', 'Eggs & dairy', '1 bowl', 230, 217, 8, 35, 5, 1, 13, 300),
('pk-doodh-patti-chai-with-sugar', 'Doodh patti chai (with sugar)', 'دودھ پتی چائے', 'Drinks', '1 cup', 200, 100, 3, 14, 3.5, 0, 13, 50),
('pk-chai-no-sugar', 'Chai (no sugar)', 'چائے بغیر چینی', 'Drinks', '1 cup', 200, 68, 3, 6, 3.5, 0, 6, 50),
('pk-green-tea-qehwa', 'Green tea / qehwa', 'سبز چائے / قہوہ', 'Drinks', '1 cup', 240, 2, 0, 0.5, 0, 0, 0, 2),
('pk-coffee-with-milk-sugar', 'Coffee with milk & sugar', 'کافی', 'Drinks', '1 cup', 200, 87, 3, 12, 3, 0, 11, 50),
('pk-black-coffee', 'Black coffee', 'بلیک کافی', 'Drinks', '1 cup', 240, 1, 0.3, 0, 0, 0, 0, 5),
('pk-lassi-sweet', 'Lassi (sweet)', 'میٹھی لسی', 'Drinks', '1 glass', 300, 268, 9, 40, 8, 0, 36, 130),
('pk-lassi-salty', 'Lassi (salty)', 'نمکین لسی', 'Drinks', '1 glass', 300, 156, 9, 12, 8, 0, 12, 450),
('pk-soft-drink-regular', 'Soft drink (regular)', 'کولڈ ڈرنک', 'Drinks', '1 can (330 ml)', 330, 140, 0, 35, 0, 0, 35, 15),
('pk-soft-drink-diet', 'Soft drink (diet)', 'ڈائٹ ڈرنک', 'Drinks', '1 can (330 ml)', 330, 1, 0, 0.3, 0, 0, 0, 40),
('pk-orange-juice-fresh', 'Orange juice (fresh)', 'مالٹے کا جوس', 'Drinks', '1 glass (250 ml)', 250, 115, 1.7, 26, 0.5, 0.5, 21, 2),
('pk-mango-shake', 'Mango shake', 'مینگو شیک', 'Drinks', '1 glass', 300, 324, 8, 55, 8, 2, 48, 120),
('pk-banana-shake', 'Banana shake', 'کیلے کا شیک', 'Drinks', '1 glass', 300, 308, 9, 50, 8, 3, 38, 120),
('pk-sugarcane-juice', 'Sugarcane juice', 'گنے کا رس', 'Drinks', '1 glass (250 ml)', 250, 200, 0, 50, 0, 0, 48, 20),
('pk-rooh-afza-with-milk', 'Rooh Afza with milk', 'روح افزا دودھ', 'Drinks', '1 glass', 250, 244, 8, 35, 8, 0, 33, 105),
('pk-sharbat-rooh-afza-in-water', 'Sharbat (Rooh Afza in water)', 'شربت', 'Drinks', '1 glass', 250, 100, 0, 25, 0, 0, 25, 10),
('pk-coconut-water', 'Coconut water', 'ناریل پانی', 'Drinks', '1 glass (250 ml)', 250, 47, 1.7, 9, 0.5, 2.5, 6, 250),
('pk-banana', 'Banana', 'کیلا', 'Fruits', '1 medium', 118, 117, 1.3, 27, 0.4, 3, 14, 1),
('pk-apple', 'Apple', 'سیب', 'Fruits', '1 medium', 180, 105, 0.5, 25, 0.3, 4.4, 19, 2),
('pk-mango', 'Mango', 'آم', 'Fruits', '1 medium', 200, 134, 1.6, 30, 0.8, 3.2, 27, 2),
('pk-kinnow-orange', 'Kinnow / orange', 'کینو / مالٹا', 'Fruits', '1 fruit', 130, 67, 1.2, 15, 0.2, 2.5, 12, 0),
('pk-guava-amrood', 'Guava (amrood)', 'امرود', 'Fruits', '1 fruit', 100, 75, 2.6, 14, 1, 5.4, 9, 2),
('pk-dates-khajoor', 'Dates (khajoor)', 'کھجور', 'Fruits', '3 dates', 24, 74, 0.6, 18, 0, 1.6, 16, 0),
('pk-watermelon', 'Watermelon', 'تربوز', 'Fruits', '1 cup', 150, 51, 0.9, 11.5, 0.2, 0.6, 9.4, 2),
('pk-melon-kharbooza', 'Melon (kharbooza)', 'خربوزہ', 'Fruits', '1 cup', 160, 60, 1.3, 13, 0.3, 1.4, 12, 25),
('pk-grapes', 'Grapes', 'انگور', 'Fruits', '1 cup', 150, 115, 1, 27, 0.3, 1.4, 23, 3),
('pk-pomegranate-anar', 'Pomegranate (anar)', 'انار', 'Fruits', '1/2 fruit', 140, 128, 2.3, 26, 1.6, 5.6, 19, 4),
('pk-papaya', 'Papaya', 'پپیتا', 'Fruits', '1 cup', 145, 70, 0.7, 16, 0.4, 2.5, 11, 12),
('pk-strawberries', 'Strawberries', 'اسٹرابیری', 'Fruits', '1 cup', 150, 54, 1, 11.5, 0.5, 3, 7, 2),
('pk-peach-aaru', 'Peach (aaru)', 'آڑو', 'Fruits', '1 fruit', 150, 65, 1.4, 14, 0.4, 2.3, 12, 0),
('pk-chikoo', 'Chikoo', 'چیکو', 'Fruits', '1 fruit', 100, 92, 0.4, 20, 1.1, 5.3, 14, 12),
('pk-almonds-badam', 'Almonds (badam)', 'بادام', 'Nuts & seeds', '10 almonds', 12, 74, 2.5, 2.6, 6, 1.5, 0.5, 0),
('pk-walnuts-akhrot', 'Walnuts (akhrot)', 'اخروٹ', 'Nuts & seeds', '5 halves', 10, 70, 1.5, 1.4, 6.5, 0.7, 0.3, 0),
('pk-peanuts-mong-phali', 'Peanuts (mong phali)', 'مونگ پھلی', 'Nuts & seeds', '1 handful', 30, 180, 7.5, 4.8, 14.5, 2.5, 1.2, 5),
('pk-peanut-butter', 'Peanut butter', 'پینٹ بٹر', 'Nuts & seeds', '1 tablespoon', 16, 101, 4, 3.2, 8, 1, 1.5, 70),
('pk-pistachios-pista', 'Pistachios (pista)', 'پستہ', 'Nuts & seeds', '20 pistachios', 16, 95, 3.2, 4.4, 7.2, 1.6, 1.2, 0),
('pk-cashews-kaju', 'Cashews (kaju)', 'کاجو', 'Nuts & seeds', '10 cashews', 16, 94, 2.9, 4.8, 7, 0.5, 1, 2),
('pk-raisins-kishmish', 'Raisins (kishmish)', 'کشمش', 'Nuts & seeds', '1 tablespoon', 10, 33, 0.3, 8, 0, 0.4, 6, 1),
('pk-chia-seeds', 'Chia seeds', 'چیا سیڈز', 'Nuts & seeds', '1 tablespoon', 12, 61, 2, 5, 3.7, 4, 0, 2),
('pk-whey-protein-in-water', 'Whey protein (in water)', 'وے پروٹین', 'Gym & protein', '1 scoop (30 g)', 30, 122, 24, 3, 1.5, 0, 2, 100),
('pk-whey-protein-with-milk', 'Whey protein with milk', 'وے پروٹین دودھ کے ساتھ', 'Gym & protein', '1 scoop + 250 ml milk', 280, 278, 32, 15, 10, 0, 14, 200),
('pk-mass-gainer', 'Mass gainer', 'ماس گینر', 'Gym & protein', '1 scoop (75 g)', 75, 298, 15, 55, 2, 1, 10, 150),
('pk-oats-dry', 'Oats (dry)', 'جو', 'Gym & protein', '40 g', 40, 153, 5, 27, 2.8, 4, 0.4, 2),
('pk-protein-bar', 'Protein bar', 'پروٹین بار', 'Gym & protein', '1 bar', 60, 231, 20, 22, 7, 3, 5, 150),
('pk-cooking-oil', 'Cooking oil', 'تیل', 'Oils, spreads & extras', '1 tablespoon', 14, 126, 0, 0, 14, 0, 0, 0),
('pk-ghee', 'Ghee', 'گھی', 'Oils, spreads & extras', '1 tablespoon', 14, 126, 0, 0, 14, 0, 0, 0),
('pk-butter', 'Butter', 'مکھن', 'Oils, spreads & extras', '1 tablespoon', 14, 104, 0.1, 0, 11.5, 0, 0, 90),
('pk-cream-malai', 'Cream (malai)', 'ملائی', 'Oils, spreads & extras', '1 tablespoon', 15, 52, 0.3, 0.4, 5.5, 0, 0.4, 5),
('pk-sugar', 'Sugar', 'چینی', 'Oils, spreads & extras', '1 teaspoon', 4, 16, 0, 4, 0, 0, 4, 0),
('pk-honey', 'Honey', 'شہد', 'Oils, spreads & extras', '1 tablespoon', 21, 68, 0, 17, 0, 0, 17, 1),
('pk-jam', 'Jam', 'جام', 'Oils, spreads & extras', '1 tablespoon', 20, 52, 0, 13, 0, 0.2, 10, 6),
('pk-ketchup', 'Ketchup', 'کیچپ', 'Oils, spreads & extras', '1 tablespoon', 17, 21, 0.2, 5, 0, 0, 4, 150),
('pk-mayonnaise', 'Mayonnaise', 'میونیز', 'Oils, spreads & extras', '1 tablespoon', 14, 91, 0.1, 0.1, 10, 0, 0.1, 90),
('pk-imli-chutney', 'Imli chutney', 'املی کی چٹنی', 'Oils, spreads & extras', '1 tablespoon', 20, 36, 0.1, 9, 0, 0.3, 8, 60),
('pk-green-chutney', 'Green chutney', 'ہری چٹنی', 'Oils, spreads & extras', '1 tablespoon', 15, 9, 0.4, 1.5, 0.2, 0.5, 0.5, 100),
('pk-achar-pickle', 'Achar (pickle)', 'اچار', 'Oils, spreads & extras', '1 tablespoon', 15, 50, 0.2, 1, 5, 0.5, 0.2, 400)
on conflict (code) do update set name = excluded.name, name_ur = excluded.name_ur, category = excluded.category, serving = excluded.serving,
  grams = excluded.grams, kcal = excluded.kcal, protein = excluded.protein, carbs = excluded.carbs, fat = excluded.fat,
  fiber = excluded.fiber, sugar = excluded.sugar, sodium_mg = excluded.sodium_mg, active = true;

notify pgrst, 'reload schema';


-- ===== 055_workout_log.sql =====
-- 055: Exercise library + workout log in the member app (a Giants Plus extra)
--   • Every exercise gets up to three key points and a way it's logged:
--       kg    = weight in kilos (dumbbells, barbells)
--       plate = the pin number on a machine's weight stack
--       body  = reps only (push-ups, planks …)
--       time  = minutes (treadmill, bike …)
--     The administrator or a manager can change both for this gym (Workout Plans → Exercises).
--   • Members log sets (kg or plate × reps), see last time's numbers and their best lifts.
--     They reach the log only through the functions below.
--   • Giants Plus gets a new extra: 'lifts' (the workout log & best lifts).
-- Run after 054. Safe to run more than once.

/* ---------------- exercises: key points and how they're logged ---------------- */
alter table public.exercises add column if not exists cues text[] not null default '{}';
alter table public.exercises add column if not exists load_type text;
do $$ begin
  alter table public.exercises add constraint exercises_load_type check (load_type is null or load_type in ('kg', 'plate', 'body', 'time'));
exception when duplicate_object then null; end $$;

-- this gym's own key points / logging for an exercise (the shared list is the same for every gym)
create table if not exists public.exercise_notes (
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  cues        text[] not null default '{}',
  load_type   text check (load_type is null or load_type in ('kg', 'plate', 'body', 'time')),
  updated_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (gym_id, exercise_id)
);
alter table public.exercise_notes enable row level security;
drop policy if exists exn_read on public.exercise_notes;
create policy exn_read on public.exercise_notes for select to authenticated using (gym_id = public.my_gym_id());
grant select on public.exercise_notes to authenticated;
grant all on public.exercise_notes to service_role;

-- how an exercise is logged when nobody has chosen: machines and cables by plate number,
-- cardio by minutes, bodyweight and bands by reps, everything else in kilos
create or replace function public.ex_default_load(p_equipment text, p_category text) returns text
language sql immutable as $$
  select case
    when lower(coalesce(p_category, '')) = 'cardio' then 'time'
    when lower(coalesce(p_equipment, '')) in ('machine', 'cable') then 'plate'
    when lower(coalesce(p_equipment, '')) in ('bodyweight', 'band', 'bench', 'ropes') then 'body'
    else 'kg' end
$$;

create or replace function public.exercise_note_save(p_exercise uuid, p_cues text[], p_load text) returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); c text[];
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if not exists (select 1 from exercises where id = p_exercise and (gym_id is null or gym_id = g)) then raise exception 'Exercise not found'; end if;
  if p_load is not null and p_load not in ('kg', 'plate', 'body', 'time') then raise exception 'Choose how it is logged'; end if;
  select coalesce(array_agg(left(trim(x), 80) order by o), '{}') into c
    from unnest(coalesce(p_cues, '{}')) with ordinality u(x, o) where trim(x) <> '' and o <= 3;
  insert into exercise_notes (gym_id, exercise_id, cues, load_type, updated_by, updated_at)
  values (g, p_exercise, c, p_load, auth.uid(), now())
  on conflict (gym_id, exercise_id) do update set cues = excluded.cues, load_type = excluded.load_type, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.exercise_note_save(uuid, text[], text) from public, anon;
grant execute on function public.exercise_note_save(uuid, text[], text) to authenticated;

/* ---------------- workout log: plate numbers and minutes ---------------- */
alter table public.workout_logs add column if not exists plate   int;
alter table public.workout_logs add column if not exists minutes numeric(5,1);
do $$ begin
  alter table public.workout_logs add constraint workout_logs_values check (
    (reps is null or reps between 0 and 300) and (weight_kg is null or weight_kg between 0 and 500)
    and (plate is null or plate between 1 and 40) and (minutes is null or minutes between 0 and 600));
exception when duplicate_object then null; end $$;
create index if not exists workout_logs_member_ex on public.workout_logs (member_id, exercise_id, logged_on);

/* ---------------- Giants Plus: the workout log is one of the extras ---------------- */
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)),
       next as (select max(end_date) as until from member_plus where member_id = p_member)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today),
    'free_until', nullif(cfg.c->>'free_until', ''),
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'on', (coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today))
          or coalesce(paid.until >= cfg.today, false))
  from cfg, paid, next
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true),
    'nutrition', coalesce((p->>'nutrition')::boolean, true),
    'lifts', coalesce((p->>'lifts')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

/* ---------------- member app ---------------- */
-- The exercise library (everyone) and, with Giants Plus, the member's own log for the last year
create or replace function public.member_lifts() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; t date; ok boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  t := (select (now() at time zone timezone)::date from gyms where id = m.gym_id);
  ok := plus_allows(m.id, 'lifts');
  return jsonb_build_object(
    'on', ok, 'today', t,
    'lib', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', e.id, 'name', e.name, 'muscle', e.muscle_group, 'equipment', e.equipment, 'category', e.category,
              'load', coalesce(n.load_type, e.load_type, ex_default_load(e.equipment, e.category)),
              'cues', case when n.exercise_id is not null then to_jsonb(n.cues) else to_jsonb(e.cues) end,
              'video', exists (select 1 from member_videos v where v.exercise_id = e.id and v.gym_id = m.gym_id and v.status = 'live'
                                 and (v.section is null or m.section is null or v.section = m.section) and (v.audience = 'all' or m.pt_active)))
            order by e.name), '[]'::jsonb)
            from exercises e left join exercise_notes n on n.exercise_id = e.id and n.gym_id = m.gym_id
           where (e.gym_id is null or e.gym_id = m.gym_id) and e.active),
    'logs', case when ok then (select coalesce(jsonb_agg(jsonb_build_object(
              'e', l.exercise_id, 'd', l.logged_on, 's', l.set_number, 'kg', l.weight_kg, 'p', l.plate, 'r', l.reps, 'min', l.minutes)
            order by l.logged_on, l.exercise_id, l.set_number), '[]'::jsonb)
            from workout_logs l where l.member_id = m.id and l.logged_on >= t - 365) else '[]'::jsonb end);
end $$;
revoke all on function public.member_lifts() from public, anon;
grant execute on function public.member_lifts() to authenticated;

-- Save the member's sets for one exercise on one day (replaces that day's sets).
-- p_sets: [{"kg": 12.5, "r": 10}] or [{"p": 7, "r": 12}] or [{"r": 15}] or [{"min": 20}]; an empty list removes them.
-- Returns whether it's a new best.
create or replace function public.member_lift_save(p_exercise uuid, p_day date, p_sets jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; t date; e exercises; ld text; prev numeric; best numeric; s jsonb; i int := 0;
  v_kg numeric; v_p int; v_r int; v_min numeric;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'lifts') then raise exception 'The workout log is part of Giants Plus' using errcode = '42501'; end if;
  t := (select (now() at time zone timezone)::date from gyms where id = m.gym_id);
  if p_day is null or p_day > t or p_day < t - 7 then raise exception 'You can log today or the last 7 days'; end if;
  select * into e from exercises where id = p_exercise and (gym_id is null or gym_id = m.gym_id);
  if not found then raise exception 'Exercise not found'; end if;
  if jsonb_typeof(coalesce(p_sets, '[]')) <> 'array' or jsonb_array_length(coalesce(p_sets, '[]')) > 15 then raise exception 'Up to 15 sets'; end if;
  ld := coalesce((select load_type from exercise_notes where gym_id = m.gym_id and exercise_id = e.id), e.load_type, ex_default_load(e.equipment, e.category));

  select case ld when 'plate' then max(plate) when 'kg' then max(weight_kg) when 'time' then max(minutes) else max(reps) end into prev
    from workout_logs where member_id = m.id and exercise_id = e.id and logged_on <> p_day;

  delete from workout_logs where member_id = m.id and exercise_id = e.id and logged_on = p_day;
  for s in select * from jsonb_array_elements(coalesce(p_sets, '[]')) loop
    i := i + 1;
    v_kg := nullif(s->>'kg', '')::numeric; v_p := nullif(s->>'p', '')::int; v_r := nullif(s->>'r', '')::int; v_min := nullif(s->>'min', '')::numeric;
    if ld = 'kg' and (v_kg is null or v_kg < 0 or v_kg > 500) then raise exception 'Set %: write the weight in kilos (0 to 500)', i; end if;
    if ld = 'plate' and (v_p is null or v_p < 1 or v_p > 40) then raise exception 'Set %: write the plate number (1 to 40)', i; end if;
    if ld = 'time' and (v_min is null or v_min <= 0 or v_min > 600) then raise exception 'Set %: write the minutes', i; end if;
    if ld <> 'time' and (v_r is null or v_r < 1 or v_r > 300) then raise exception 'Set %: write the reps', i; end if;
    insert into workout_logs (gym_id, member_id, exercise_id, logged_on, set_number, reps, weight_kg, plate, minutes)
    values (m.gym_id, m.id, e.id, p_day, i,
            case when ld <> 'time' then v_r end, case when ld = 'kg' then v_kg end, case when ld = 'plate' then v_p end, case when ld = 'time' then v_min end);
  end loop;

  select case ld when 'plate' then max(plate) when 'kg' then max(weight_kg) when 'time' then max(minutes) else max(reps) end into best
    from workout_logs where member_id = m.id and exercise_id = e.id and logged_on = p_day;
  return jsonb_build_object('pr', best is not null and prev is not null and best > prev, 'first', prev is null and best is not null,
                            'best', best, 'prev', prev, 'load', ld);
end $$;
revoke all on function public.member_lift_save(uuid, date, jsonb) from public, anon;
grant execute on function public.member_lift_save(uuid, date, jsonb) to authenticated;

/* ---------------- key points for the exercises in our videos ---------------- */
update public.exercises set cues = v.c::text[] from (values
  ('Dumbbell bench press',    '{"Feet flat, hips down","Elbows about 45° from your body","Lower for 3, pause, press for 2"}'),
  ('Cable fly',               '{"One foot forward, slight lean","Soft, fixed bend in the elbows","Squeeze for 1 second, open slowly"}'),
  ('Lat pulldown',            '{"Thighs tucked under the pad","Pull the bar to your upper chest","Don’t lean back or swing"}'),
  ('Seated cable row',        '{"Chest up, back flat","Elbows back, close to your body","Let the weight back slowly"}'),
  ('Dumbbell curl',           '{"Elbows pinned to your sides","No swinging","Lower slowly, straighten fully"}'),
  ('Triceps pushdown',        '{"Elbows tucked in","Straighten and squeeze at the bottom","Don’t lean on the bar"}'),
  ('Dumbbell shoulder press', '{"Back on the pad","Press up and slightly in","Lower to about chin level"}')
) as v(n, c)
where exercises.gym_id is null and lower(exercises.name) = lower(v.n) and exercises.cues = '{}';


-- ===== 056_day_pass_types.sql =====
-- 056: More than one day pass price (Regular, Student, With trainer …)
--   • The administrator or a manager adds day pass types in Plans & Fees → Day pass,
--     each with a price and the section it's for (Gents, Ladies or both).
--   • Receptionists pick the type in the Day pass window; the price fills in and the
--     type shows on the receipt and in Payments → Other income.
-- Run after 033. Safe to run more than once.

alter table public.gyms add column if not exists day_pass_types jsonb not null default '[]'::jsonb;
do $$ begin
  alter table public.gyms add constraint gyms_day_pass_types check (jsonb_typeof(day_pass_types) = 'array' and jsonb_array_length(day_pass_types) <= 20);
exception when duplicate_object then null; end $$;

-- managers may change the day pass types too (like the day pass prices)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'section_hours', 'admission_fee', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies', 'day_pass_types'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;


-- ===== 057_renewal_receipt_no.sql =====
-- 057: The gym receipt number from a renewal is saved
--   Before: after a member's first 30 minutes, only the administrator could change the
--   gym receipt no. on a member (023/025), so when a receptionist or manager renewed a
--   member and typed the new paper receipt number, it was quietly not saved and the
--   Members list kept showing the old number.
--   Now:
--     • set_paper_receipt() saves the new number (and its date) on the member for whoever
--       may take that member's payments — the receipt from the latest renewal shows.
--     • Each payment also keeps its own gym receipt no., so older receipts stay on record.
--   Other details stay locked as before.
-- Run after 025. Safe to run more than once.

alter table public.payments add column if not exists paper_receipt_no text;
drop function if exists public.set_paper_receipt(uuid, text, date, uuid);

create or replace function public.lock_member_edits() returns trigger
language plpgsql security definer set search_path = public as $$
declare locked text[] := array['full_name', 'phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'notes',
                               'father_name', 'cnic', 'address', 'paper_receipt_no', 'paper_receipt_date', 'join_date', 'member_code'];
        fillable text[] := array['phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'father_name', 'cnic', 'address'];
        k text; o text; n text;
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  foreach k in array locked loop
    o := nullif(trim(to_jsonb(old) ->> k), ''); n := nullif(trim(to_jsonb(new) ->> k), '');
    if n is distinct from o then
      -- a new gym receipt from a renewal or payment (only through set_paper_receipt below)
      if k in ('paper_receipt_no', 'paper_receipt_date') and current_setting('gg.paper_receipt', true) = '1' then continue; end if;
      -- one-word name -> full name
      if k = 'full_name' and is_staff() and o is not null and o !~ '\s' and n ~ '\S+\s+\S+' then continue; end if;
      -- empty -> filled in
      if k = any(fillable) and is_staff() and o is null and n is not null then continue; end if;
      raise exception 'Only the administrator can change a member''s details after registering';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists members_lock_edits on public.members;
create trigger members_lock_edits before update on public.members for each row execute function public.lock_member_edits();

-- Save the gym receipt no. from the paper receipt of a renewal / payment.
-- p_date: the receipt's date (today when left out). p_app_receipt: the app receipt no. of the payment it belongs to.
create or replace function public.set_paper_receipt(p_member uuid, p_no text, p_date date default null, p_app_receipt bigint default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; d date;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'You can''t take payments for this member' using errcode = '42501'; end if;
  if nullif(trim(p_no), '') is null then raise exception 'Enter the gym receipt no.'; end if;
  d := coalesce(p_date, (select (now() at time zone timezone)::date from gyms where id = m.gym_id));
  perform set_config('gg.paper_receipt', '1', true);
  update members set paper_receipt_no = left(trim(p_no), 20), paper_receipt_date = d where id = m.id;
  perform set_config('gg.paper_receipt', '0', true);
  if p_app_receipt is not null then
    update payments set paper_receipt_no = left(trim(p_no), 20) where receipt_no = p_app_receipt and member_id = m.id;
  end if;
end $$;
revoke all on function public.set_paper_receipt(uuid, text, date, bigint) from public, anon;
grant execute on function public.set_paper_receipt(uuid, text, date, bigint) to authenticated;


-- ===== 058_other_discount.sql =====
-- 058: Receptionists can give any discount ("Other"), and you hear about it
--   • Before: receptionists could only give Rs 100, 200 or 300 off.
--   • Now they can also choose Other and type an amount (up to the fee).
--   • Any discount other than Rs 100, 200 or 300 given by a receptionist (or a trainer)
--     sends a notification to the administrator and the manager:
--     "Rs 700 discount · Ali Raza · Monthly (Rs 3,000) · given by Ahmed".
--     Switch it on or off, or choose who gets it, in Settings → Notifications ("Other discount given").
-- Run after 014 and 012. Safe to run more than once.

create or replace function public.check_discount(p_discount numeric, p_price numeric) returns numeric
language plpgsql stable set search_path = public as $$
declare d numeric := coalesce(p_discount, 0);
begin
  if d < 0 then raise exception 'The discount can''t be negative'; end if;
  if d > p_price then raise exception 'The discount is more than the fee'; end if;
  return d;
end $$;

insert into public.notification_kinds (kind, default_roles, personal)
values ('discount_other', '{owner,manager}', false)
on conflict (kind) do nothing;

create or replace function public.notify_discount() returns trigger
language plpgsql security definer set search_path = public as $$
declare who staff; m members; pl plans;
begin
  if coalesce(new.discount, 0) <= 0 or new.discount in (100, 200, 300) then return new; end if;
  select * into who from staff where id = new.created_by;
  if not found or who.role in ('owner', 'manager') then return new; end if;
  select * into m from members where id = new.member_id;
  select * into pl from plans where id = new.plan_id;
  perform notify(new.gym_id, 'discount_other',
    format('Rs %s discount given', to_char(new.discount, 'FM999,999,990')),
    format('%s · %s (Rs %s) · given by %s', coalesce(m.full_name, 'Member'), coalesce(pl.name, 'plan'),
           to_char(new.price + new.discount, 'FM999,999,990'), coalesce(who.full_name, 'staff')),
    'member:' || new.member_id, 'disc:' || new.id, null, m.section::text);
  return new;
end $$;
drop trigger if exists subscriptions_notify_discount on public.subscriptions;
create trigger subscriptions_notify_discount after insert on public.subscriptions
  for each row execute function public.notify_discount();


-- ===== 059_bio_sync_now.sql =====
-- 059: "Sync now" for the fingerprint machine, from the app
--   • The administrator or a manager taps Sync now (Settings → Biometric).
--   • The laptop program (GiantsGymSync 1.6) checks every 15 seconds whether a sync was asked for;
--     it then reads the machine straight away: new punches come in, and staff names, roles and
--     switched-off fingerprints go out. The app shows the result.
--   • The app also shows when the laptop program last checked in, so you can tell it's running.
-- Run after 051. Safe to run more than once.

alter table public.bio_devices add column if not exists last_poll   timestamptz;
alter table public.bio_devices add column if not exists sync_req    timestamptz;
alter table public.bio_devices add column if not exists sync_req_by uuid;
alter table public.bio_devices add column if not exists sync_done   timestamptz;
alter table public.bio_devices add column if not exists sync_result jsonb;

-- The administrator / a manager asks for a sync (all of this gym's machines, or one)
create or replace function public.bio_sync_now(p_device uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  update bio_devices set sync_req = now(), sync_req_by = auth.uid()
   where gym_id = my_gym_id() and (p_device is null or id = p_device);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.bio_sync_now(uuid) from public, anon;
grant execute on function public.bio_sync_now(uuid) to authenticated;

-- The laptop program: "anything to do?" (called every 15 seconds with the sync key)
create or replace function public.bio_poll(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not connected (Settings > Biometric)'; end if;
  update bio_devices set last_poll = now() where id = dev.id;
  return jsonb_build_object('sync', dev.sync_req is not null and (dev.sync_done is null or dev.sync_req > dev.sync_done));
end $$;
revoke all on function public.bio_poll(text) from public;
grant execute on function public.bio_poll(text) to anon, authenticated;

-- The laptop program: "done", with what happened
create or replace function public.bio_sync_done(p_key text, p_result jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not connected (Settings > Biometric)'; end if;
  update bio_devices set sync_done = now(), sync_result = coalesce(p_result, '{}'::jsonb), last_poll = now() where id = dev.id;
end $$;
revoke all on function public.bio_sync_done(text, jsonb) from public;
grant execute on function public.bio_sync_done(text, jsonb) to anon, authenticated;


-- ===== 060_desk_name_fix.sql =====
-- 060: Receptionists and managers can correct a member's name
--   • Before: after the first 30 minutes only the administrator could change a name
--     (receptionists could only turn a one-word name into a full name).
--   • Now a receptionist (for their own section) or a manager can correct the spelling of a name
--     with member_fix_name(). Other details stay locked as before.
--   • The administrator is told every time: "Name corrected: Muhamad Ali → Muhammad Ali · by Ahmed"
--     (Settings → Notifications → "Member name corrected").
-- Run after 057. Safe to run more than once.

insert into public.notification_kinds (kind, default_roles, personal)
values ('name_fixed', '{owner}', false)
on conflict (kind) do nothing;

create or replace function public.lock_member_edits() returns trigger
language plpgsql security definer set search_path = public as $$
declare locked text[] := array['full_name', 'phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'notes',
                               'father_name', 'cnic', 'address', 'paper_receipt_no', 'paper_receipt_date', 'join_date', 'member_code'];
        fillable text[] := array['phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'father_name', 'cnic', 'address'];
        k text; o text; n text;
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  foreach k in array locked loop
    o := nullif(trim(to_jsonb(old) ->> k), ''); n := nullif(trim(to_jsonb(new) ->> k), '');
    if n is distinct from o then
      -- a new gym receipt from a renewal or payment (only through set_paper_receipt, 057)
      if k in ('paper_receipt_no', 'paper_receipt_date') and current_setting('gg.paper_receipt', true) = '1' then continue; end if;
      -- a corrected name (only through member_fix_name below)
      if k = 'full_name' and current_setting('gg.name_fix', true) = '1' then continue; end if;
      -- one-word name -> full name
      if k = 'full_name' and is_staff() and o is not null and o !~ '\s' and n ~ '\S+\s+\S+' then continue; end if;
      -- empty -> filled in
      if k = any(fillable) and is_staff() and o is null and n is not null then continue; end if;
      raise exception 'Only the administrator can change a member''s details after registering';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists members_lock_edits on public.members;
create trigger members_lock_edits before update on public.members for each row execute function public.lock_member_edits();

create or replace function public.member_fix_name(p_member uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare m members; v text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); who staff;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'You can''t change this member' using errcode = '42501'; end if;
  if length(v) < 3 or v !~ '[[:alpha:]]' then raise exception 'Write the member''s name'; end if;
  if length(v) > 80 then raise exception 'The name is too long'; end if;
  if v = m.full_name then return v; end if;
  perform set_config('gg.name_fix', '1', true);
  update members set full_name = v where id = m.id;
  perform set_config('gg.name_fix', '0', true);
  if not is_owner() then
    select * into who from staff where id = auth.uid();
    perform notify(m.gym_id, 'name_fixed', 'Member name corrected',
      format('%s → %s · %s · by %s', m.full_name, v, coalesce(m.member_code, ''), coalesce(who.full_name, 'staff')),
      'member:' || m.id, 'name:' || m.id || ':' || md5(v), null, m.section::text);
  end if;
  return v;
end $$;
revoke all on function public.member_fix_name(uuid, text) from public, anon;
grant execute on function public.member_fix_name(uuid, text) to authenticated;


-- ===== 061_bio_fingerprint_park.sql =====
-- 061: Expired members really can't get in, even on machines that ignore "switched off"
--   Some ZKTeco machines keep accepting a fingerprint after the user is switched off.
--   • The app now notices this by itself: if a member the machine reported as switched off still
--     punches in, the gym is moved to the "take the fingerprint off" method.
--   • With that method the laptop (GiantsGymSync 1.7) takes an expired member's fingerprints off
--     the machine and keeps a copy ON THE LAPTOP ONLY (never sent to the app). When they renew,
--     it puts them back: no new scan needed.
--   • You can also choose the method yourself in Settings → Biometric.
--   • Settings → Biometric shows any expired member who is still switched on on the machine.
-- Run after 059. Safe to run more than once.

alter table public.gyms add column if not exists bio_off_method text not null default 'auto';
do $$ begin
  alter table public.gyms add constraint gyms_bio_off_method check (bio_off_method in ('auto', 'mark', 'remove'));
exception when duplicate_object then null; end $$;
alter table public.gyms add column if not exists bio_off_ignored_at timestamptz;

-- the method the laptop should use now
create or replace function public.bio_off_method_now(g uuid) returns text
language sql stable security definer set search_path = public as $$
  select case gy.bio_off_method when 'mark' then 'mark' when 'remove' then 'remove'
              else case when gy.bio_off_ignored_at is not null
                          or exists (select 1 from bio_devices d where d.gym_id = g and jsonb_typeof(d.last_info->'off_ignored') = 'array'
                                       and jsonb_array_length(d.last_info->'off_ignored') > 0)
                        then 'remove' else 'mark' end end
  from gyms gy where gy.id = g
$$;
revoke all on function public.bio_off_method_now(uuid) from public, anon, authenticated;

-- A punch from a member the machine itself reported as switched off (at its previous sync) = the machine ignores it
create or replace function public.bio_watch_off() returns trigger
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  if new.member_id is null or new.device_id is null then return new; end if;
  select * into dev from bio_devices where id = new.device_id;
  if dev.last_seen is null or new.punched_at <= dev.last_seen or jsonb_typeof(dev.last_info->'users') <> 'array' then return new; end if;
  if exists (select 1 from jsonb_array_elements(dev.last_info->'users') u
              where (u->>'id') ~ '^[0-9]{1,9}$' and (u->>'id')::int = new.bio_id and coalesce((u->>'off')::boolean, false)) then
    update gyms set bio_off_ignored_at = now() where id = new.gym_id and bio_off_ignored_at is null;
  end if;
  return new;
end $$;
drop trigger if exists bio_punches_watch_off on public.bio_punches;
create trigger bio_punches_watch_off after insert on public.bio_punches for each row execute function public.bio_watch_off();

-- The staff and member list for the laptop, now with the method to use
create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'off_method', bio_off_method_now(dev.gym_id),
    'users',
      (select coalesce(jsonb_agg(u order by (u->>'id')::int), '[]'::jsonb) from (
         select jsonb_build_object('id', s.bio_id, 'name', s.full_name, 'on', true, 'staff', true)
                || case when s.bio_admin is null then '{}'::jsonb else jsonb_build_object('admin', s.bio_admin) end u
           from staff s
          where s.gym_id = dev.gym_id and s.active and s.bio_id is not null
         union all
         select jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'on', bio_member_valid(m)) from members m
          where m.gym_id = dev.gym_id and bio_member_keep(m)) x),
    'remove',
      (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (
         select s.bio_id i from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
         union select m.bio_id from members m where m.gym_id = dev.gym_id and m.bio_id is not null and not bio_member_keep(m)
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

-- The administrator / a manager chooses the method (auto = switch off, and take the finger off if the machine ignores it)
create or replace function public.bio_set_off_method(p_method text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  if p_method not in ('auto', 'mark', 'remove') then raise exception 'Unknown method'; end if;
  update gyms set bio_off_method = p_method, bio_off_ignored_at = case when p_method = 'auto' then null else bio_off_ignored_at end where id = my_gym_id();
end $$;
revoke all on function public.bio_set_off_method(text) from public, anon;
grant execute on function public.bio_set_off_method(text) to authenticated;

-- For Settings → Biometric: members whose fingerprint should be off, and what the machine last said about them
create or replace function public.bio_off_check() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_boss() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  return jsonb_build_object(
    'method', (select bio_off_method from gyms where id = g),
    'method_now', bio_off_method_now(g),
    'ignored_at', (select bio_off_ignored_at from gyms where id = g),
    'synced_at', d.last_seen,
    'laptop_version', d.last_info->>'app_version',
    'switch_off_setting', d.last_info->'switch_off_setting',
    'expired', (select coalesce(jsonb_agg(jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'code', m.member_code,
                    'state', case when u.v is null then 'missing'
                                  when coalesce((u.v->>'off')::boolean, false) or coalesce((u.v->>'kept')::boolean, false) then 'off'
                                  else 'on' end) order by m.full_name), '[]'::jsonb)
                from members m
                left join lateral (select x v from jsonb_array_elements(coalesce(d.last_info->'users', '[]'::jsonb)) x
                                    where (x->>'id') ~ '^[0-9]{1,9}$' and (x->>'id')::int = m.bio_id limit 1) u on true
               where m.gym_id = g and bio_member_keep(m) and not bio_member_valid(m)));
end $$;
revoke all on function public.bio_off_check() from public, anon;
grant execute on function public.bio_off_check() to authenticated;

-- Fingerprint status for the Members list: a finger kept on the laptop counts as "switched off"
create or replace function public.bio_fp_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_staff() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  if not found then return jsonb_build_object('connected', exists (select 1 from bio_devices where gym_id = g),
                                              'grace', (select bio_grace_days from gyms where id = g)); end if;
  return jsonb_build_object('connected', true, 'synced_at', d.last_seen, 'grace', (select bio_grace_days from gyms where id = g),
    'fp', (select coalesce(jsonb_object_agg(u->>'id', coalesce((u->>'fp')::int, -1)), '{}'::jsonb)
             from jsonb_array_elements(d.last_info->'users') u where (u->>'id') ~ '^[0-9]{1,9}$'),
    'off', (select coalesce(jsonb_agg((u->>'id')::int), '[]'::jsonb)
              from jsonb_array_elements(d.last_info->'users') u
             where (u->>'id') ~ '^[0-9]{1,9}$' and (coalesce((u->>'off')::boolean, false) or coalesce((u->>'kept')::boolean, false))));
end $$;
revoke all on function public.bio_fp_status() from public, anon;
grant execute on function public.bio_fp_status() to authenticated;

notify pgrst, 'reload schema';


-- ===== 062_bio_off_reasons.sql =====
-- 062: Expired members on the machine: who was taken off, and why someone's fingerprint still works.
-- bio_off_check now returns, for each expired member, what the machine reported (fingerprints, admin,
-- switched off, taken off) and the laptop's reason if it could not take the fingerprint off (sync 1.8).
-- Safe to run more than once. Needs 061.

create or replace function public.bio_off_check() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_boss() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  return jsonb_build_object(
    'v', 2,
    'method', (select bio_off_method from gyms where id = g),
    'method_now', bio_off_method_now(g),
    'ignored_at', (select bio_off_ignored_at from gyms where id = g),
    'synced_at', d.last_seen,
    'laptop_version', d.last_info->>'app_version',
    'switch_off_setting', d.last_info->'switch_off_setting',
    'park_error', d.last_info->>'park_error',
    'expired', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', m.bio_id, 'name', m.full_name, 'code', m.member_code, 'section', m.section,
                    'end', (select max(s.end_date) from subscriptions s where s.member_id = m.id and not s.cancelled),
                    'on_machine', u.v is not null,
                    'fp', case when u.v is null then null else (u.v->>'fp')::int end,
                    'admin', coalesce((u.v->>'admin')::boolean, false),
                    'off', coalesce((u.v->>'off')::boolean, false),
                    'kept', coalesce((u.v->>'kept')::boolean, false),
                    'fail', d.last_info->'park_failed'->>(m.bio_id::text),
                    'state', case when u.v is null then 'missing'
                                  when coalesce((u.v->>'off')::boolean, false) or coalesce((u.v->>'kept')::boolean, false) then 'off'
                                  else 'on' end) order by m.full_name), '[]'::jsonb)
                from members m
                left join lateral (select x v from jsonb_array_elements(coalesce(d.last_info->'users', '[]'::jsonb)) x
                                    where (x->>'id') ~ '^[0-9]{1,9}$' and (x->>'id')::int = m.bio_id limit 1) u on true
               where m.gym_id = g and bio_member_keep(m) and not bio_member_valid(m)));
end $$;
revoke all on function public.bio_off_check() from public, anon;
grant execute on function public.bio_off_check() to authenticated;

notify pgrst, 'reload schema';


-- ===== 063_shop.sql =====
-- =====================================================================
-- 063: Shop: gym equipment and other items the gym sells.
--   • Items with a selling price, stock and "running low at".
--   • Selling makes a normal receipt (sales, kind 'shop'): it shows in Payments, the cash
--     drawer and Close my day, and takes the items out of stock.
--   • Receptionists can sell, change the price at the sale (the administrator and manager
--     are told) and add stock when it arrives.
--   • Adding stock with a bill amount also adds the expense ("Stock for sale").
--   • A cancelled (deleted) shop receipt puts the stock back.
--   • Buying cost and profit: administrator and manager only.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

create table if not exists public.shop_items (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  category   text not null default 'equipment' check (category in ('equipment', 'supplement', 'drink', 'apparel', 'accessory', 'other')),
  section    public.gym_section,                         -- null = sold in both
  price      numeric(10,2) not null default 0 check (price >= 0),
  stock      numeric(10,2) not null default 0 check (stock >= 0),
  unit       text not null default 'pcs',
  low_at     numeric(10,2),                              -- warn at or below this
  active     boolean not null default true,
  note       text,
  created_by uuid default auth.uid() references public.staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists shop_items_gym_idx on public.shop_items (gym_id, name);

-- buying cost per unit (latest): administrator / manager only
create table if not exists public.shop_costs (
  item_id    uuid primary key references public.shop_items(id) on delete cascade,
  gym_id     uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  unit_cost  numeric(10,2),
  updated_at timestamptz not null default now()
);

-- every stock change: in (bought), sale, return (sale cancelled), adjust (counted / opening)
create table if not exists public.shop_moves (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  item_id     uuid not null references public.shop_items(id) on delete cascade,
  kind        text not null check (kind in ('in', 'sale', 'return', 'adjust')),
  qty         numeric(10,2) not null,                   -- + into stock, − out of stock
  unit_price  numeric(10,2),                            -- sales: price charged
  list_price  numeric(10,2),                            -- sales: price on the list at the time
  sale_id     uuid references public.sales(id) on delete set null,
  receipt_no  bigint,
  expense_id  uuid references public.expenses(id) on delete set null,
  stock_after numeric(10,2),
  note        text,
  by_staff    uuid default auth.uid() references public.staff(id) on delete set null,
  at          timestamptz not null default now()
);
create index if not exists shop_moves_gym_idx on public.shop_moves (gym_id, at desc);
create index if not exists shop_moves_sale_idx on public.shop_moves (sale_id);

-- cost of each move (for profit): administrator / manager only
create table if not exists public.shop_move_costs (
  move_id   uuid primary key references public.shop_moves(id) on delete cascade,
  gym_id    uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  unit_cost numeric(10,2)
);

-- shop receipts
do $$ begin
  alter table public.sales drop constraint if exists sales_kind_check;
  alter table public.sales add constraint sales_kind_check check (kind in ('personal_training', 'supplement', 'day_pass', 'locker', 'merchandise', 'other', 'member_plus', 'shop'));
end $$;

alter table public.shop_items      enable row level security;
alter table public.shop_costs      enable row level security;
alter table public.shop_moves      enable row level security;
alter table public.shop_move_costs enable row level security;

create or replace function public.shop_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk'))
$$;
grant execute on function public.shop_staff() to authenticated;

drop policy if exists shop_items_read on public.shop_items;   drop policy if exists shop_items_write on public.shop_items;
create policy shop_items_read  on public.shop_items for select to authenticated using (gym_id = my_gym_id() and shop_staff());
create policy shop_items_write on public.shop_items for all to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id() and is_boss());
drop policy if exists shop_costs_all on public.shop_costs;
create policy shop_costs_all on public.shop_costs for all to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id() and is_boss());
drop policy if exists shop_moves_read on public.shop_moves;
create policy shop_moves_read on public.shop_moves for select to authenticated using (gym_id = my_gym_id() and shop_staff());
drop policy if exists shop_move_costs_read on public.shop_move_costs;
create policy shop_move_costs_read on public.shop_move_costs for select to authenticated using (gym_id = my_gym_id() and is_boss());

insert into public.notification_kinds (kind, default_roles, personal)
values ('shop_price', '{owner,manager}', false), ('shop_low', '{owner,manager}', false)
on conflict (kind) do nothing;

-- tell the bosses when an item reaches its low mark
create or replace function public.shop_low_check(i shop_items, before numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if i.low_at is not null and i.stock <= i.low_at and before > i.low_at then
    perform notify(i.gym_id, 'shop_low', format('%s running low', i.name),
      format('%s %s left (warn at %s)', trim(to_char(i.stock, 'FM999990.##')), i.unit, trim(to_char(i.low_at, 'FM999990.##'))),
      'shop', 'shoplow:' || i.id || ':' || to_char(now(), 'YYYYMMDD'), null, i.section::text);
  end if;
end $$;

/* ---------- add or edit an item (administrator / manager) ---------- */
create or replace function public.shop_item_save(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v_id uuid := nullif(p->>'id', '')::uuid; i shop_items; m shop_moves; st numeric;
begin
  if not is_boss() then raise exception 'Only the administrator or manager can add or change shop items'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the item a name'; end if;
  if v_id is null then
    insert into shop_items (gym_id, name, category, section, price, unit, low_at, note)
    values (g, trim(p->>'name'), coalesce(nullif(p->>'category', ''), 'equipment'), nullif(p->>'section', '')::gym_section,
            coalesce((p->>'price')::numeric, 0), coalesce(nullif(trim(p->>'unit'), ''), 'pcs'), nullif(p->>'low_at', '')::numeric, nullif(trim(p->>'note'), ''))
    returning * into i;
    st := coalesce(nullif(p->>'stock', '')::numeric, 0);
    if st > 0 then
      update shop_items set stock = st where id = i.id;
      insert into shop_moves (gym_id, item_id, kind, qty, stock_after, note) values (g, i.id, 'adjust', st, st, 'Opening stock') returning * into m;
      if nullif(p->>'cost', '') is not null then insert into shop_move_costs (move_id, gym_id, unit_cost) values (m.id, g, (p->>'cost')::numeric); end if;
    end if;
  else
    update shop_items set name = trim(p->>'name'), category = coalesce(nullif(p->>'category', ''), category), section = nullif(p->>'section', '')::gym_section,
           price = coalesce((p->>'price')::numeric, price), unit = coalesce(nullif(trim(p->>'unit'), ''), unit), low_at = nullif(p->>'low_at', '')::numeric,
           note = nullif(trim(p->>'note'), ''), active = coalesce((p->>'active')::boolean, active)
     where id = v_id and gym_id = g returning * into i;
    if not found then raise exception 'Item not found'; end if;
  end if;
  if p ? 'cost' then
    insert into shop_costs (item_id, gym_id, unit_cost, updated_at) values (i.id, g, nullif(p->>'cost', '')::numeric, now())
    on conflict (item_id) do update set unit_cost = excluded.unit_cost, updated_at = now();
  end if;
  return i.id;
end $$;

/* ---------- sell: one receipt for one or more items ---------- */
-- p_lines: [{"item": uuid, "qty": 2, "price": 1500}, …]
create or replace function public.shop_sell(p_lines jsonb, p_method public.payment_method default 'cash', p_ref text default null,
  p_member uuid default null, p_buyer text default null, p_phone text default null, p_section public.gym_section default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; recv staff; l jsonb; i shop_items; q numeric; pr numeric; total numeric := 0;
        descr text[] := '{}'; changed text[] := '{}'; s sales; mem members; v_sec gym_section; m shop_moves; before numeric;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = g;
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can sell'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item'; end if;
  select * into recv from staff where id = coalesce(p_recv, auth.uid()) and gym_id = g;
  if not found then select * into recv from staff where id = auth.uid(); end if;
  if p_member is not null then select * into mem from members where id = p_member and gym_id = g; end if;
  v_sec := case when me.role = 'front_desk' and me.section is not null then me.section else coalesce(p_section, mem.section) end;

  -- check everything first, so a sale is all or nothing
  for l in select * from jsonb_array_elements(p_lines) loop
    select * into i from shop_items where id = (l->>'item')::uuid and gym_id = g for update;
    if not found or not i.active then raise exception 'An item in this sale is no longer sold'; end if;
    q := coalesce((l->>'qty')::numeric, 0); pr := coalesce((l->>'price')::numeric, i.price);
    if q <= 0 then raise exception 'Quantity for % must be more than 0', i.name; end if;
    if pr < 0 then raise exception 'Price for % cannot be below 0', i.name; end if;
    if i.stock < q then raise exception 'Only % % of % left in stock', trim(to_char(i.stock, 'FM999990.##')), i.unit, i.name; end if;
    total := total + q * pr;
    descr := descr || (i.name || case when q <> 1 then ' ×' || trim(to_char(q, 'FM999990.##')) else '' end);
    if pr <> i.price then changed := changed || format('%s: Rs %s instead of Rs %s', i.name, to_char(pr, 'FM999,999,990'), to_char(i.price, 'FM999,999,990')); end if;
  end loop;
  if total <= 0 then raise exception 'The total must be more than Rs 0'; end if;

  insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by, visitor_phone)
  values (g, 'shop', array_to_string(descr, ', ') || coalesce(' · ' || coalesce(mem.full_name, nullif(trim(p_buyer), '')), ''), total, p_method,
          p_member, v_sec, nullif(trim(p_ref), ''), recv.id, nullif(trim(p_phone), ''))
  returning * into s;

  for l in select * from jsonb_array_elements(p_lines) loop
    select * into i from shop_items where id = (l->>'item')::uuid;
    q := (l->>'qty')::numeric; pr := coalesce((l->>'price')::numeric, i.price); before := i.stock;
    update shop_items set stock = stock - q where id = i.id returning * into i;
    insert into shop_moves (gym_id, item_id, kind, qty, unit_price, list_price, sale_id, receipt_no, stock_after)
    values (g, i.id, 'sale', -q, pr, i.price, s.id, s.receipt_no, i.stock) returning * into m;
    insert into shop_move_costs (move_id, gym_id, unit_cost) select m.id, g, c.unit_cost from shop_costs c where c.item_id = i.id;
    perform shop_low_check(i, before);
  end loop;

  if cardinality(changed) > 0 and me.role not in ('owner', 'manager') then
    perform notify(g, 'shop_price', format('Shop price changed on receipt S%s', s.receipt_no),
      array_to_string(changed, '; ') || ' · by ' || coalesce(me.full_name, 'staff'), 'payments:today', 'shopprice:' || s.id, null, v_sec::text);
  end if;
  return to_jsonb(s);
end $$;

/* ---------- stock arrived ---------- */
create or replace function public.shop_stock_in(p_item uuid, p_qty numeric, p_bill numeric default null, p_from_drawer boolean default true,
  p_method public.payment_method default 'cash', p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; i shop_items; e expenses; m shop_moves;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = g;
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can add stock'; end if;
  if coalesce(p_qty, 0) <= 0 then raise exception 'How many arrived? It must be more than 0'; end if;
  select * into i from shop_items where id = p_item and gym_id = g for update;
  if not found then raise exception 'Item not found'; end if;
  if coalesce(p_bill, 0) > 0 then
    insert into expenses (gym_id, category, amount, method, from_drawer, note, section, created_by)
    values (g, 'stock', p_bill, coalesce(p_method, 'cash'), coalesce(p_from_drawer, true),
            format('Shop stock: %s ×%s', i.name, trim(to_char(p_qty, 'FM999990.##'))) || coalesce(' · ' || nullif(trim(p_note), ''), ''),
            coalesce(case when me.role = 'front_desk' then me.section end, i.section), auth.uid())
    returning * into e;
    insert into shop_costs (item_id, gym_id, unit_cost, updated_at) values (i.id, g, round(p_bill / p_qty, 2), now())
    on conflict (item_id) do update set unit_cost = excluded.unit_cost, updated_at = now();
  end if;
  update shop_items set stock = stock + p_qty where id = i.id returning * into i;
  insert into shop_moves (gym_id, item_id, kind, qty, expense_id, stock_after, note)
  values (g, i.id, 'in', p_qty, e.id, i.stock, nullif(trim(p_note), '')) returning * into m;
  if coalesce(p_bill, 0) > 0 then insert into shop_move_costs (move_id, gym_id, unit_cost) values (m.id, g, round(p_bill / p_qty, 2)); end if;
  return jsonb_build_object('stock', i.stock, 'expense', e.id);
end $$;

/* ---------- counted stock (administrator / manager) ---------- */
create or replace function public.shop_adjust(p_item uuid, p_count numeric, p_note text default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); i shop_items; d numeric; before numeric;
begin
  if not is_boss() then raise exception 'Only the administrator or manager can correct the stock count'; end if;
  if p_count is null or p_count < 0 then raise exception 'Enter the number you counted'; end if;
  select * into i from shop_items where id = p_item and gym_id = g for update;
  if not found then raise exception 'Item not found'; end if;
  d := p_count - i.stock; before := i.stock;
  if d = 0 then return i.stock; end if;
  update shop_items set stock = p_count where id = i.id returning * into i;
  insert into shop_moves (gym_id, item_id, kind, qty, stock_after, note) values (g, i.id, 'adjust', d, i.stock, coalesce(nullif(trim(p_note), ''), 'Stock counted'));
  perform shop_low_check(i, before);
  return i.stock;
end $$;

/* ---------- a shop receipt deleted / cancelled: stock goes back ---------- */
create or replace function public.shop_sale_gone() returns trigger
language plpgsql security definer set search_path = public as $$
declare m shop_moves; i shop_items;
begin
  if old.kind <> 'shop' then return old; end if;
  for m in select * from shop_moves where sale_id = old.id and kind = 'sale' loop
    update shop_items set stock = stock - m.qty where id = m.item_id returning * into i;
    insert into shop_moves (gym_id, item_id, kind, qty, unit_price, receipt_no, stock_after, note)
    values (old.gym_id, m.item_id, 'return', -m.qty, m.unit_price, old.receipt_no, i.stock, format('Receipt S%s cancelled', old.receipt_no));
  end loop;
  return old;
end $$;
drop trigger if exists sales_shop_gone on public.sales;
create trigger sales_shop_gone before delete on public.sales for each row execute function public.shop_sale_gone();

revoke all on function public.shop_item_save(jsonb), public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid),
  public.shop_stock_in(uuid, numeric, numeric, boolean, public.payment_method, text), public.shop_adjust(uuid, numeric, text),
  public.shop_low_check(shop_items, numeric) from public, anon;
grant execute on function public.shop_item_save(jsonb), public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid),
  public.shop_stock_in(uuid, numeric, numeric, boolean, public.payment_method, text), public.shop_adjust(uuid, numeric, text) to authenticated;

notify pgrst, 'reload schema';


-- ===== 064_shop_discount.sql =====
-- =====================================================================
-- 064: Shop discounts.
--   • Offer on an item (administrator / manager): % or Rs off each, optionally until a date.
--     It is applied by itself when the item is sold.
--   • Discount on a sale (Rs or %), on top: anyone who sells can give it; a receptionist's
--     discount (or price below the offer) is notified to the administrator and manager.
--   • Each sold line keeps the list price, the offer price and what was really charged,
--     so profit stays right.
-- Needs 063. Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

alter table public.shop_items add column if not exists offer_type  text check (offer_type in ('pct', 'rs'));
alter table public.shop_items add column if not exists offer_value numeric(10,2) check (offer_value is null or offer_value >= 0);
alter table public.shop_items add column if not exists offer_until date;

alter table public.shop_moves add column if not exists offer_price numeric(10,2);   -- price after the item's offer
alter table public.shop_moves add column if not exists discount    numeric(10,2);   -- this line's share of the sale discount (Rs)
alter table public.sales      add column if not exists discount    numeric(10,2);   -- shop: discount given on the whole sale (Rs)


-- price of one item today, after its offer
create or replace function public.shop_offer_price(i shop_items) returns numeric
language sql stable as $$
  select case
    when i.offer_type is null or coalesce(i.offer_value, 0) = 0 or (i.offer_until is not null and i.offer_until < (now() at time zone 'Asia/Karachi')::date) then i.price
    when i.offer_type = 'pct' then greatest(0, round(i.price * (1 - least(i.offer_value, 100) / 100.0)))
    else greatest(0, i.price - i.offer_value) end
$$;

/* ---------- add or edit an item: now with the offer ---------- */
create or replace function public.shop_item_save(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v_id uuid := nullif(p->>'id', '')::uuid; i shop_items; m shop_moves; st numeric;
        o_t text := nullif(p->>'offer_type', ''); o_v numeric := nullif(p->>'offer_value', '')::numeric; o_u date := nullif(p->>'offer_until', '')::date;
begin
  if not is_boss() then raise exception 'Only the administrator or manager can add or change shop items'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the item a name'; end if;
  if o_t is null or coalesce(o_v, 0) = 0 then o_t := null; o_v := null; o_u := null; end if;
  if o_t = 'pct' and o_v > 100 then raise exception 'An offer can’t be more than 100%%'; end if;
  if v_id is null then
    insert into shop_items (gym_id, name, category, section, price, unit, low_at, note, offer_type, offer_value, offer_until)
    values (g, trim(p->>'name'), coalesce(nullif(p->>'category', ''), 'equipment'), nullif(p->>'section', '')::gym_section,
            coalesce((p->>'price')::numeric, 0), coalesce(nullif(trim(p->>'unit'), ''), 'pcs'), nullif(p->>'low_at', '')::numeric, nullif(trim(p->>'note'), ''), o_t, o_v, o_u)
    returning * into i;
    st := coalesce(nullif(p->>'stock', '')::numeric, 0);
    if st > 0 then
      update shop_items set stock = st where id = i.id;
      insert into shop_moves (gym_id, item_id, kind, qty, stock_after, note) values (g, i.id, 'adjust', st, st, 'Opening stock') returning * into m;
      if nullif(p->>'cost', '') is not null then insert into shop_move_costs (move_id, gym_id, unit_cost) values (m.id, g, (p->>'cost')::numeric); end if;
    end if;
  else
    update shop_items set name = trim(p->>'name'), category = coalesce(nullif(p->>'category', ''), category), section = nullif(p->>'section', '')::gym_section,
           price = coalesce((p->>'price')::numeric, price), unit = coalesce(nullif(trim(p->>'unit'), ''), unit), low_at = nullif(p->>'low_at', '')::numeric,
           note = nullif(trim(p->>'note'), ''), active = coalesce((p->>'active')::boolean, active),
           offer_type = case when p ? 'offer_type' then o_t else offer_type end,
           offer_value = case when p ? 'offer_type' then o_v else offer_value end,
           offer_until = case when p ? 'offer_type' then o_u else offer_until end
     where id = v_id and gym_id = g returning * into i;
    if not found then raise exception 'Item not found'; end if;
  end if;
  if p ? 'cost' then
    insert into shop_costs (item_id, gym_id, unit_cost, updated_at) values (i.id, g, nullif(p->>'cost', '')::numeric, now())
    on conflict (item_id) do update set unit_cost = excluded.unit_cost, updated_at = now();
  end if;
  return i.id;
end $$;

/* ---------- sell, with offers and a discount on the sale ---------- */
drop function if exists public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid);
create or replace function public.shop_sell(p_lines jsonb, p_method public.payment_method default 'cash', p_ref text default null,
  p_member uuid default null, p_buyer text default null, p_phone text default null, p_section public.gym_section default null, p_recv uuid default null,
  p_discount numeric default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; recv staff; l jsonb; i shop_items; q numeric; pr numeric; op numeric; gross numeric := 0; total numeric;
        disc numeric := greatest(coalesce(p_discount, 0), 0); share numeric; left_disc numeric; n int := 0; k int := 0;
        descr text[] := '{}'; changed text[] := '{}'; s sales; mem members; v_sec gym_section; m shop_moves; before numeric; boss boolean;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = g;
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can sell'; end if;
  boss := me.role in ('owner', 'manager');
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item'; end if;
  select * into recv from staff where id = coalesce(p_recv, auth.uid()) and gym_id = g;
  if not found then select * into recv from staff where id = auth.uid(); end if;
  if p_member is not null then select * into mem from members where id = p_member and gym_id = g; end if;
  v_sec := case when me.role = 'front_desk' and me.section is not null then me.section else coalesce(p_section, mem.section) end;

  for l in select * from jsonb_array_elements(p_lines) loop
    select * into i from shop_items where id = (l->>'item')::uuid and gym_id = g for update;
    if not found or not i.active then raise exception 'An item in this sale is no longer sold'; end if;
    op := shop_offer_price(i);
    q := coalesce((l->>'qty')::numeric, 0); pr := coalesce((l->>'price')::numeric, op);
    if q <= 0 then raise exception 'Quantity for % must be more than 0', i.name; end if;
    if pr < 0 then raise exception 'Price for % cannot be below 0', i.name; end if;
    if i.stock < q then raise exception 'Only % % of % left in stock', trim(to_char(i.stock, 'FM999990.##')), i.unit, i.name; end if;
    gross := gross + q * pr; n := n + 1;
    descr := descr || (i.name || case when q <> 1 then ' ×' || trim(to_char(q, 'FM999990.##')) else '' end);
    if pr <> op then changed := changed || format('%s: Rs %s instead of Rs %s', i.name, to_char(pr, 'FM999,999,990'), to_char(op, 'FM999,999,990')); end if;
  end loop;
  if disc > gross then raise exception 'The discount (Rs %) is more than the total (Rs %)', to_char(disc, 'FM999,999,990'), to_char(gross, 'FM999,999,990'); end if;
  total := gross - disc;
  if total <= 0 then raise exception 'The total must be more than Rs 0'; end if;

  insert into sales (gym_id, kind, description, amount, discount, method, member_id, section, txn_ref, received_by, visitor_phone)
  values (g, 'shop', array_to_string(descr, ', ') || case when disc > 0 then ' · discount Rs ' || to_char(disc, 'FM999,999,990') else '' end
            || coalesce(' · ' || coalesce(mem.full_name, nullif(trim(p_buyer), '')), ''),
          total, nullif(disc, 0), p_method, p_member, v_sec, nullif(trim(p_ref), ''), recv.id, nullif(trim(p_phone), ''))
  returning * into s;

  left_disc := disc;
  for l in select * from jsonb_array_elements(p_lines) loop
    k := k + 1;
    select * into i from shop_items where id = (l->>'item')::uuid;
    op := shop_offer_price(i);
    q := (l->>'qty')::numeric; pr := coalesce((l->>'price')::numeric, op); before := i.stock;
    -- the sale discount is shared out by line value (the last line takes the rounding)
    share := case when disc = 0 then 0 when k = n then left_disc else round(disc * (q * pr) / gross, 2) end;
    left_disc := left_disc - share;
    update shop_items set stock = stock - q where id = i.id returning * into i;
    insert into shop_moves (gym_id, item_id, kind, qty, unit_price, list_price, offer_price, discount, sale_id, receipt_no, stock_after)
    values (g, i.id, 'sale', -q, round((q * pr - share) / q, 2), i.price, op, nullif(share, 0), s.id, s.receipt_no, i.stock) returning * into m;
    insert into shop_move_costs (move_id, gym_id, unit_cost) select m.id, g, c.unit_cost from shop_costs c where c.item_id = i.id;
    perform shop_low_check(i, before);
  end loop;

  if not boss and (cardinality(changed) > 0 or disc > 0) then
    perform notify(g, 'shop_price', format('Shop %s on receipt S%s', case when disc > 0 and cardinality(changed) = 0 then 'discount' else 'price changed' end, s.receipt_no),
      array_to_string(changed || case when disc > 0 then array[format('Discount Rs %s on Rs %s', to_char(disc, 'FM999,999,990'), to_char(gross, 'FM999,999,990'))] else '{}'::text[] end, '; ')
        || ' · by ' || coalesce(me.full_name, 'staff'), 'payments:today', 'shopprice:' || s.id, null, v_sec::text);
  end if;
  return to_jsonb(s);
end $$;

revoke all on function public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid, numeric) from public, anon;
grant execute on function public.shop_sell(jsonb, public.payment_method, text, uuid, text, text, public.gym_section, uuid, numeric) to authenticated;
grant execute on function public.shop_offer_price(shop_items) to authenticated;

notify pgrst, 'reload schema';


-- ===== 065_test_members.sql =====
-- =====================================================================
-- 065: Test members (e.g. Dummy1, Dummy2).
--   A member marked "test" still works everywhere (renew, receipts, check-in, member app),
--   but their payments, shop sales and check-ins are left out of the totals: today's cash,
--   Close my day, statements, Analysis, dashboard and member counts. Switch it off and
--   everything counts again (nothing is deleted).
--   Only the administrator or manager can switch it.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

alter table public.members add column if not exists is_test boolean not null default false;
create index if not exists members_test_idx on public.members (gym_id) where is_test;

create or replace function public.guard_member_test() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_test is distinct from old.is_test and auth.uid() is not null and not is_boss() then
    raise exception 'Only the administrator or manager can mark a test member';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_test on public.members;
create trigger members_guard_test before update of is_test on public.members for each row execute function public.guard_member_test();

create or replace function public.set_member_test(p_member uuid, p_test boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or manager can mark a test member'; end if;
  update members set is_test = coalesce(p_test, false) where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
end $$;
revoke all on function public.set_member_test(uuid, boolean) from public, anon;
grant execute on function public.set_member_test(uuid, boolean) to authenticated;

-- Close my day: test members' payments and sales don't count in the drawer
create or replace function public.shift_summary(p_staff uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := coalesce(p_staff, auth.uid()); g uuid := my_gym_id(); tz text; since timestamptz; last shift_closings; r jsonb;
begin
  if p_staff is not null and p_staff <> auth.uid() and not is_boss() then raise exception 'Not allowed'; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  select * into last from shift_closings where staff_id = me and gym_id = g order by closed_at desc limit 1;
  since := greatest(coalesce(last.closed_at, '-infinity'), (gym_today() :: timestamp) at time zone tz);
  with p as (select p.* from payments p left join members m on m.id = p.member_id
              where p.gym_id = g and p.received_by = me and p.paid_at >= since and not coalesce(m.is_test, false)),
       s as (select s.* from sales s left join members m on m.id = s.member_id
              where s.gym_id = g and s.received_by = me and s.sold_at >= since and not coalesce(m.is_test, false))
  select jsonb_build_object(
    'since', since,
    'last_closed', last.closed_at,
    'last_handover', case when last.closed_at is not null then coalesce(last.cash_counted, 0) - coalesce(last.handed_over, 0) end,
    'cash_fees',    coalesce((select sum(amount) from p where method = 'cash'), 0),
    'cash_sales',   coalesce((select sum(amount) from s where method = 'cash'), 0),
    'online_in',    coalesce((select sum(amount) from p where method <> 'cash'), 0) + coalesce((select sum(amount) from s where method <> 'cash'), 0),
    'cash_out',     coalesce((select sum(amount) from expenses where gym_id = g and created_by = me and created_at >= since and from_drawer and method = 'cash'), 0),
    'receipts',     (select count(*) from p) + (select count(*) from s)
  ) into r;
  return r;
end $$;

notify pgrst, 'reload schema';


-- ===== 066_member_shop.sql =====
-- =====================================================================
-- 066: Shop in the member app.
--   Members see the items the gym sells (in their section): name, price, any offer, and whether
--   it is available, running low or sold out. They never see stock numbers or buying costs.
--   They buy at reception as usual.
-- Needs 063 and 064. Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again.
-- =====================================================================

create or replace function public.member_shop() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'name', i.name, 'category', i.category, 'note', i.note, 'unit', i.unit,
            'price', i.price,
            'now', shop_offer_price(i),
            'offer_type', case when shop_offer_price(i) < i.price then i.offer_type end,
            'offer_value', case when shop_offer_price(i) < i.price then i.offer_value end,
            'offer_until', case when shop_offer_price(i) < i.price then i.offer_until end,
            'state', case when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
          order by (i.stock <= 0), i.category, i.name), '[]'::jsonb)
    from shop_items i
   where i.gym_id = m.gym_id and i.active
     and (i.section is null or m.section is null or i.section = m.section));
end $$;
revoke all on function public.member_shop() from public, anon;
grant execute on function public.member_shop() to authenticated;

notify pgrst, 'reload schema';


-- ===== 067_plus_state_privacy.sql =====
-- =====================================================================
-- 067: Privacy fix before launch.
--   plus_state(member) answered for any member id, so a signed-in member could look up
--   whether someone else has Giants Plus and until when. Now it answers only for the
--   member themself, or for staff of the same gym. Nothing else changes.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member
              and (gym_id = my_gym_id() or user_id = auth.uid() or auth.uid() is null)),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)),
       next as (select max(end_date) as until from member_plus where member_id = p_member)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today),
    'free_until', nullif(cfg.c->>'free_until', ''),
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'on', (coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today))
          or coalesce(paid.until >= cfg.today, false))
  from cfg, paid, next
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;
notify pgrst, 'reload schema';


-- ===== 068_member_login_notify.sql =====
-- =====================================================================
-- 068: Member app launch
--   1. "Request my login" on the member login screen: the member types their mobile number and
--      the desk gets the request in Member requests (and a notification). The answer is always
--      the same, so nobody can use it to find out who is a member.
--   2. Notifications for members on their phones (needs 052 and the gym-push function, updated):
--        • plan ends in 3 days / plan ends today / plan has ended  (10 am – 8 pm only)
--        • payment received (with the receipt number), shop purchase
--        • new exercise video
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

-- ---------- 1. login requests ----------
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.member_requests'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%renewal%' and pg_get_constraintdef(oid) like '%plus%';
  if c is not null and not exists (select 1 from pg_constraint where conname = c and pg_get_constraintdef(oid) like '%login%') then
    execute format('alter table public.member_requests drop constraint %I', c);
    alter table public.member_requests add constraint member_requests_kind_check check (kind in ('renewal', 'pt', 'consult', 'plus', 'login'));
  end if;
end $$;

-- same rule as the member app and gym-member-admin: 0300 1234567 -> 923001234567
create or replace function public.gg_phone_digits(p text) returns text
language sql immutable as $$
  select case
    when d like '0092%' then substr(d, 3)
    when d like '03%' and length(d) = 11 then '92' || substr(d, 2)
    when d like '3%' and length(d) = 10 then '92' || d
    else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create or replace function public.member_login_request(p_phone text) returns boolean
language plpgsql security definer set search_path = public as $$
declare d text := gg_phone_digits(p_phone); m members; v_id uuid;
begin
  if length(d) < 10 then raise exception 'Enter your mobile number, e.g. 0300 1234567'; end if;
  -- no flooding: at most 60 requests an hour across the gym
  if (select count(*) from member_requests where kind = 'login' and created_at > now() - interval '1 hour') >= 60 then return true; end if;
  select * into m from members
   where active and coalesce(registration_status::text, 'approved') <> 'rejected' and gg_phone_digits(phone) = d
   order by app_login desc, created_at desc limit 1;
  if not found then return true; end if;                           -- same answer either way
  if exists (select 1 from member_requests where member_id = m.id and kind = 'login' and (status = 'new' or created_at > now() - interval '6 hours')) then return true; end if;
  insert into member_requests (gym_id, member_id, section, kind, note)
  values (m.gym_id, m.id, m.section, 'login', case when m.app_login then 'Already has a login: forgot the PIN?' else 'Wants the member app' end)
  returning id into v_id;
  perform notify(m.gym_id, 'member_request', case when m.app_login then 'PIN reset request' else 'App login request' end,
    format('%s · %s', m.full_name, m.phone), 'requests', 'mreq:' || v_id, null, m.section::text);
  return true;
end $$;
revoke all on function public.member_login_request(text) from public;
grant execute on function public.member_login_request(text) to anon, authenticated;

-- the desk sees login requests for its section
create or replace function public.sees_member_request(r public.member_requests) returns boolean
language sql stable security definer set search_path = public as $$
  select r.gym_id = my_gym_id() and (
       is_boss()
    or (r.kind in ('renewal', 'plus', 'login') and has_role('{front_desk}') and (my_section() is null or r.section is null or r.section = my_section()))
    or (r.kind = 'pt' and has_role('{trainer}') and (my_section() is null or r.section is null or r.section = my_section())))
$$;

-- ---------- 2. notifications for members ----------
create table if not exists public.member_notifications (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  member_id  uuid not null references public.members(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text,
  link       text,                 -- member app tab: home, training, receipts, more
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  unique (member_id, dedupe_key)
);
create index if not exists member_notifications_user_idx on public.member_notifications (user_id, created_at desc);
alter table public.member_notifications enable row level security;
drop policy if exists mnote_own on public.member_notifications;
create policy mnote_own on public.member_notifications for select to authenticated using (user_id = auth.uid());
grant select on public.member_notifications to authenticated;

create or replace function public.member_notify(p_member uuid, p_kind text, p_title text, p_body text, p_link text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member;
  if not found or not m.active or not coalesce(m.app_login, false) or m.user_id is null then return; end if;
  insert into member_notifications (gym_id, member_id, user_id, kind, title, body, link, dedupe_key)
  values (m.gym_id, m.id, m.user_id, p_kind, p_title, p_body, p_link, p_key)
  on conflict (member_id, dedupe_key) do nothing;
end $$;
revoke all on function public.member_notify(uuid, text, text, text, text, text) from public, anon, authenticated;

-- the member reads them
create or replace function public.member_notes_read() returns void
language sql security definer set search_path = public as $$
  update member_notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;
revoke all on function public.member_notes_read() from public, anon;
grant execute on function public.member_notes_read() to authenticated;

-- this phone wants the member's notifications
create or replace function public.member_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then raise exception 'Not a push address'; end if;
  insert into push_subscriptions (user_id, gym_id, endpoint, p256dh, auth, device)
  values (auth.uid(), m.gym_id, p_endpoint, p_p256dh, p_auth, left(p_device, 200))
  on conflict (endpoint) do update set user_id = excluded.user_id, gym_id = excluded.gym_id, p256dh = excluded.p256dh,
    auth = excluded.auth, device = excluded.device, fails = 0;
end $$;
revoke all on function public.member_push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.member_push_subscribe(text, text, text, text) to authenticated;

create or replace function public.member_push_test() returns integer
language plpgsql security definer set search_path = public as $$
declare m members; n integer;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Please sign in again'; end if;
  select count(*) into n from push_subscriptions where user_id = auth.uid();
  insert into member_notifications (gym_id, member_id, user_id, kind, title, body, link, dedupe_key)
  values (m.gym_id, m.id, auth.uid(), 'push_test', 'Notifications are on', 'We’ll tell you before your plan ends, when a payment is received and when new videos are added.', 'home',
          'pushtest:' || extract(epoch from clock_timestamp()));
  return n;
end $$;
revoke all on function public.member_push_test() from public, anon;
grant execute on function public.member_push_test() to authenticated;

-- every new member notification -> the gym-push function sends it to the member's phones
create or replace function public.member_push_on_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare c push_config;
begin
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then return new; end if;
  select * into c from push_config where id = 1;
  perform net.http_post(url := c.function_url, body := jsonb_build_object('id', new.id, 'member', true),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-gg-push', c.secret), timeout_milliseconds := 10000);
  return new;
exception when others then return new;
end $$;
drop trigger if exists member_notifications_push on public.member_notifications;
create trigger member_notifications_push after insert on public.member_notifications for each row execute function public.member_push_on_insert();

-- payment received
create or replace function public.member_note_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.member_id is not null then
    perform member_notify(new.member_id, 'payment', 'Payment received: thank you!',
      format('Rs %s received · receipt No. %s. See it in Receipts.', to_char(new.amount, 'FM999,999,990'), new.receipt_no), 'receipts', 'pay:' || new.id);
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists payments_member_note on public.payments;
create trigger payments_member_note after insert on public.payments for each row execute function public.member_note_payment();

-- shop purchase (or other income) linked to a member
create or replace function public.member_note_sale() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.member_id is not null then
    perform member_notify(new.member_id, 'sale', 'Thank you for your purchase',
      format('Rs %s · receipt S%s · %s', to_char(new.amount, 'FM999,999,990'), new.receipt_no, left(coalesce(new.description, ''), 80)), 'receipts', 'sale:' || new.id);
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists sales_member_note on public.sales;
create trigger sales_member_note after insert on public.sales for each row execute function public.member_note_sale();

-- new exercise video
create or replace function public.member_note_video() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status <> 'live' or (tg_op = 'UPDATE' and old.status = 'live') then return new; end if;
  for r in select id from members
            where gym_id = new.gym_id and active and app_login and user_id is not null
              and (new.section is null or section is null or section = new.section)
              and (new.audience = 'all' or pt_active) loop
    perform member_notify(r.id, 'video', 'New video: ' || new.title, 'Watch it in Training → Exercises.', 'training', 'video:' || new.id);
  end loop;
  return new;
exception when others then return new;
end $$;
drop trigger if exists member_videos_note on public.member_videos;
create trigger member_videos_note after insert or update of status on public.member_videos for each row execute function public.member_note_video();

-- plan ending: checked every hour, sent between 10 am and 8 pm gym time
create or replace function public.member_notify_due() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select s.member_id, s.subscription_id, s.end_date, s.days_left, s.plan_name
      from member_status s join members m on m.id = s.member_id join gyms g on g.id = m.gym_id
     where m.active and m.app_login and m.user_id is not null and s.subscription_id is not null
       and s.days_left in (3, 0, -1)
       and extract(hour from now() at time zone coalesce(g.timezone, 'Asia/Karachi')) between 10 and 19
  loop
    if r.days_left = 3 then
      perform member_notify(r.member_id, 'plan_end', 'Your plan ends in 3 days',
        format('%s ends on %s. Renew in the app or at reception so there’s no break.', coalesce(r.plan_name, 'Your plan'), to_char(r.end_date, 'DD Mon')), 'home', 'end3:' || r.subscription_id);
    elsif r.days_left = 0 then
      perform member_notify(r.member_id, 'plan_end', 'Your plan ends today',
        'Renew today to keep training without a break.', 'home', 'end0:' || r.subscription_id);
    else
      perform member_notify(r.member_id, 'plan_end', 'Your plan has ended',
        'Renew in the app or at reception. We’d love to see you back!', 'home', 'exp:' || r.subscription_id);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.member_notify_due() from public, anon, authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-member-due';
  perform cron.schedule('gg-member-due', '7 * * * *', 'select public.member_notify_due()');
exception when others then
  raise notice 'Plan reminders could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';


-- ===== 069_bio_keep_new_members.sql =====
-- 069: fingerprints disappearing the day after a member is registered
-- Safe to run again.
--
-- 1. "Valid on the machine" used to mean "has a plan that has started and not ended". A member whose
--    fingerprint was scanned before their plan was entered (or whose plan starts on a later date) was
--    therefore treated as expired, and the next sync took their fingerprint off the machine.
--    Now a member stays on when:
--      - their latest started plan has not ended (plus the gym's grace days), or
--      - they have a plan that starts in the future (paid ahead), or
--      - they have no plan yet and joined in the last 14 days (time for the desk to enter it).
-- 2. Registrations waiting for approval were deleted from the machine (with their fingerprints).
--    They are now left on the machine until they are approved or rejected.

create or replace function public.bio_member_valid(m members) returns boolean
language sql stable security definer set search_path = public as $$
  with d as (select (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date as today),
  s as (select max(end_date) filter (where start_date <= d.today) as last_end,
               bool_or(start_date > d.today) as ahead,
               count(*) as n
          from subscriptions, d where member_id = m.id and not cancelled)
  select case
    when s.n = 0 then coalesce(m.join_date, d.today) >= d.today - 14
    when s.ahead then true
    else coalesce(s.last_end, date '1900-01-01') >= d.today - coalesce((select bio_grace_days from gyms where id = m.gym_id), 0)
  end
  from d, s
$$;
revoke all on function public.bio_member_valid(members) from public, anon, authenticated;

create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'off_method', bio_off_method_now(dev.gym_id),
    'users',
      (select coalesce(jsonb_agg(u order by (u->>'id')::int), '[]'::jsonb) from (
         select jsonb_build_object('id', s.bio_id, 'name', s.full_name, 'on', true, 'staff', true)
                || case when s.bio_admin is null then '{}'::jsonb else jsonb_build_object('admin', s.bio_admin) end u
           from staff s
          where s.gym_id = dev.gym_id and s.active and s.bio_id is not null
         union all
         select jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'on', bio_member_valid(m)) from members m
          where m.gym_id = dev.gym_id and bio_member_keep(m)) x),
    'remove',
      (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (
         select s.bio_id i from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
         union select m.bio_id from members m where m.gym_id = dev.gym_id and m.bio_id is not null and not bio_member_keep(m)
                and coalesce(m.registration_status::text, 'approved') <> 'pending'   -- waiting for approval: leave them on the machine
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;


-- ===== 070_lockers.sql =====
-- 070: Lockers (Front desk > Lockers)
-- Safe to run again.
--
-- lockers       one row per locker: number, section (gents / ladies / both), monthly rent (0 = free), out of order
-- locker_uses   who has a locker: from when, paid until (empty = free locker), key deposit, ended (key back)
-- Rent is taken as a sale (kind 'locker'), so it shows in Payments with a receipt, like the Shop.
-- Receptionists see and use their own section's lockers; the administrator and manager add and edit lockers.

create table if not exists public.lockers (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  section      public.gym_section,
  number       text not null check (length(trim(number)) between 1 and 12),
  rent         numeric(10,2) not null default 0 check (rent >= 0),
  note         text,
  out_of_order boolean not null default false,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create unique index if not exists lockers_number_uq on public.lockers (gym_id, section, lower(trim(number))) nulls not distinct;

create table if not exists public.locker_uses (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  locker_id    uuid not null references public.lockers(id) on delete cascade,
  member_id    uuid references public.members(id) on delete set null,
  holder_name  text,
  start_date   date not null default current_date,
  paid_until   date,
  deposit      numeric(10,2) not null default 0 check (deposit >= 0),
  note         text,
  assigned_by  uuid references public.staff(id) on delete set null,
  created_at   timestamptz not null default now(),
  ended_at     timestamptz,
  ended_by     uuid references public.staff(id) on delete set null,
  end_note     text,
  deposit_back boolean
);
create unique index if not exists locker_uses_open_uq on public.locker_uses (locker_id) where ended_at is null;
create index if not exists locker_uses_member_idx on public.locker_uses (member_id) where ended_at is null;

alter table public.lockers enable row level security;
alter table public.locker_uses enable row level security;
grant select on public.lockers, public.locker_uses to authenticated;
grant all on public.lockers, public.locker_uses to service_role;

create or replace function public.locker_sees(p_section public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')
                  and (s.role <> 'front_desk' or s.section is null or p_section is null or p_section = s.section))
$$;
grant execute on function public.locker_sees(public.gym_section) to authenticated;

drop policy if exists lockers_read on public.lockers;
create policy lockers_read on public.lockers for select to authenticated using (gym_id = my_gym_id() and locker_sees(section));
drop policy if exists locker_uses_read on public.locker_uses;
create policy locker_uses_read on public.locker_uses for select to authenticated
  using (gym_id = my_gym_id() and exists (select 1 from lockers l where l.id = locker_id and locker_sees(l.section)));

insert into public.notification_kinds (kind, default_roles, personal)
values ('locker_price', '{owner,manager}', false)
on conflict (kind) do nothing;

-- ---------- who may do what ----------
create or replace function public.locker_me() returns staff
language plpgsql stable security definer set search_path = public as $$
declare me staff;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = my_gym_id();
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can manage lockers'; end if;
  return me;
end $$;

create or replace function public.locker_check(me staff, l lockers) returns void
language plpgsql stable as $$
begin
  if l.id is null or l.gym_id <> me.gym_id then raise exception 'Locker not found'; end if;
  if me.role = 'front_desk' and me.section is not null and l.section is not null and l.section <> me.section then
    raise exception 'Locker % is in the % section', l.number, l.section;
  end if;
end $$;

-- ---------- add / edit lockers (administrator, manager) ----------
create or replace function public.locker_save(p_id uuid, p_number text, p_section public.gym_section default null, p_rent numeric default 0,
  p_note text default null, p_out boolean default false, p_active boolean default true)
returns lockers language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers;
begin
  if me.role not in ('owner', 'manager') then raise exception 'Only the administrator or manager can add or change lockers'; end if;
  if p_id is null then
    insert into lockers (gym_id, section, number, rent, note, out_of_order, active)
    values (me.gym_id, p_section, trim(p_number), greatest(coalesce(p_rent, 0), 0), nullif(trim(p_note), ''), coalesce(p_out, false), coalesce(p_active, true))
    returning * into l;
  else
    update lockers set section = p_section, number = trim(p_number), rent = greatest(coalesce(p_rent, 0), 0), note = nullif(trim(p_note), ''),
           out_of_order = coalesce(p_out, false), active = coalesce(p_active, true)
     where id = p_id and gym_id = me.gym_id returning * into l;
    if not found then raise exception 'Locker not found'; end if;
    if not l.active and exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then
      raise exception 'Locker % is in use. Free it first, then remove it.', l.number;
    end if;
  end if;
  return l;
exception when unique_violation then
  raise exception 'There is already a locker % in this section', trim(p_number);
end $$;

create or replace function public.locker_add_range(p_from int, p_to int, p_section public.gym_section default null, p_rent numeric default 0, p_prefix text default '')
returns int language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); n int := 0; k int;
begin
  if me.role not in ('owner', 'manager') then raise exception 'Only the administrator or manager can add lockers'; end if;
  if p_from is null or p_to is null or p_from < 0 or p_to < p_from then raise exception 'Give a range like 1 to 40'; end if;
  if p_to - p_from >= 500 then raise exception 'Add at most 500 lockers at a time'; end if;
  for k in p_from .. p_to loop
    begin
      insert into lockers (gym_id, section, number, rent) values (me.gym_id, p_section, coalesce(trim(p_prefix), '') || k, greatest(coalesce(p_rent, 0), 0));
      n := n + 1;
    exception when unique_violation then null;   -- already there: skip
    end;
  end loop;
  return n;
end $$;

-- ---------- rent as a sale ----------
create or replace function public.locker_take_rent(me staff, l lockers, u locker_uses, p_months int, p_amount numeric, p_method public.payment_method,
  p_ref text, p_recv uuid, p_what text) returns sales
language plpgsql security definer set search_path = public as $$
declare s sales; recv staff; mem members; list numeric := l.rent * greatest(coalesce(p_months, 0), 0);
begin
  if coalesce(p_amount, 0) <= 0 then return null; end if;
  select * into recv from staff where id = coalesce(p_recv, auth.uid()) and gym_id = me.gym_id;
  if not found then recv := me; end if;
  if u.member_id is not null then select * into mem from members where id = u.member_id; end if;
  insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by)
  values (me.gym_id, 'locker',
          format('Locker %s · %s · %s', l.number, p_what, coalesce(mem.full_name, u.holder_name, 'holder')),
          p_amount, coalesce(p_method, 'cash'), u.member_id, coalesce(l.section, mem.section), nullif(trim(p_ref), ''), recv.id)
  returning * into s;
  if me.role = 'front_desk' and list > 0 and p_amount <> list then
    perform notify(me.gym_id, 'locker_price', format('Locker rent changed on receipt S%s', s.receipt_no),
      format('Locker %s: Rs %s instead of Rs %s · by %s', l.number, to_char(p_amount, 'FM999,999,990'), to_char(list, 'FM999,999,990'), me.full_name),
      'lockers', 'lockerprice:' || s.id, null, coalesce(l.section, mem.section)::text);
  end if;
  return s;
end $$;
revoke all on function public.locker_take_rent(staff, lockers, locker_uses, int, numeric, public.payment_method, text, uuid, text) from public, anon, authenticated;

-- ---------- give a locker ----------
create or replace function public.locker_assign(p_locker uuid, p_member uuid default null, p_name text default null, p_months int default 1,
  p_amount numeric default null, p_method public.payment_method default 'cash', p_ref text default null, p_deposit numeric default 0,
  p_note text default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; mem members; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 0);
begin
  select * into l from lockers where id = p_locker and gym_id = me.gym_id for update;
  perform locker_check(me, l);
  if not l.active then raise exception 'Locker % has been removed', l.number; end if;
  if l.out_of_order then raise exception 'Locker % is marked out of order', l.number; end if;
  if exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then raise exception 'Locker % is already taken', l.number; end if;
  if p_member is not null then
    select * into mem from members where id = p_member and gym_id = me.gym_id;
    if not found then raise exception 'Member not found'; end if;
  elsif nullif(trim(p_name), '') is null then
    raise exception 'Choose a member or type the name of the person';
  end if;
  if l.rent > 0 and mo = 0 then raise exception 'Locker % has rent of Rs % a month: choose how many months', l.number, to_char(l.rent, 'FM999,999,990'); end if;
  insert into locker_uses (gym_id, locker_id, member_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
  values (me.gym_id, l.id, p_member, case when p_member is null then trim(p_name) end, today,
          case when mo > 0 then (today + make_interval(months => mo))::date - 1 end,
          greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
  returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;

-- ---------- more months ----------
create or replace function public.locker_renew(p_use uuid, p_months int default 1, p_amount numeric default null, p_method public.payment_method default 'cash',
  p_ref text default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 1); fromd date;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  fromd := case when u.paid_until is not null and u.paid_until >= today - 1 then u.paid_until + 1 else today end;   -- late: counts from today
  update locker_uses set paid_until = (fromd + make_interval(months => mo))::date - 1 where id = u.id returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' more month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;

-- ---------- key back ----------
create or replace function public.locker_release(p_use uuid, p_note text default null, p_deposit_back boolean default null)
returns locker_uses language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is already free'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  update locker_uses set ended_at = now(), ended_by = me.id, end_note = nullif(trim(p_note), ''),
         deposit_back = case when u.deposit > 0 then coalesce(p_deposit_back, true) end
   where id = u.id returning * into u;
  return u;
end $$;

-- ---------- move to another locker (same paid-until) ----------
create or replace function public.locker_move(p_use uuid, p_to uuid)
returns locker_uses language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); a lockers; b lockers; u locker_uses;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  select * into a from lockers where id = u.locker_id; perform locker_check(me, a);
  select * into b from lockers where id = p_to and gym_id = me.gym_id for update; perform locker_check(me, b);
  if not b.active or b.out_of_order then raise exception 'Locker % cannot be used', b.number; end if;
  if exists (select 1 from locker_uses where locker_id = b.id and ended_at is null) then raise exception 'Locker % is already taken', b.number; end if;
  update locker_uses set locker_id = b.id, note = concat_ws(' · ', note, format('moved from locker %s on %s', a.number, to_char(gym_today(), 'DD Mon')))
   where id = u.id returning * into u;
  return u;
end $$;

revoke all on function public.locker_me(), public.locker_check(staff, lockers) from public, anon;
grant execute on function public.locker_save(uuid, text, public.gym_section, numeric, text, boolean, boolean), public.locker_add_range(int, int, public.gym_section, numeric, text),
  public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid),
  public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid), public.locker_release(uuid, text, boolean), public.locker_move(uuid, uuid) to authenticated;
revoke all on function public.locker_save(uuid, text, public.gym_section, numeric, text, boolean, boolean), public.locker_add_range(int, int, public.gym_section, numeric, text),
  public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid),
  public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid), public.locker_release(uuid, text, boolean), public.locker_move(uuid, uuid) from anon;


-- ===== 071_locker_staff.sql =====
-- 071: lockers for staff (and the administrator). Run after 070. Safe to run again.
-- A locker can be given to a staff member instead of a member: no fee, no receipt, never "overdue".

alter table public.locker_uses add column if not exists staff_id uuid references public.staff(id) on delete set null;
create index if not exists locker_uses_staff_idx on public.locker_uses (staff_id) where ended_at is null;

-- staff the desk can pick from (names only)
create or replace function public.locker_staff_list() returns table (id uuid, full_name text, role text, section public.gym_section)
language plpgsql stable security definer set search_path = public as $$
declare me staff := locker_me();
begin
  return query select s.id, s.full_name, s.role::text, s.section from staff s where s.gym_id = me.gym_id and s.active order by s.full_name;
end $$;
grant execute on function public.locker_staff_list() to authenticated;
revoke all on function public.locker_staff_list() from anon;

drop function if exists public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid);
create or replace function public.locker_assign(p_locker uuid, p_member uuid default null, p_name text default null, p_months int default 1,
  p_amount numeric default null, p_method public.payment_method default 'cash', p_ref text default null, p_deposit numeric default 0,
  p_note text default null, p_recv uuid default null, p_staff uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; mem members; st staff; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 0);
begin
  select * into l from lockers where id = p_locker and gym_id = me.gym_id for update;
  perform locker_check(me, l);
  if not l.active then raise exception 'Locker % has been removed', l.number; end if;
  if l.out_of_order then raise exception 'Locker % is marked out of order', l.number; end if;
  if exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then raise exception 'Locker % is already taken', l.number; end if;

  if p_staff is not null then                        -- staff: free, no receipt
    select * into st from staff where id = p_staff and gym_id = me.gym_id and active;
    if not found then raise exception 'Staff member not found'; end if;
    insert into locker_uses (gym_id, locker_id, staff_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
    values (me.gym_id, l.id, st.id, st.full_name, today, null, greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
    returning * into u;
    return jsonb_build_object('use', to_jsonb(u), 'sale', null);
  end if;

  if p_member is not null then
    select * into mem from members where id = p_member and gym_id = me.gym_id;
    if not found then raise exception 'Member not found'; end if;
  elsif nullif(trim(p_name), '') is null then
    raise exception 'Choose a member or a staff member';
  end if;
  if l.rent > 0 and mo = 0 then raise exception 'Locker % has a fee of Rs % a month: choose how many months', l.number, to_char(l.rent, 'FM999,999,990'); end if;
  insert into locker_uses (gym_id, locker_id, member_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
  values (me.gym_id, l.id, p_member, case when p_member is null then trim(p_name) end, today,
          case when mo > 0 then (today + make_interval(months => mo))::date - 1 end,
          greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
  returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;
grant execute on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid) to authenticated;
revoke all on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid) from anon;

-- staff lockers never take a fee
create or replace function public.locker_renew(p_use uuid, p_months int default 1, p_amount numeric default null, p_method public.payment_method default 'cash',
  p_ref text default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 1); fromd date;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  if u.staff_id is not null then raise exception 'Staff lockers have no fee'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  fromd := case when u.paid_until is not null and u.paid_until >= today - 1 then u.paid_until + 1 else today end;
  update locker_uses set paid_until = (fromd + make_interval(months => mo))::date - 1 where id = u.id returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' more month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;


-- ===== 072_task_updates.sql =====
-- 072: task updates before closing. Run after 011. Safe to run again.
--
-- While a task is open, the person doing it posts updates (Started / Working on it / Waiting / Need help + a note),
-- and the person who gave it can reply in the same thread. Each update tells the other side (bell + push).
-- Closing a task asks for a closing note, kept as the last update.

alter table public.tasks add column if not exists stage text check (stage in ('started', 'working', 'waiting', 'help'));
alter table public.tasks add column if not exists last_update_at timestamptz;

create table if not exists public.task_updates (
  id       uuid primary key default gen_random_uuid(),
  gym_id   uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  task_id  uuid not null references public.tasks(id) on delete cascade,
  by_staff uuid not null default auth.uid() references public.staff(id) on delete cascade,
  kind     text not null default 'note' check (kind in ('note', 'started', 'working', 'waiting', 'help', 'done', 'reopened')),
  body     text check (body is null or length(body) <= 1000),
  at       timestamptz not null default now()
);
create index if not exists task_updates_task_idx on public.task_updates (task_id, at);

alter table public.task_updates enable row level security;
grant select, insert on public.task_updates to authenticated;
grant all on public.task_updates to service_role;

-- you see the updates of tasks you can see (the tasks policy applies inside)
drop policy if exists task_updates_read on public.task_updates;
create policy task_updates_read on public.task_updates for select to authenticated
  using (gym_id = my_gym_id() and exists (select 1 from tasks t where t.id = task_id));
drop policy if exists task_updates_insert on public.task_updates;
create policy task_updates_insert on public.task_updates for insert to authenticated
  with check (gym_id = my_gym_id() and by_staff = auth.uid()
              and exists (select 1 from tasks t where t.id = task_id
                            and (t.status = 'open' or task_updates.kind in ('done', 'reopened'))
                            and (t.assigned_to = auth.uid() or t.created_by = auth.uid() or is_owner() or manages_staff(t.assigned_to))));

insert into public.notification_kinds (kind, default_roles, personal) values ('task_update', '{}', true)
on conflict (kind) do update set personal = true;

-- keep the task's stage in step, and tell the other side
create or replace function public.task_update_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; who text; lbl text;
begin
  select * into t from tasks where id = new.task_id;
  if not found then return new; end if;
  update tasks set last_update_at = new.at,
         stage = case when new.kind in ('started', 'working', 'waiting', 'help') and new.by_staff = t.assigned_to then new.kind
                      when new.kind in ('done', 'reopened') then null else stage end
   where id = t.id;
  select full_name into who from staff where id = new.by_staff;
  lbl := case new.kind when 'started' then 'started' when 'working' then 'is working on' when 'waiting' then 'is waiting on'
                       when 'help' then 'needs help with' when 'done' then 'finished' when 'reopened' then 'reopened'
                       else case when new.by_staff = t.assigned_to then 'updated' else 'replied on' end end;
  perform notify(t.gym_id, 'task_update',
    format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
    coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id,
    case when new.by_staff = t.assigned_to then t.created_by else t.assigned_to end);
  return new;
end $$;
drop trigger if exists task_updates_after on public.task_updates;
create trigger task_updates_after after insert on public.task_updates for each row execute function public.task_update_after();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'task_updates') then
    alter publication supabase_realtime add table public.task_updates;
  end if;
end $$;

notify pgrst, 'reload schema';


-- ===== 073_task_ask_update.sql =====
-- 073: "Ask for update" on tasks. Run after 072. Safe to run again.
-- The giver (or the administrator / manager) asks for an update: the staff member is told.
-- When the staff member then posts an update, the task giver AND everyone who asked are told.

alter table public.task_updates drop constraint if exists task_updates_kind_check;
alter table public.task_updates add constraint task_updates_kind_check
  check (kind in ('note', 'started', 'working', 'waiting', 'help', 'done', 'reopened', 'ask'));

create or replace function public.task_update_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; who text; lbl text; r uuid; last_mine timestamptz;
begin
  select * into t from tasks where id = new.task_id;
  if not found then return new; end if;
  update tasks set last_update_at = case when new.kind = 'ask' then last_update_at else new.at end,
         stage = case when new.kind in ('started', 'working', 'waiting', 'help') and new.by_staff = t.assigned_to then new.kind
                      when new.kind in ('done', 'reopened') then null else stage end
   where id = t.id;
  select full_name into who from staff where id = new.by_staff;

  if new.kind = 'ask' then
    perform notify(t.gym_id, 'task_update', format('%s asked for an update: %s', coalesce(who, 'Staff'), left(t.title, 80)),
      coalesce(nullif(new.body, ''), 'Open Tasks and tap Update.'), 'tasks', 'tu:' || new.id, t.assigned_to);
    return new;
  end if;

  lbl := case new.kind when 'started' then 'started' when 'working' then 'is working on' when 'waiting' then 'is waiting on'
                       when 'help' then 'needs help with' when 'done' then 'finished' when 'reopened' then 'reopened'
                       else case when new.by_staff = t.assigned_to then 'updated' else 'replied on' end end;

  if new.by_staff = t.assigned_to then
    -- the giver, plus anyone who asked for an update since this person last posted
    select max(at) into last_mine from task_updates where task_id = t.id and by_staff = t.assigned_to and id <> new.id;
    for r in
      select distinct x from (
        select t.created_by as x
        union select u.by_staff from task_updates u
         where u.task_id = t.id and u.kind = 'ask' and u.at > coalesce(last_mine, '-infinity'::timestamptz)) q
      where x is not null and x <> t.assigned_to
    loop
      perform notify(t.gym_id, 'task_update', format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
        coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id, r);
    end loop;
  else
    perform notify(t.gym_id, 'task_update', format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
      coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id, t.assigned_to);
  end if;
  return new;
end $$;

-- only the giver, the administrator or the staff member's manager may ask
drop policy if exists task_updates_insert on public.task_updates;
create policy task_updates_insert on public.task_updates for insert to authenticated
  with check (gym_id = my_gym_id() and by_staff = auth.uid()
              and exists (select 1 from tasks t where t.id = task_id
                            and (t.status = 'open' or task_updates.kind in ('done', 'reopened'))
                            and (case when task_updates.kind = 'ask' then t.assigned_to <> auth.uid() and (t.created_by = auth.uid() or is_owner() or manages_staff(t.assigned_to))
                                      else t.assigned_to = auth.uid() or t.created_by = auth.uid() or is_owner() or manages_staff(t.assigned_to) end)));

notify pgrst, 'reload schema';


-- ===== 074_fee_tasks.sql =====
-- 074: Fees Due → assign a reminder to a staff member as a task. Run after 011 and 072. Safe to run again.
-- A task can point at a member (kind 'fee'). When that member pays (renewal or balance), their open fee
-- tasks close by themselves with "Paid Rs …", and the person who gave the task is told.

alter table public.tasks add column if not exists member_id uuid references public.members(id) on delete set null;
alter table public.tasks add column if not exists kind text check (kind in ('fee'));
create index if not exists tasks_member_open_idx on public.tasks (member_id) where status = 'open';

create or replace function public.fee_tasks_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks;
begin
  for t in select * from tasks where member_id = new.member_id and kind = 'fee' and status = 'open' loop
    update tasks set status = 'done', done_at = now(), reply = coalesce(reply, format('Paid Rs %s (receipt %s)', to_char(new.amount, 'FM999,999,990'), new.receipt_no))
     where id = t.id;
    begin
      insert into task_updates (gym_id, task_id, by_staff, kind, body)
      values (t.gym_id, t.id, t.assigned_to, 'done', format('Paid Rs %s at the desk (receipt %s). Closed by itself.', to_char(new.amount, 'FM999,999,990'), new.receipt_no));
    exception when undefined_table then null;        -- 072 not run: the task still closes
    end;
  end loop;
  return new;
end $$;
drop trigger if exists payments_fee_tasks on public.payments;
create trigger payments_fee_tasks after insert on public.payments for each row execute function public.fee_tasks_paid();

-- don't tell the giver twice when a task is closed
create or replace function public.task_update_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; who text; lbl text; r uuid; last_mine timestamptz;
begin
  select * into t from tasks where id = new.task_id;
  if not found then return new; end if;
  update tasks set last_update_at = case when new.kind = 'ask' then last_update_at else new.at end,
         stage = case when new.kind in ('started', 'working', 'waiting', 'help') and new.by_staff = t.assigned_to then new.kind
                      when new.kind in ('done', 'reopened') then null else stage end
   where id = t.id;
  select full_name into who from staff where id = new.by_staff;

  if new.kind = 'done' then return new; end if;     -- "Task done" already tells the giver (012)

  if new.kind = 'ask' then
    perform notify(t.gym_id, 'task_update', format('%s asked for an update: %s', coalesce(who, 'Staff'), left(t.title, 80)),
      coalesce(nullif(new.body, ''), 'Open Tasks and tap Update.'), 'tasks', 'tu:' || new.id, t.assigned_to);
    return new;
  end if;

  lbl := case new.kind when 'started' then 'started' when 'working' then 'is working on' when 'waiting' then 'is waiting on'
                       when 'help' then 'needs help with' when 'done' then 'finished' when 'reopened' then 'reopened'
                       else case when new.by_staff = t.assigned_to then 'updated' else 'replied on' end end;

  if new.by_staff = t.assigned_to then
    -- the giver, plus anyone who asked for an update since this person last posted
    select max(at) into last_mine from task_updates where task_id = t.id and by_staff = t.assigned_to and id <> new.id;
    for r in
      select distinct x from (
        select t.created_by as x
        union select u.by_staff from task_updates u
         where u.task_id = t.id and u.kind = 'ask' and u.at > coalesce(last_mine, '-infinity'::timestamptz)) q
      where x is not null and x <> t.assigned_to
    loop
      perform notify(t.gym_id, 'task_update', format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
        coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id, r);
    end loop;
  else
    perform notify(t.gym_id, 'task_update', format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
      coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id, t.assigned_to);
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';


-- ===== 075_locker_dates.sql =====
-- 075: a locker's own period (separate from the membership). Run after 070 and 071. Safe to run again.
-- Give or renew a locker for whole months, or for chosen dates (from … to …). The fee is taken as before.

-- fee check against the list fee for the period (whole months: fee x months; chosen dates: fee x days / 30)
create or replace function public.locker_take_rent2(me staff, l lockers, u locker_uses, p_list numeric, p_amount numeric, p_method public.payment_method,
  p_ref text, p_recv uuid, p_what text) returns sales
language plpgsql security definer set search_path = public as $$
declare s sales; recv staff; mem members; list numeric := coalesce(p_list, 0);
begin
  if coalesce(p_amount, 0) <= 0 then return null; end if;
  select * into recv from staff where id = coalesce(p_recv, auth.uid()) and gym_id = me.gym_id;
  if not found then recv := me; end if;
  if u.member_id is not null then select * into mem from members where id = u.member_id; end if;
  insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by)
  values (me.gym_id, 'locker',
          format('Locker %s · %s · %s', l.number, p_what, coalesce(mem.full_name, u.holder_name, 'holder')),
          p_amount, coalesce(p_method, 'cash'), u.member_id, coalesce(l.section, mem.section), nullif(trim(p_ref), ''), recv.id)
  returning * into s;
  if me.role = 'front_desk' and list > 0 and p_amount <> list then
    perform notify(me.gym_id, 'locker_price', format('Locker rent changed on receipt S%s', s.receipt_no),
      format('Locker %s: Rs %s instead of Rs %s · by %s', l.number, to_char(p_amount, 'FM999,999,990'), to_char(list, 'FM999,999,990'), me.full_name),
      'lockers', 'lockerprice:' || s.id, null, coalesce(l.section, mem.section)::text);
  end if;
  return s;
end $$;
revoke all on function public.locker_take_rent2(staff, lockers, locker_uses, numeric, numeric, public.payment_method, text, uuid, text) from public, anon, authenticated;

drop function if exists public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid);
create or replace function public.locker_assign(p_locker uuid, p_member uuid default null, p_name text default null, p_months int default 1,
  p_amount numeric default null, p_method public.payment_method default 'cash', p_ref text default null, p_deposit numeric default 0,
  p_note text default null, p_recv uuid default null, p_staff uuid default null, p_start date default null, p_until date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; mem members; st staff; today date := gym_today();
  mo int := greatest(coalesce(p_months, 0), 0); d0 date := coalesce(p_start, gym_today()); d1 date; what text; lst numeric;
begin
  select * into l from lockers where id = p_locker and gym_id = me.gym_id for update;
  perform locker_check(me, l);
  if not l.active then raise exception 'Locker % has been removed', l.number; end if;
  if l.out_of_order then raise exception 'Locker % is marked out of order', l.number; end if;
  if exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then raise exception 'Locker % is already taken', l.number; end if;
  if d0 < today - 62 or d0 > today + 62 then raise exception 'The locker start date must be within two months of today'; end if;

  if p_staff is not null then                        -- staff: free, no receipt
    select * into st from staff where id = p_staff and gym_id = me.gym_id and active;
    if not found then raise exception 'Staff member not found'; end if;
    insert into locker_uses (gym_id, locker_id, staff_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
    values (me.gym_id, l.id, st.id, st.full_name, d0, null, greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
    returning * into u;
    return jsonb_build_object('use', to_jsonb(u), 'sale', null);
  end if;

  if p_member is not null then
    select * into mem from members where id = p_member and gym_id = me.gym_id;
    if not found then raise exception 'Member not found'; end if;
  elsif nullif(trim(p_name), '') is null then
    raise exception 'Choose a member or a staff member';
  end if;
  if p_until is not null then
    if p_until < d0 then raise exception 'The locker end date is before its start date'; end if;
    if p_until > d0 + 400 then raise exception 'Give a locker for at most about a year at a time'; end if;
    d1 := p_until; what := to_char(d0, 'FMDD Mon') || ' – ' || to_char(d1, 'FMDD Mon YYYY');
  elsif mo > 0 then
    d1 := (d0 + make_interval(months => mo))::date - 1; what := mo || ' month' || case when mo = 1 then '' else 's' end;
  end if;
  if l.rent > 0 and d1 is null then raise exception 'Locker % has a fee of Rs % a month: choose how long', l.number, to_char(l.rent, 'FM999,999,990'); end if;
  lst := case when p_until is not null then round(l.rent * (d1 - d0 + 1) / 30.0) else l.rent * mo end;
  insert into locker_uses (gym_id, locker_id, member_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
  values (me.gym_id, l.id, p_member, case when p_member is null then trim(p_name) end, d0, d1,
          greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
  returning * into u;
  s := locker_take_rent2(me, l, u, lst, coalesce(p_amount, lst), p_method, p_ref, p_recv, coalesce(what, 'locker'));
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;
grant execute on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid, date, date) to authenticated;
revoke all on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid, date, date) from anon;

drop function if exists public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid);
create or replace function public.locker_renew(p_use uuid, p_months int default 1, p_amount numeric default null, p_method public.payment_method default 'cash',
  p_ref text default null, p_recv uuid default null, p_until date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 1); fromd date; d1 date; what text; lst numeric;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  if u.staff_id is not null then raise exception 'Staff lockers have no fee'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  fromd := case when u.paid_until is not null and u.paid_until >= today - 1 then u.paid_until + 1 else today end;   -- late: counts from today
  if p_until is not null then
    if p_until < fromd then raise exception 'Choose an end date after %', to_char(fromd - 1, 'FMDD Mon YYYY'); end if;
    if p_until > fromd + 400 then raise exception 'Renew a locker for at most about a year at a time'; end if;
    d1 := p_until; what := 'till ' || to_char(d1, 'FMDD Mon YYYY');
  else
    d1 := (fromd + make_interval(months => mo))::date - 1; what := mo || ' more month' || case when mo = 1 then '' else 's' end;
  end if;
  lst := case when p_until is not null then round(l.rent * (d1 - fromd + 1) / 30.0) else l.rent * mo end;
  update locker_uses set paid_until = d1 where id = u.id returning * into u;
  s := locker_take_rent2(me, l, u, lst, coalesce(p_amount, lst), p_method, p_ref, p_recv, what);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;
grant execute on function public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid, date) to authenticated;
revoke all on function public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid, date) from anon;

notify pgrst, 'reload schema';


-- ===== 076_my_workout.sql =====
-- 076: "My workout" for the administrator. Safe to run again.
--
-- The administrator gets a private, hidden member profile linked to their own login, so the same
-- workout plan, workout log, food diary and progress screens members use work for them, inside the staff app.
--   • is_self: the profile is hidden from every other staff member, never counts in totals (is_test),
--     never sends "new member" notifications, and its login link can't be changed or switched off.
--   • my_workout_profile() makes it the first time and returns it.

alter table public.members add column if not exists is_self boolean not null default false;
create unique index if not exists members_one_self_per_user on public.members (user_id) where is_self;

-- other staff never see it
drop policy if exists members_staff_read on public.members;
create policy members_staff_read on public.members for select to authenticated
  using (gym_id = my_gym_id()
         and (not is_self or user_id = auth.uid())
         and (is_boss() or desk_ok(section) or (has_role('{trainer}') and (pt_trainer = auth.uid() or has_pt_request(id)))));

-- no "New member registered" for it
create or replace function public.notify_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  if coalesce((j->>'is_self')::boolean, false) then return new; end if;
  if (j->>'registration_status') = 'pending' then
    perform notify(new.gym_id, 'pending_approval', 'Registration waiting for approval',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'pend:' || new.id, null, j->>'section');
  else
    perform notify(new.gym_id, 'new_member', 'New member registered',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'new:' || new.id, null, j->>'section');
  end if;
  return new;
end $$;

-- its login link, test flag and self flag stay as they are
create or replace function public.guard_self_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_self and coalesce(current_setting('gg.self', true), '') <> '1'
     and (new.user_id, new.app_login, new.is_self, new.is_test, new.active) is distinct from (old.user_id, old.app_login, old.is_self, old.is_test, old.active) then
    raise exception 'This is a private workout profile; its login can''t be changed here';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_self on public.members;
create trigger members_guard_self before update on public.members for each row execute function public.guard_self_member();

create or replace function public.my_workout_profile() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me staff; m members; today date;
begin
  select * into me from staff where id = auth.uid() and active;
  if not found or me.role <> 'owner' then raise exception 'My workout is for the administrator' using errcode = '42501'; end if;
  today := (now() at time zone coalesce((select timezone from gyms where id = me.gym_id), 'Asia/Karachi'))::date;
  select * into m from members where user_id = auth.uid() and is_self;
  if not found then
    if exists (select 1 from members where user_id = auth.uid()) then
      raise exception 'Your login is already linked to a member profile' using errcode = '23505';
    end if;
    perform set_config('gg.self', '1', true);
    perform set_config('gg.x', '1', true);
    insert into members (gym_id, user_id, member_code, full_name, phone, section, join_date, active, registration_status,
                         app_login, is_test, is_self, pt_active, pt_trainer, app_access)
    values (me.gym_id, auth.uid(), 'ME-' || upper(left(replace(auth.uid()::text, '-', ''), 4)), me.full_name, null,
            coalesce(me.section, 'gents'), today, true, 'approved',
            true, true, true, true, auth.uid(), '{"workout": true, "diet": true, "progress": true, "log": true}'::jsonb)
    returning * into m;
  end if;
  -- Giants Plus on, whatever the gym's Plus setting (extras: videos, workout log, nutrition)
  if not exists (select 1 from member_plus where member_id = m.id and end_date >= today) then
    insert into member_plus (gym_id, member_id, start_date, end_date, months, amount, created_by)
    values (m.gym_id, m.id, today, date '2099-12-31', 24, 0, auth.uid());
  end if;
  return jsonb_build_object('member_id', m.id, 'name', m.full_name, 'code', m.member_code);
end $$;
revoke all on function public.my_workout_profile() from public, anon;
grant execute on function public.my_workout_profile() to authenticated;

notify pgrst, 'reload schema';


-- ===== 077_desk_fee_edits.sql =====
-- =====================================================================
-- Giants Gym: receptionists and managers can edit fees and receipts
--   • A membership's fee, admission fee and dates, and a payment's
--     amount, mode, date, plan and "received by" can now be corrected by
--     the administrator, managers and receptionists (their own section).
--   • Anyone other than the administrator must give a reason.
--   • Every edit is kept in fee_edits (before → after, who, why), and the
--     administrator and managers get a notification ("Fee or receipt edited").
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 076 first. Safe to run again.)
-- =====================================================================

create table if not exists public.fee_edits (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  member_id uuid references public.members(id) on delete cascade,
  kind text not null check (kind in ('payment', 'fee')),
  payment_id uuid references public.payments(id) on delete set null,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  receipt_no text,
  edited_by uuid references public.staff(id) on delete set null,
  before jsonb not null,
  after jsonb not null,
  summary text not null,
  reason text,
  edited_at timestamptz not null default now()
);
create index if not exists fee_edits_member on public.fee_edits (member_id, edited_at desc);
alter table public.fee_edits enable row level security;
drop policy if exists fee_edits_read on public.fee_edits;
create policy fee_edits_read on public.fee_edits for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or edited_by = auth.uid()));
revoke insert, update, delete on public.fee_edits from anon, authenticated;
grant select on public.fee_edits to authenticated;

insert into public.notification_kinds (kind, default_roles, personal)
values ('fee_edited', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- The lock from 023 still stops plain updates; these two functions are the way in.
create or replace function public.lock_subscription_edits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes'
     or current_setting('gg.fee_edit', true) = '1' then return new; end if;
  if (new.start_date, new.end_date, new.price, new.admission_fee, new.plan_id)
     is distinct from (old.start_date, old.end_date, old.price, old.admission_fee, old.plan_id) then
    raise exception 'Only the administrator can change a membership''s dates or fees';
  end if;
  return new;
end $$;

-- who may edit this member's money: administrator, manager, or a receptionist of the member's section
create or replace function public.can_edit_fee(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = p_member and m.gym_id = my_gym_id()
                 and (is_boss() or desk_ok(m.section)))
$$;

create or replace function public.fee_edit_log(p_gym uuid, p_member uuid, p_kind text, p_pay uuid, p_sub uuid, p_no text,
                                               p_before jsonb, p_after jsonb, p_summary text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare who staff; m members;
begin
  select * into who from staff where id = auth.uid();
  select * into m from members where id = p_member;
  insert into fee_edits (gym_id, member_id, kind, payment_id, subscription_id, receipt_no, edited_by, before, after, summary, reason)
  values (p_gym, p_member, p_kind, p_pay, p_sub, p_no, auth.uid(), p_before, p_after, p_summary, nullif(trim(p_reason), ''));
  perform notify(p_gym, 'fee_edited',
    format('%s edited %s', coalesce(who.full_name, 'Staff'), case when p_kind = 'payment' then 'receipt ' || coalesce(p_no, '') else 'a fee' end),
    format('%s%s · %s%s', coalesce(m.full_name, 'Member'), coalesce(' (' || m.member_code || ')', ''), p_summary,
           coalesce(' · Reason: ' || nullif(trim(p_reason), ''), '')),
    'member:' || p_member, 'fee_edit:' || gen_random_uuid());
end $$;
revoke all on function public.fee_edit_log(uuid, uuid, text, uuid, uuid, text, jsonb, jsonb, text, text) from public, anon, authenticated;

-- money as "Rs 5,000"
create or replace function public.rs(n numeric) returns text language sql immutable as $$ select 'Rs ' || to_char(coalesce(n, 0), 'FM999,999,990') $$;

/* ---------- a payment (receipt) ---------- */
create or replace function public.edit_payment(p_payment uuid, p_amount numeric, p_method text, p_paid_on date,
                                               p_recv uuid, p_sub uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p payments; n payments; lbl jsonb := '{"cash":"Cash","jazzcash":"JazzCash","easypaisa":"Easypaisa","bank_transfer":"Bank transfer","card":"Card"}';
        parts text[] := '{}'; s text; sub_name text; day0 date; recv_name text;
begin
  select * into p from payments where id = p_payment and gym_id = my_gym_id();
  if not found then raise exception 'Receipt not found'; end if;
  if not can_edit_fee(p.member_id) then raise exception 'You can''t edit this receipt'; end if;
  if not is_owner() and coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason for the change'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount'; end if;
  if not (lbl ? p_method) then raise exception 'Choose the mode of payment'; end if;
  if p_paid_on > (now() at time zone 'Asia/Karachi')::date then raise exception 'The date can''t be in the future'; end if;
  if p_sub is not null and not exists (select 1 from subscriptions where id = p_sub and member_id = p.member_id) then raise exception 'That plan isn''t this member''s'; end if;
  if p_recv is not null and not exists (select 1 from staff where id = p_recv and gym_id = p.gym_id) then raise exception 'Choose who received it'; end if;
  day0 := (p.paid_at at time zone 'Asia/Karachi')::date;

  if p_amount <> p.amount then parts := parts || format('%s → %s', rs(p.amount), rs(p_amount)); end if;
  if p_method <> p.method::text then parts := parts || format('%s → %s', lbl->>p.method::text, lbl->>p_method); end if;
  if p_paid_on is not null and p_paid_on <> day0 then parts := parts || format('date %s → %s', to_char(day0, 'DD Mon YYYY'), to_char(p_paid_on, 'DD Mon YYYY')); end if;
  if p_recv is not null and p_recv is distinct from p.received_by then
    select full_name into recv_name from staff where id = p_recv; parts := parts || format('received by %s', coalesce(recv_name, 'staff')); end if;
  if p_sub is distinct from p.subscription_id then
    select coalesce(pl.name, 'plan') into sub_name from subscriptions su left join plans pl on pl.id = su.plan_id where su.id = p_sub;
    parts := parts || case when p_sub is null then 'no plan' else format('counted towards %s', sub_name) end; end if;
  if array_length(parts, 1) is null then return to_jsonb(p); end if;
  s := array_to_string(parts, ', ');

  update payments set amount = p_amount, method = p_method::payment_method,
         received_by = coalesce(p_recv, received_by), subscription_id = p_sub,
         verified_at = case when p_method <> p.method::text and p_method <> 'cash' then null else verified_at end,
         paid_at = case when p_paid_on is not null and p_paid_on <> day0 then (p_paid_on + time '12:00') at time zone 'Asia/Karachi' else paid_at end,
         time_unknown = case when p_paid_on is not null and p_paid_on <> day0 then true else time_unknown end,
         note = concat_ws(' · ', nullif(note, ''), format('Edited %s: %s%s', to_char(now() at time zone 'Asia/Karachi', 'DD/MM/YYYY'), s,
                          coalesce(' (' || nullif(trim(p_reason), '') || ')', '')))
   where id = p.id returning * into n;
  perform fee_edit_log(p.gym_id, p.member_id, 'payment', p.id, p.subscription_id, p.receipt_no::text,
    jsonb_build_object('amount', p.amount, 'method', p.method, 'paid_at', p.paid_at, 'received_by', p.received_by, 'subscription_id', p.subscription_id),
    jsonb_build_object('amount', n.amount, 'method', n.method, 'paid_at', n.paid_at, 'received_by', n.received_by, 'subscription_id', n.subscription_id),
    s, p_reason);
  return to_jsonb(n) || jsonb_build_object('summary', s);
end $$;
grant execute on function public.edit_payment(uuid, numeric, text, date, uuid, uuid, text) to authenticated;

/* ---------- a membership's fee and dates ---------- */
create or replace function public.edit_fee(p_sub uuid, p_start date, p_end date, p_price numeric, p_adm numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o subscriptions; n subscriptions; parts text[] := '{}'; s text; pl text;
begin
  select * into o from subscriptions where id = p_sub and gym_id = my_gym_id();
  if not found then raise exception 'Membership not found'; end if;
  if not can_edit_fee(o.member_id) then raise exception 'You can''t edit this membership'; end if;
  if not is_owner() and coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason for the change'; end if;
  if p_start is null or p_end is null then raise exception 'Choose the dates'; end if;
  if p_end < p_start then raise exception 'The end date is before the start date'; end if;
  if coalesce(p_price, 0) < 0 or coalesce(p_adm, 0) < 0 then raise exception 'A fee can''t be below zero'; end if;
  select name into pl from plans where id = o.plan_id;

  if p_start <> o.start_date or p_end <> o.end_date then
    parts := parts || format('dates %s – %s → %s – %s', to_char(o.start_date, 'DD Mon'), to_char(o.end_date, 'DD Mon YYYY'),
                             to_char(p_start, 'DD Mon'), to_char(p_end, 'DD Mon YYYY')); end if;
  if coalesce(p_price, o.price) <> o.price then parts := parts || format('plan fee %s → %s', rs(o.price), rs(p_price)); end if;
  if coalesce(p_adm, o.admission_fee, 0) <> coalesce(o.admission_fee, 0) then parts := parts || format('admission %s → %s', rs(o.admission_fee), rs(p_adm)); end if;
  if array_length(parts, 1) is null then return to_jsonb(o); end if;
  s := coalesce(pl, 'Plan') || ': ' || array_to_string(parts, ', ');

  perform set_config('gg.fee_edit', '1', true);
  update subscriptions set start_date = p_start, end_date = p_end,
         price = coalesce(p_price, price), admission_fee = coalesce(p_adm, admission_fee)
   where id = o.id returning * into n;
  perform set_config('gg.fee_edit', '', true);
  perform fee_edit_log(o.gym_id, o.member_id, 'fee', null, o.id, null,
    jsonb_build_object('start_date', o.start_date, 'end_date', o.end_date, 'price', o.price, 'admission_fee', o.admission_fee),
    jsonb_build_object('start_date', n.start_date, 'end_date', n.end_date, 'price', n.price, 'admission_fee', n.admission_fee),
    s, p_reason);
  return to_jsonb(n) || jsonb_build_object('summary', s);
end $$;
grant execute on function public.edit_fee(uuid, date, date, numeric, numeric, text) to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 078_plan_lengths.sql =====
-- =====================================================================
-- Giants Gym: plan lengths that match their names
--   Some plans named "3 Months", "6 Months", "12 Months" / "Yearly" were
--   saved with a length of 1 month, so picking them still gave 1 month.
--   This sets each such plan's length from its name, and moves the end
--   date of memberships that got the short 1-month length by mistake.
--   At the end it lists what it changed.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 077 first. Safe to run again: the second time it changes nothing.)
-- =====================================================================

-- the number of months a plan's name says, or null if it doesn't say
create or replace function public.plan_months_from_name(p_name text) returns int
language plpgsql immutable as $$
declare n text := lower(coalesce(p_name, '')); m text[];
begin
  if n ~ '\m(day|days|week|weeks|visit)\M' then return null; end if;
  m := regexp_match(n, '(\d+)\s*-?\s*(months?|mon|mnths?|mths?|m)\M');
  if m is not null then return least(36, m[1]::int); end if;
  m := regexp_match(n, '(\d+)\s*-?\s*(years?|yrs?)\M');
  if m is not null then return least(36, m[1]::int * 12); end if;
  if n ~ '\m(half[ -]?year(ly)?|six[ -]?months?|semi[ -]?annual)\M' then return 6; end if;
  if n ~ '\m(yearly|annual|annually|year)\M' then return 12; end if;
  if n ~ '\m(quarter|quarterly|three[ -]?months?)\M' then return 3; end if;
  return null;
end $$;

drop table if exists plan_fix;
create temp table plan_fix as
select p.id, p.name, coalesce(p.duration_months::text || ' month(s)', p.duration_days || ' days') as was,
       p.duration_months as old_months, p.duration_days as old_days, plan_months_from_name(p.name) as months
  from plans p
 where plan_months_from_name(p.name) is not null
   and coalesce(p.duration_months, 0) <> plan_months_from_name(p.name);

update plans p set duration_months = f.months, duration_days = f.months * 30
  from plan_fix f where p.id = f.id;

-- memberships on those plans that were given the old (wrong) length: give them the plan's real length
drop table if exists sub_fix;
create temp table sub_fix as
select s.id, m.full_name, m.member_code, f.name as plan, s.start_date, s.end_date as old_end,
       ((s.start_date + make_interval(months => f.months)) - interval '1 day')::date as new_end
  from subscriptions s join plan_fix f on f.id = s.plan_id join members m on m.id = s.member_id
 where not coalesce(s.cancelled, false)
   and (case when f.old_months is not null
             then s.end_date = ((s.start_date + make_interval(months => f.old_months)) - interval '1 day')::date
             else s.end_date = s.start_date + f.old_days - 1 end);

select set_config('gg.fee_edit', '1', false);
update subscriptions s set end_date = x.new_end from sub_fix x where s.id = x.id;
select set_config('gg.fee_edit', '', false);

-- what changed
select 'Plan' as what, name as "name", was || ' → ' || months || ' months' as change from plan_fix
union all
select 'Membership', full_name || coalesce(' (' || member_code || ')', '') || ' · ' || plan,
       'ends ' || to_char(old_end, 'DD Mon YYYY') || ' → ' || to_char(new_end, 'DD Mon YYYY') from sub_fix
order by 1 desc, 2;
-- No rows = nothing needed fixing.


-- ===== 079_fee_due_remove.sql =====
-- =====================================================================
-- Giants Gym: take a member off Fees Due when they're there by mistake
--   From a Fees Due card, "Remove…" lets the administrator, a manager or
--   the receptionist of that section say why:
--     • Already paid: enter the payment on the date it was paid (today or earlier)
--     • It's a payment already entered: count that payment towards the plan
--     • Nothing is owed: the fee was entered wrong, so lower it to what was paid
--     • Not renewing / added by mistake: hide them from Fees Due until they renew
--   Anyone but the administrator gives a reason. Each one is kept in
--   fee_edits and the administrator and managers are notified (077).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 078 first. Safe to run again.)
-- =====================================================================

create table if not exists public.fee_due_hidden (
  gym_id uuid not null references public.gyms(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  end_date date not null,                 -- hidden for this membership end; a renewal brings them back later
  reason text,
  hidden_by uuid references public.staff(id) on delete set null,
  hidden_at timestamptz not null default now(),
  primary key (member_id, end_date)
);
alter table public.fee_due_hidden enable row level security;
drop policy if exists fee_due_hidden_read on public.fee_due_hidden;
create policy fee_due_hidden_read on public.fee_due_hidden for select to authenticated
  using (gym_id = my_gym_id() and is_staff());
revoke insert, update, delete on public.fee_due_hidden from anon, authenticated;
grant select on public.fee_due_hidden to authenticated;

-- notification titles that say what happened
create or replace function public.fee_edit_log(p_gym uuid, p_member uuid, p_kind text, p_pay uuid, p_sub uuid, p_no text,
                                               p_before jsonb, p_after jsonb, p_summary text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare who staff; m members;
begin
  select * into who from staff where id = auth.uid();
  select * into m from members where id = p_member;
  insert into fee_edits (gym_id, member_id, kind, payment_id, subscription_id, receipt_no, edited_by, before, after, summary, reason)
  values (p_gym, p_member, p_kind, p_pay, p_sub, p_no, auth.uid(), p_before, p_after, p_summary, nullif(trim(p_reason), ''));
  perform notify(p_gym, 'fee_edited',
    format('%s %s', coalesce(who.full_name, 'Staff'),
           case when p_after ? 'hidden_until_end' then 'took a member off Fees Due'
                when p_kind = 'payment' and p_before = '{}'::jsonb then 'entered an earlier payment, receipt ' || coalesce(p_no, '')
                when p_kind = 'payment' then 'edited receipt ' || coalesce(p_no, '')
                else 'edited a fee' end),
    format('%s%s · %s%s', coalesce(m.full_name, 'Member'), coalesce(' (' || m.member_code || ')', ''), p_summary,
           coalesce(' · Reason: ' || nullif(trim(p_reason), ''), '')),
    'member:' || p_member, 'fee_edit:' || gen_random_uuid());
end $$;

-- what is still owed on one membership
create or replace function public.sub_owed(p_sub uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select greatest(0, s.price + coalesce(s.admission_fee, 0) - coalesce((select sum(amount) from payments x where x.subscription_id = s.id), 0))
    from subscriptions s where s.id = p_sub
$$;

create or replace function public.fee_due_remove(p_member uuid, p_mode text, p_reason text default null,
    p_amount numeric default null, p_method text default 'cash', p_date date default null,
    p_payment uuid default null, p_paper text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m members; sub subscriptions; pay payments; owed numeric; cut numeric; left_ numeric; s text; parts text[] := '{}';
        today date := (now() at time zone 'Asia/Karachi')::date; last_end date;
        lbl jsonb := '{"cash":"Cash","jazzcash":"JazzCash","easypaisa":"Easypaisa","bank_transfer":"Bank transfer","card":"Card"}';
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not can_edit_fee(p_member) then raise exception 'You can''t change this member''s fees'; end if;
  if p_mode <> 'unhide' and not is_owner() and coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason'; end if;

  -- the oldest membership that still has something owed
  select * into sub from subscriptions su where su.member_id = p_member and not su.cancelled and sub_owed(su.id) > 0
   order by su.start_date limit 1;

  if p_mode = 'paid' then
    if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount'; end if;
    if not (lbl ? coalesce(p_method, '')) then raise exception 'Choose the mode of payment'; end if;
    if p_date is null or p_date > today then raise exception 'Choose the date it was paid (today or earlier)'; end if;
    if sub.id is null then select * into sub from subscriptions su where su.member_id = p_member and not su.cancelled order by su.end_date desc limit 1; end if;
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, paid_at, time_unknown, paper_receipt_no, note)
    values (m.gym_id, m.id, sub.id, p_amount, p_method::payment_method, auth.uid(),
            case when p_date = today then now() else (p_date + time '12:00') at time zone 'Asia/Karachi' end, p_date <> today,
            nullif(trim(p_paper), ''),
            concat_ws(' · ', 'Paid ' || case when p_date = today then 'today' else 'on ' || to_char(p_date, 'DD Mon YYYY') end || ', entered from Fees Due',
                      nullif(trim(p_reason), '')))
    returning * into pay;
    s := format('Already paid: %s by %s on %s (receipt %s)', rs(p_amount), lbl->>p_method, to_char(p_date, 'DD Mon YYYY'), pay.receipt_no);
    perform fee_edit_log(m.gym_id, m.id, 'payment', pay.id, sub.id, pay.receipt_no::text, '{}'::jsonb,
      jsonb_build_object('amount', pay.amount, 'method', pay.method, 'paid_at', pay.paid_at), s, p_reason);
    return jsonb_build_object('summary', s, 'receipt_no', pay.receipt_no, 'payment_id', pay.id);

  elsif p_mode = 'link' then
    select * into pay from payments where id = p_payment and member_id = p_member;
    if not found then raise exception 'Payment not found'; end if;
    if sub.id is null then raise exception 'Nothing is owed on any plan'; end if;
    update payments set subscription_id = sub.id,
           note = concat_ws(' · ', nullif(note, ''), 'Counted towards the plan from Fees Due' || coalesce(' (' || nullif(trim(p_reason), '') || ')', ''))
     where id = pay.id;
    s := format('Receipt %s (%s, %s) now counts towards %s', pay.receipt_no, rs(pay.amount), to_char(pay.paid_at at time zone 'Asia/Karachi', 'DD Mon YYYY'),
                coalesce((select name from plans where id = sub.plan_id), 'the plan'));
    perform fee_edit_log(m.gym_id, m.id, 'payment', pay.id, sub.id, pay.receipt_no::text,
      jsonb_build_object('subscription_id', pay.subscription_id), jsonb_build_object('subscription_id', sub.id), s, p_reason);
    return jsonb_build_object('summary', s);

  elsif p_mode = 'nothing_owed' then
    if sub.id is null then raise exception 'Nothing is owed'; end if;
    perform set_config('gg.fee_edit', '1', true);
    for sub in select * from subscriptions su where su.member_id = p_member and not su.cancelled and sub_owed(su.id) > 0 order by su.start_date loop
      owed := sub_owed(sub.id);
      cut := least(owed, sub.price); left_ := owed - cut;
      update subscriptions set price = price - cut, admission_fee = greatest(0, coalesce(admission_fee, 0) - left_) where id = sub.id;
      parts := parts || format('%s: %s → %s', coalesce((select name from plans where id = sub.plan_id), 'Plan'),
                               rs(sub.price + coalesce(sub.admission_fee, 0)), rs(sub.price + coalesce(sub.admission_fee, 0) - owed));
      perform fee_edit_log(m.gym_id, m.id, 'fee', null, sub.id, null,
        jsonb_build_object('price', sub.price, 'admission_fee', sub.admission_fee),
        jsonb_build_object('price', sub.price - cut, 'admission_fee', greatest(0, coalesce(sub.admission_fee, 0) - left_)),
        'Nothing owed (fee was entered wrong). ' || parts[array_length(parts, 1)], p_reason);
    end loop;
    perform set_config('gg.fee_edit', '', true);
    return jsonb_build_object('summary', 'Nothing owed: ' || array_to_string(parts, ', '));

  elsif p_mode = 'hide' then
    select max(end_date) into last_end from subscriptions where member_id = p_member and not cancelled;
    if last_end is null then raise exception 'This member has no membership'; end if;
    insert into fee_due_hidden (gym_id, member_id, end_date, reason, hidden_by)
    values (m.gym_id, m.id, last_end, nullif(trim(p_reason), ''), auth.uid())
    on conflict (member_id, end_date) do update set reason = excluded.reason, hidden_by = excluded.hidden_by, hidden_at = now();
    s := format('Removed from Fees Due (membership ends %s)', to_char(last_end, 'DD Mon YYYY'));
    perform fee_edit_log(m.gym_id, m.id, 'fee', null, null, null, '{}'::jsonb, jsonb_build_object('hidden_until_end', last_end), s, p_reason);
    return jsonb_build_object('summary', s);

  elsif p_mode = 'unhide' then
    delete from fee_due_hidden where member_id = p_member;
    return jsonb_build_object('summary', 'Back on Fees Due');
  end if;
  raise exception 'Unknown choice';
end $$;
grant execute on function public.fee_due_remove(uuid, text, text, numeric, text, date, uuid, text) to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 080_public_holidays.sql =====
-- =====================================================================
-- Giants Gym: public holidays for staff
--   In Staff → Leave, the administrator or a manager adds a public holiday
--   (Eid, 14 August, …): one or more days, and whether the gym is closed
--   the whole day, half the day, or only in gents or ladies time.
--   They choose which staff it applies to. Each of them gets paid leave
--   for those days (not marked absent, no salary cut, no "not checked in"
--   alert) and a notification.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 079 first. Safe to run again.)
-- =====================================================================

create table if not exists public.gym_holidays (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  from_date  date not null,
  to_date    date not null,
  closed     text not null default 'full' check (closed in ('full', 'half', 'gents', 'ladies')),
  part       text check (part in ('morning', 'evening')),        -- for a half day
  paid       boolean not null default true,
  note       text,
  created_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (to_date >= from_date and to_date - from_date <= 31)
);
create index if not exists gym_holidays_gym on public.gym_holidays (gym_id, from_date desc);
alter table public.gym_holidays enable row level security;
drop policy if exists gym_holidays_read on public.gym_holidays;
create policy gym_holidays_read on public.gym_holidays for select to authenticated using (gym_id = my_gym_id() and is_staff());
revoke insert, update, delete on public.gym_holidays from anon, authenticated;
grant select on public.gym_holidays to authenticated;

alter table public.staff_leave add column if not exists holiday_id uuid references public.gym_holidays(id) on delete cascade;
create index if not exists staff_leave_holiday on public.staff_leave (holiday_id);

-- "Eid ul Fitr · gym closed in gents time"
create or replace function public.holiday_label(h gym_holidays) returns text language sql immutable as $$
  select h.name || case h.closed when 'full' then '' when 'half' then ' · half day' || coalesce(' (' || h.part || ')', '')
                                 when 'gents' then ' · gents time closed' else ' · ladies time closed' end
$$;

-- add or change a public holiday and who it applies to (administrator or manager)
create or replace function public.holiday_save(p_id uuid, p_name text, p_from date, p_to date, p_closed text, p_part text,
                                               p_paid boolean, p_note text, p_staff uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare h gym_holidays; g uuid := my_gym_id(); sid uuid; days text;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can add public holidays'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Write the name of the holiday'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose the dates'; end if;
  if p_to - p_from > 31 then raise exception 'A holiday can be up to a month long'; end if;
  if p_closed not in ('full', 'half', 'gents', 'ladies') then raise exception 'Choose when the gym is closed'; end if;
  if coalesce(array_length(p_staff, 1), 0) = 0 then raise exception 'Choose the staff it applies to'; end if;
  if exists (select 1 from unnest(p_staff) x where not exists (select 1 from staff s where s.id = x and s.gym_id = g)) then
    raise exception 'Choose staff from this gym'; end if;

  if p_id is null then
    insert into gym_holidays (gym_id, name, from_date, to_date, closed, part, paid, note, created_by)
    values (g, trim(p_name), p_from, p_to, p_closed, case when p_closed = 'half' then p_part end, coalesce(p_paid, true), nullif(trim(p_note), ''), auth.uid())
    returning * into h;
  else
    update gym_holidays set name = trim(p_name), from_date = p_from, to_date = p_to, closed = p_closed,
           part = case when p_closed = 'half' then p_part end, paid = coalesce(p_paid, true), note = nullif(trim(p_note), '')
     where id = p_id and gym_id = g returning * into h;
    if not found then raise exception 'Holiday not found'; end if;
  end if;

  days := case when h.from_date = h.to_date then to_char(h.from_date, 'DD Mon') else to_char(h.from_date, 'DD Mon') || ' – ' || to_char(h.to_date, 'DD Mon') end;
  -- staff taken off it lose the leave; new ones get it and are told
  delete from staff_leave where holiday_id = h.id and not (staff_id = any (p_staff));
  update staff_leave set from_date = h.from_date, to_date = h.to_date, paid = h.paid, reason = 'Public holiday: ' || holiday_label(h)
   where holiday_id = h.id;
  foreach sid in array p_staff loop
    if not exists (select 1 from staff_leave where holiday_id = h.id and staff_id = sid) then
      insert into staff_leave (staff_id, gym_id, from_date, to_date, paid, reason, status, decided_by, decided_at, holiday_id)
      values (sid, g, h.from_date, h.to_date, h.paid, 'Public holiday: ' || holiday_label(h), 'approved', auth.uid(), now(), h.id);
      perform notify(g, 'leave_decided', 'Public holiday: ' || h.name,
        days || case h.closed when 'full' then ' · gym closed, you''re off' when 'half' then ' · half day, you''re off' else ' · you''re off' end
             || case when h.paid then ' (paid)' else ' (unpaid)' end,
        'mywork', 'holiday:' || h.id || ':' || sid, sid);
    end if;
  end loop;
  return h.id;
end $$;
grant execute on function public.holiday_save(uuid, text, date, date, text, text, boolean, text, uuid[]) to authenticated;

create or replace function public.holiday_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can remove public holidays'; end if;
  delete from gym_holidays where id = p_id and gym_id = my_gym_id();   -- its leave goes with it
end $$;
grant execute on function public.holiday_delete(uuid) to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 081_shop_photos.sql =====
-- =====================================================================
-- Giants Gym: a picture for each shop item
--   The administrator, a manager or a receptionist can attach a photo to a
--   shop item. It shows on the Shop cards in the staff app and in the
--   members' Giants Shop.
--   Photos are kept in a storage folder "shop-photos" that anyone can view
--   (they are product pictures); only staff of the gym can add or remove them.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 080 first. Safe to run again.)
-- =====================================================================

alter table public.shop_items add column if not exists photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-photos', 'shop-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- staff who handle the shop may add / replace / remove photos in their own gym's folder
drop policy if exists shop_photos_insert on storage.objects;
drop policy if exists shop_photos_update on storage.objects;
drop policy if exists shop_photos_delete on storage.objects;
create policy shop_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text
              and exists (select 1 from public.staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')));
create policy shop_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text
         and exists (select 1 from public.staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')));
create policy shop_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text
         and exists (select 1 from public.staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')));

-- set or clear an item's photo
create or replace function public.shop_item_photo(p_item uuid, p_path text) returns text
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if not exists (select 1 from staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')) then
    raise exception 'Only the administrator, a manager or a receptionist can change shop photos'; end if;
  if p_path is not null and split_part(p_path, '/', 1) <> my_gym_id()::text then raise exception 'That photo isn''t in this gym''s folder'; end if;
  select photo_path into old from shop_items where id = p_item and gym_id = my_gym_id();
  if not found then raise exception 'Item not found'; end if;
  update shop_items set photo_path = nullif(trim(p_path), '') where id = p_item;
  return old;                                   -- the app removes the old file
end $$;
grant execute on function public.shop_item_photo(uuid, text) to authenticated;

-- members' Giants Shop: same as 066, plus the photo
create or replace function public.member_shop() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'name', i.name, 'category', i.category, 'note', i.note, 'unit', i.unit,
            'price', i.price,
            'now', shop_offer_price(i),
            'offer_type', case when shop_offer_price(i) < i.price then i.offer_type end,
            'offer_value', case when shop_offer_price(i) < i.price then i.offer_value end,
            'offer_until', case when shop_offer_price(i) < i.price then i.offer_until end,
            'photo', i.photo_path,
            'state', case when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
          order by (i.stock <= 0), i.category, i.name), '[]'::jsonb)
    from shop_items i
   where i.gym_id = m.gym_id and i.active
     and (i.section is null or m.section is null or i.section = m.section));
end $$;
revoke all on function public.member_shop() from public, anon;
grant execute on function public.member_shop() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 082_shop_photos_fix.sql =====
-- =====================================================================
-- Giants Gym: fix for shop pictures ("You don't have permission to do that")
--   081 let staff add and remove shop pictures but left out the permission
--   to read the folder's file list, which saving, replacing and removing need.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 081 first. Safe to run again.)
-- =====================================================================

drop policy if exists shop_photos_read on storage.objects;
create policy shop_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());

-- Done. You should see "Success. No rows returned".


-- ===== 083_security_tidy.sql =====
-- =====================================================================
-- Giants Gym: security tidy-up before members start
--   Some helper functions could be called directly from outside the app.
--   The worst they gave away was the amount owed on a membership, and only
--   to someone who already had its long hidden ID. They are now internal.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 082 first. Safe to run again.)
-- =====================================================================
revoke all on function public.sub_owed(uuid) from public, anon, authenticated;
revoke all on function public.shop_low_check(shop_items, numeric) from public, anon, authenticated;
revoke all on function public.member_section(uuid) from public, anon;
grant execute on function public.member_section(uuid) to authenticated;
revoke all on function public.edit_payment(uuid, numeric, text, date, uuid, uuid, text) from public, anon;
revoke all on function public.edit_fee(uuid, date, date, numeric, numeric, text) from public, anon;
revoke all on function public.fee_due_remove(uuid, text, text, numeric, text, date, uuid, text) from public, anon;
revoke all on function public.holiday_save(uuid, text, date, date, text, text, boolean, text, uuid[]) from public, anon;
revoke all on function public.holiday_delete(uuid) from public, anon;
revoke all on function public.shop_item_photo(uuid, text) from public, anon;
grant execute on function public.edit_payment(uuid, numeric, text, date, uuid, uuid, text), public.edit_fee(uuid, date, date, numeric, numeric, text),
  public.fee_due_remove(uuid, text, text, numeric, text, date, uuid, text), public.holiday_save(uuid, text, date, date, text, text, boolean, text, uuid[]),
  public.holiday_delete(uuid), public.shop_item_photo(uuid, text) to authenticated;

-- Done. You should see "Success. No rows returned".


-- ===== 084_plus_block.sql =====
-- =====================================================================
-- 084: Block Giants Plus (administrator only).
--   • For one member: from their member card.
--   • For everyone, all gents or all ladies: Settings -> Giants Plus.
--   Blocked members can't use the Giants Plus extras, ask for it, or be sold it, even while it is
--   free for everyone. Extras left out of the package stay open to all, and members on personal
--   training keep their own workout plan. Paid days are kept: allow again and they carry on.
--   The administrator's own My workout is never blocked.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- (Run 083 first.)
-- =====================================================================
alter table public.members add column if not exists plus_blocked boolean not null default false;
alter table public.gyms add column if not exists plus_block text;
do $$ begin
  alter table public.gyms add constraint gyms_plus_block_chk check (plus_block in ('all', 'gents', 'ladies'));
exception when duplicate_object then null; end $$;

-- only the administrator can change either (whatever screen or tool is used)
create or replace function public.guard_member_plus_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_owner()
     and new.plus_blocked is distinct from (case when tg_op = 'UPDATE' then old.plus_blocked else false end) then
    raise exception 'Only the administrator can block Giants Plus' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_plus_block on public.members;
create trigger members_guard_plus_block before insert or update on public.members for each row execute function public.guard_member_plus_block();

create or replace function public.guard_gym_plus_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_owner() and new.plus_block is distinct from old.plus_block then
    raise exception 'Only the administrator can block Giants Plus' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists gyms_guard_plus_block on public.gyms;
create trigger gyms_guard_plus_block before update on public.gyms for each row execute function public.guard_gym_plus_block();
revoke all on function public.guard_member_plus_block() from public, anon, authenticated;
revoke all on function public.guard_gym_plus_block() from public, anon, authenticated;

-- why a member is blocked: 'member' (just them), 'group' (everyone or their section), or null
create or replace function public.plus_blocked_why(p_member uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when m.is_self then null when m.plus_blocked then 'member'
              when g.plus_block = 'all' or g.plus_block = m.section::text then 'group' end
  from members m join gyms g on g.id = m.gym_id where m.id = p_member
$$;
revoke all on function public.plus_blocked_why(uuid) from public, anon, authenticated;

-- same as 067, plus "blocked"
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member
              and (gym_id = my_gym_id() or user_id = auth.uid() or auth.uid() is null)),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today, plus_blocked_why(m.id) as why, m.is_self from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)),
       next as (select max(end_date) as until from member_plus where member_id = p_member)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today),
    'free_until', nullif(cfg.c->>'free_until', ''),
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'blocked', cfg.why,
    'on', cfg.is_self or (cfg.why is null and (
          (coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today))
          or coalesce(paid.until >= cfg.today, false))))
  from cfg, paid, next
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

-- no selling and no asking while blocked
create or replace function public.guard_plus_blocked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'member_requests' then
    if new.kind <> 'plus' then return new; end if;
  end if;
  if auth.uid() is not null and plus_blocked_why(new.member_id) is not null then
    raise exception 'Giants Plus is blocked for this member by the administrator';
  end if;
  return new;
end $$;
revoke all on function public.guard_plus_blocked() from public, anon, authenticated;
drop trigger if exists member_plus_guard_blocked on public.member_plus;
create trigger member_plus_guard_blocked before insert on public.member_plus for each row execute function public.guard_plus_blocked();
drop trigger if exists member_requests_guard_blocked on public.member_requests;
create trigger member_requests_guard_blocked before insert on public.member_requests for each row execute function public.guard_plus_blocked();

-- the administrator's switches
create or replace function public.plus_block_member(p_member uuid, p_block boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Only the administrator can block Giants Plus' using errcode = '42501'; end if;
  update members set plus_blocked = coalesce(p_block, false) where id = p_member and gym_id = my_gym_id() and not is_self;
  if not found then raise exception 'Member not found'; end if;
end $$;
create or replace function public.plus_block_group(p_who text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Only the administrator can block Giants Plus' using errcode = '42501'; end if;
  if p_who is not null and p_who not in ('all', 'gents', 'ladies') then raise exception 'Choose who to block'; end if;
  update gyms set plus_block = p_who where id = my_gym_id();
end $$;
revoke all on function public.plus_block_member(uuid, boolean) from public, anon;
revoke all on function public.plus_block_group(text) from public, anon;
grant execute on function public.plus_block_member(uuid, boolean) to authenticated;
grant execute on function public.plus_block_group(text) to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 085_plus_off.sql =====
-- =====================================================================
-- 085: Turn Giants Plus off for one member (administrator only).
--   Three choices on the member card:
--     On     - like everyone else: the free offer, or the days they paid for
--     Off    - locked, but still shown: they can ask for it or buy it, and buying turns it on
--     Hidden - not shown at all and can't be sold (this is the "Block" from 084)
--   Off sets the days they already have aside. Choosing On again brings back any still left.
--   Receipts are not changed.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- (Run 084 first.)
-- =====================================================================
alter table public.members add column if not exists plus_off_at timestamptz;

create or replace function public.guard_member_plus_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_owner() and (
       new.plus_blocked is distinct from (case when tg_op = 'UPDATE' then old.plus_blocked else false end)
    or new.plus_off_at is distinct from (case when tg_op = 'UPDATE' then old.plus_off_at end)) then
    raise exception 'Only the administrator can change this for Giants Plus' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_member_plus_block() from public, anon, authenticated;

-- same as 084, plus "off": the free offer and days added before it was turned off don't count
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member
              and (gym_id = my_gym_id() or user_id = auth.uid() or auth.uid() is null)),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today, plus_blocked_why(m.id) as why, m.is_self,
                      case when m.is_self then null else m.plus_off_at end as off_at
                 from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       next as (select max(end_date) as until from member_plus where member_id = p_member
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       f as (select cfg.off_at is null and coalesce((cfg.c->>'free')::boolean, true)
                    and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today) as free from cfg)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', f.free,
    'free_until', case when cfg.off_at is null then nullif(cfg.c->>'free_until', '') end,
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'blocked', cfg.why,
    'off', cfg.off_at is not null,
    'on', cfg.is_self or (cfg.why is null and (f.free or coalesce(paid.until >= cfg.today, false))))
  from cfg, paid, next, f
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_set_member(p_member uuid, p_mode text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Only the administrator can change this for Giants Plus' using errcode = '42501'; end if;
  if p_mode is null or p_mode not in ('on', 'off', 'hidden') then raise exception 'Choose On, Off or Hidden'; end if;
  update members set plus_blocked = (p_mode = 'hidden'),
                     plus_off_at = case p_mode when 'on' then null when 'off' then now() else plus_off_at end
   where id = p_member and gym_id = my_gym_id() and not is_self;
  if not found then raise exception 'Member not found'; end if;
end $$;
revoke all on function public.plus_set_member(uuid, text) from public, anon;
grant execute on function public.plus_set_member(uuid, text) to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 086_shop_coming_soon.sql =====
-- =====================================================================
-- Giants Gym: "Coming soon" for shop items
--   The administrator or a manager can mark an item as coming soon, with an
--   expected date if they know it. Members see it in Giants Gear with a
--   "Coming soon" label (and the price, if one is set). It can't be sold
--   until it is switched to on sale.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 081 first. Safe to run again.)
-- =====================================================================

alter table public.shop_items add column if not exists coming_soon boolean not null default false;
alter table public.shop_items add column if not exists coming_on date;

-- mark an item coming soon, or put it on sale
create or replace function public.shop_item_soon(p_item uuid, p_soon boolean, p_on date default null) returns void
language plpgsql security definer set search_path = public as $$
declare i shop_items;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change this'; end if;
  select * into i from shop_items where id = p_item and gym_id = my_gym_id() for update;
  if not found then raise exception 'Item not found'; end if;
  if i.coming_soon and not coalesce(p_soon, false) and i.price <= 0 then raise exception 'Set the selling price of % first', i.name; end if;
  update shop_items set coming_soon = coalesce(p_soon, false), coming_on = case when p_soon then p_on end where id = i.id;
end $$;
revoke all on function public.shop_item_soon(uuid, boolean, date) from public, anon;
grant execute on function public.shop_item_soon(uuid, boolean, date) to authenticated;

-- a coming soon item can't be sold, even from an app that is still on an old version
create or replace function public.shop_soon_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  select name into n from shop_items where id = new.item_id and coming_soon;
  if found then raise exception '% is coming soon and can''t be sold yet', n; end if;
  return new;
end $$;
revoke all on function public.shop_soon_guard() from public, anon, authenticated;
drop trigger if exists shop_soon_guard on public.shop_moves;
create trigger shop_soon_guard before insert on public.shop_moves for each row when (new.kind = 'sale') execute function public.shop_soon_guard();

-- members' Giants Gear: same as 081, plus coming soon
create or replace function public.member_shop() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'name', i.name, 'category', i.category, 'note', i.note, 'unit', i.unit,
            'price', i.price,
            'now', case when i.coming_soon then i.price else shop_offer_price(i) end,
            'offer_type', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_type end,
            'offer_value', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_value end,
            'offer_until', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_until end,
            'photo', i.photo_path,
            'soon_on', case when i.coming_soon and i.coming_on >= (now() at time zone 'Asia/Karachi')::date then i.coming_on end,
            'state', case when i.coming_soon then 'soon' when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
          order by i.coming_soon, (i.stock <= 0), i.category, i.name), '[]'::jsonb)
    from shop_items i
   where i.gym_id = m.gym_id and i.active
     and (i.section is null or m.section is null or i.section = m.section));
end $$;
revoke all on function public.member_shop() from public, anon;
grant execute on function public.member_shop() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 087_diet_plans.sql =====
-- =====================================================================
-- Giants Gym: Diet plans (inside Nutrition) and trainer messages
--   * Trainers and managers build a meal-by-meal diet plan from the food list and send it
--     for approval. Only the administrator (medical supervisor) approves; then it is locked,
--     can be printed, and the member sees it. A change makes a new version.
--   * Health conditions and allergies are kept on the plan for the reviewer.
--   * The day's calories are added up here from the meals, and a plan under 1,200 kcal a day
--     can't be sent or approved.
--   * Ready-made plans the gym saves for itself.
--   * Two new Giants Plus items: "Diet plan" and "Messages with your trainer". Members on
--     personal training can always read their plan; ticking meals off and messages need Plus.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 085 first. Safe to run again.)
-- =====================================================================

/* ---------------- the plan ---------------- */
alter table public.diet_plans alter column gym_id set default public.my_gym_id();
alter table public.diet_plans alter column active set default false;
alter table public.diet_plans add column if not exists status text;
update public.diet_plans set status = case when active then 'approved' else 'archived' end where status is null;
alter table public.diet_plans alter column status set default 'draft';
alter table public.diet_plans alter column status set not null;
alter table public.diet_plans add column if not exists version      int  not null default 1;
alter table public.diet_plans add column if not exists parent_id    uuid references public.diet_plans(id) on delete set null;
alter table public.diet_plans add column if not exists goal         text;
alter table public.diet_plans add column if not exists weeks        int;
alter table public.diet_plans add column if not exists start_date   date;
alter table public.diet_plans add column if not exists target_kcal  int;          -- what the day should add up to
alter table public.diet_plans add column if not exists target_protein int;
alter table public.diet_plans add column if not exists water        int not null default 8;
alter table public.diet_plans add column if not exists meals        jsonb not null default '[]'::jsonb;
alter table public.diet_plans add column if not exists kcal         int not null default 0;   -- added up from the meals (first choice of each)
alter table public.diet_plans add column if not exists protein_g    int not null default 0;
alter table public.diet_plans add column if not exists carbs_g      int not null default 0;
alter table public.diet_plans add column if not exists fat_g        int not null default 0;
alter table public.diet_plans add column if not exists conditions   text[] not null default '{}';
alter table public.diet_plans add column if not exists allergies    text;
alter table public.diet_plans add column if not exists avoid        text;
alter table public.diet_plans add column if not exists notes        text;
alter table public.diet_plans add column if not exists created_by   uuid references auth.users(id) default auth.uid();
alter table public.diet_plans add column if not exists submitted_at timestamptz;
alter table public.diet_plans add column if not exists reviewed_by  uuid references auth.users(id);
alter table public.diet_plans add column if not exists reviewed_at  timestamptz;
alter table public.diet_plans add column if not exists review_note  text;
alter table public.diet_plans add column if not exists updated_at   timestamptz not null default now();
do $$ begin
  alter table public.diet_plans add constraint diet_plans_status_chk check (status in ('draft', 'submitted', 'changes', 'approved', 'archived'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.diet_plans add constraint diet_plans_meals_chk check (jsonb_typeof(meals) = 'array' and jsonb_array_length(meals) <= 10 and length(meals::text) < 80000);
exception when duplicate_object then null; end $$;
create index if not exists diet_plans_member_idx on public.diet_plans (gym_id, member_id, status);

drop policy if exists diet_staff on public.diet_plans;  drop policy if exists diet_self on public.diet_plans;
drop policy if exists dp_read on public.diet_plans;     drop policy if exists dp_insert on public.diet_plans;
drop policy if exists dp_update on public.diet_plans;   drop policy if exists dp_delete on public.diet_plans;
create policy dp_read on public.diet_plans for select to authenticated
  using (gym_id = my_gym_id() and is_coach() and can_coach(member_id));
create policy dp_insert on public.diet_plans for insert to authenticated
  with check (gym_id = my_gym_id() and is_coach() and can_coach(member_id)
              and exists (select 1 from members x where x.id = member_id and x.gym_id = my_gym_id()));
create policy dp_update on public.diet_plans for update to authenticated
  using (gym_id = my_gym_id() and is_coach() and can_coach(member_id)) with check (gym_id = my_gym_id() and can_coach(member_id));
create policy dp_delete on public.diet_plans for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or (created_by = auth.uid() and status in ('draft', 'changes'))));

-- one nutrient for the day: the first choice of every meal
create or replace function public.diet_sum(p_meals jsonb, p_key text) returns numeric
language sql immutable set search_path = public as $$
  select coalesce(sum(coalesce((i->>p_key)::numeric, 0) * coalesce((i->>'qty')::numeric, 1)), 0)
    from jsonb_array_elements(p_meals) m, jsonb_array_elements(coalesce(m->'options'->0->'items', '[]'::jsonb)) i
$$;

create or replace function public.guard_diet_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare review text[] := array['status', 'reviewed_by', 'reviewed_at', 'review_note', 'submitted_at', 'updated_at'];
begin
  new.kcal := round(diet_sum(new.meals, 'kcal')); new.protein_g := round(diet_sum(new.meals, 'protein'));
  new.carbs_g := round(diet_sum(new.meals, 'carbs')); new.fat_g := round(diet_sum(new.meals, 'fat'));
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if auth.uid() is not null then
      new.status := 'draft'; new.active := false; new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    end if;
    return new;
  end if;
  new.updated_at := now(); new.member_id := old.member_id; new.created_by := old.created_by;
  if new.status in ('submitted', 'approved') and old.status is distinct from new.status and new.kcal < 1200 then
    raise exception 'This plan adds up to only % kcal a day. A plan needs at least 1,200 kcal', new.kcal;
  end if;
  if new.status = 'submitted' and old.status is distinct from 'submitted' then new.submitted_at := now(); end if;
  if auth.uid() is null or is_owner() then
    if old.status in ('approved', 'archived') and (to_jsonb(new) - review - 'active') is distinct from (to_jsonb(old) - review - 'active') then
      raise exception 'This plan is approved. Make a new version to change it';
    end if;
    return new;
  end if;
  if (new.reviewed_by, new.reviewed_at, new.review_note, new.active) is distinct from (old.reviewed_by, old.reviewed_at, old.review_note, old.active) then
    raise exception 'Only the administrator reviews plans';
  end if;
  if new.status is distinct from old.status
     and not (old.status in ('draft', 'changes') and new.status = 'submitted')
     and not (old.status = 'submitted' and new.status = 'draft') then
    raise exception 'Only the administrator can approve a plan';
  end if;
  if old.status not in ('draft', 'changes') and (to_jsonb(new) - review) is distinct from (to_jsonb(old) - review) then
    raise exception 'This plan is with the administrator or already approved. Make a new version to change it';
  end if;
  return new;
end $$;
drop trigger if exists diet_plans_guard on public.diet_plans;
create trigger diet_plans_guard before insert or update on public.diet_plans for each row execute function public.guard_diet_plan();

/* ---------------- notifications ---------------- */
insert into public.notification_kinds (kind, default_roles, personal) values
  ('diet_submitted', '{owner}', false), ('diet_reviewed', '{}', true), ('coach_message', '{owner}', false)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

create or replace function public.notify_diet_submitted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'submitted' and old.status is distinct from 'submitted' then
    perform notify(new.gym_id, 'diet_submitted', 'Diet plan to approve',
      format('%s · %s%s · from %s', coalesce((select full_name from members where id = new.member_id), 'Member'), new.title,
             case when cardinality(new.conditions) > 0 then ' · health conditions noted' else '' end, coalesce((select full_name from staff where id = new.created_by), 'staff')),
      'diet:' || new.id, 'diet_sub:' || new.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
  end if;
  return new;
end $$;
drop trigger if exists diet_plans_notify on public.diet_plans;
create trigger diet_plans_notify after update on public.diet_plans for each row execute function public.notify_diet_submitted();

-- Administrator: approve, or send back with a note
create or replace function public.review_diet(p_plan uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w diet_plans; mname text; note text := nullif(trim(p_note), '');
begin
  if not is_owner() then raise exception 'Only the administrator reviews plans'; end if;
  select * into w from diet_plans where id = p_plan and gym_id = my_gym_id() for update;
  if w.id is null then raise exception 'Plan not found'; end if;
  if w.status not in ('draft', 'changes', 'submitted') then raise exception 'This plan was already reviewed'; end if;
  if not p_approve and note is null then raise exception 'Write what needs changing'; end if;
  select full_name into mname from members where id = w.member_id;
  if p_approve then
    update diet_plans set status = 'archived', active = false where member_id = w.member_id and status = 'approved' and id <> w.id;
    update diet_plans set status = 'approved', active = true, reviewed_by = auth.uid(), reviewed_at = now(), review_note = note where id = w.id;
    update members set app_access = coalesce(app_access, '{}'::jsonb) || '{"diet": true}'::jsonb where id = w.member_id;
    -- the food diary counts against the plan's calories
    insert into nutrition_goals (member_id, gym_id, kcal, protein_g, carbs_g, fat_g, water, set_by, set_by_name, note, updated_at)
    values (w.member_id, w.gym_id, least(w.kcal, 6000), least(w.protein_g, 500), least(w.carbs_g, 900), least(w.fat_g, 400), greatest(1, least(w.water, 30)), 'staff',
            coalesce((select full_name from staff where id = w.created_by), 'your trainer'), 'From your diet plan', now())
    on conflict (member_id) do update set kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g,
      water = excluded.water, set_by = 'staff', set_by_name = excluded.set_by_name, note = excluded.note, updated_at = now();
    perform member_notify(w.member_id, 'diet_ready', 'Your diet plan is ready', 'Open Food to see it.', 'food', 'diet:' || w.id);
  else
    update diet_plans set status = 'changes', reviewed_by = auth.uid(), reviewed_at = now(), review_note = note where id = w.id;
  end if;
  if w.created_by is not null and w.created_by <> auth.uid() then
    perform notify(w.gym_id, 'diet_reviewed', case when p_approve then 'Diet plan approved' else 'Diet plan sent back' end,
      format('%s · %s%s', coalesce(mname, 'Member'), w.title, coalesce(' · “' || note || '”', '')),
      'diet:' || w.id, 'diet_rev:' || w.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, w.created_by);
  end if;
end $$;
revoke all on function public.review_diet(uuid, boolean, text) from public, anon;
grant execute on function public.review_diet(uuid, boolean, text) to authenticated;

create or replace function public.new_diet_version(p_plan uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare w diet_plans; nid uuid;
begin
  select * into w from diet_plans where id = p_plan and gym_id = my_gym_id();
  if w.id is null or not is_coach() or not can_coach(w.member_id) then raise exception 'Plan not found'; end if;
  select id into nid from diet_plans where parent_id = w.id and status in ('draft', 'submitted', 'changes') limit 1;
  if nid is not null then return nid; end if;
  insert into diet_plans (gym_id, member_id, trainer_id, title, goal, weeks, start_date, target_kcal, target_protein, water, meals, conditions, allergies, avoid, notes, version, parent_id)
  values (w.gym_id, w.member_id, w.trainer_id, w.title, w.goal, w.weeks, greatest(w.start_date, current_date), w.target_kcal, w.target_protein, w.water, w.meals, w.conditions,
          w.allergies, w.avoid, w.notes, w.version + 1, w.id) returning id into nid;
  return nid;
end $$;
revoke all on function public.new_diet_version(uuid) from public, anon;
grant execute on function public.new_diet_version(uuid) to authenticated;

/* ---------------- ready-made plans the gym saved ---------------- */
create table if not exists public.diet_templates (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  name       text not null check (length(trim(name)) between 2 and 60),
  goal       text,
  meals      jsonb not null check (jsonb_typeof(meals) = 'array' and jsonb_array_length(meals) between 1 and 10 and length(meals::text) < 80000),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.diet_templates enable row level security;
drop policy if exists dt_read on public.diet_templates;  drop policy if exists dt_add on public.diet_templates;  drop policy if exists dt_del on public.diet_templates;
create policy dt_read on public.diet_templates for select to authenticated using (gym_id = my_gym_id() and is_coach());
create policy dt_add  on public.diet_templates for insert to authenticated with check (gym_id = my_gym_id() and is_coach() and created_by = auth.uid());
create policy dt_del  on public.diet_templates for delete to authenticated using (gym_id = my_gym_id() and (is_boss() or created_by = auth.uid()));
revoke all on public.diet_templates from anon;
grant select, insert, delete on public.diet_templates to authenticated;

/* ---------------- Giants Plus: two new items ---------------- */
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member
              and (gym_id = my_gym_id() or user_id = auth.uid() or auth.uid() is null)),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today, plus_blocked_why(m.id) as why, m.is_self,
                      case when m.is_self then null else m.plus_off_at end as off_at
                 from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       next as (select max(end_date) as until from member_plus where member_id = p_member
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       f as (select cfg.off_at is null and coalesce((cfg.c->>'free')::boolean, true)
                    and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today) as free from cfg)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', f.free,
    'free_until', case when cfg.off_at is null then nullif(cfg.c->>'free_until', '') end,
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'diet', coalesce((cfg.c->>'diet')::boolean, true),
    'coach', coalesce((cfg.c->>'coach')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'blocked', cfg.why,
    'off', cfg.off_at is not null,
    'on', cfg.is_self or (cfg.why is null and (f.free or coalesce(paid.until >= cfg.today, false))))
  from cfg, paid, next, f
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true),
    'nutrition', coalesce((p->>'nutrition')::boolean, true),
    'lifts', coalesce((p->>'lifts')::boolean, true),
    'diet', coalesce((p->>'diet')::boolean, true),
    'coach', coalesce((p->>'coach')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

/* ---------------- the member's plan ---------------- */
create or replace function public.member_diet() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; d diet_plans; plus boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  select * into d from diet_plans where member_id = m.id and status = 'approved' and active order by reviewed_at desc nulls last limit 1;
  if d.id is null then return jsonb_build_object('has', false); end if;
  plus := plus_allows(m.id, 'diet');
  if not coalesce((m.app_access->>'diet')::boolean, false) then return jsonb_build_object('has', false); end if;   -- switched off for them
  if not plus and not m.pt_active then return jsonb_build_object('has', true, 'locked', true); end if;
  return jsonb_build_object('has', true, 'locked', false, 'log', plus and plus_allows(m.id, 'nutrition'),
    'by', (select full_name from staff where id = d.created_by),
    'plan', jsonb_build_object('id', d.id, 'title', d.title, 'goal', d.goal, 'weeks', d.weeks, 'start', d.start_date, 'water', d.water, 'meals', d.meals,
      'kcal', d.kcal, 'protein', d.protein_g, 'carbs', d.carbs_g, 'fat', d.fat_g, 'allergies', d.allergies, 'avoid', d.avoid, 'notes', d.notes, 'approved_at', d.reviewed_at));
end $$;
revoke all on function public.member_diet() from public, anon;
grant execute on function public.member_diet() to authenticated;

/* ---------------- messages between a member and their trainer ---------------- */
create table if not exists public.coach_messages (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  from_member boolean not null,
  staff_id    uuid references public.staff(id) on delete set null,
  topic       text not null default 'general' check (topic in ('general', 'workout', 'diet')),
  body        text not null check (length(trim(body)) between 1 and 1000),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists coach_messages_idx on public.coach_messages (member_id, created_at desc);
alter table public.coach_messages enable row level security;      -- no policies: only through the functions below
revoke all on public.coach_messages from anon, authenticated;

-- someone to talk to: on personal training, or with an approved plan
create or replace function public.coach_has_plan(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where id = p_member and pt_active)
      or exists (select 1 from workout_plans where member_id = p_member and status = 'approved' and active)
      or exists (select 1 from diet_plans where member_id = p_member and status = 'approved' and active)
$$;
revoke all on function public.coach_has_plan(uuid) from public, anon, authenticated;

create or replace function public.member_chat() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; ok boolean; hp boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  ok := plus_allows(m.id, 'coach'); hp := coach_has_plan(m.id);
  if ok then update coach_messages set read_at = now() where member_id = m.id and not from_member and read_at is null; end if;
  return jsonb_build_object('on', ok, 'can', hp, 'trainer', (select full_name from staff where id = m.pt_trainer and active),
    'items', case when ok then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id) else '[]'::jsonb end);
end $$;

create or replace function public.member_chat_send(p_body text, p_topic text default 'general') returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, '')); tr uuid;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'coach') then raise exception 'Messages with your trainer are part of Giants Plus'; end if;
  if not coach_has_plan(m.id) then raise exception 'You can message a trainer once you have a plan or personal training'; end if;
  if length(b) = 0 then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if (select count(*) from coach_messages where member_id = m.id and from_member and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That’s a lot of messages for one day. Please speak to your trainer at the gym'; end if;
  insert into coach_messages (gym_id, member_id, from_member, topic, body)
  values (m.gym_id, m.id, true, case when p_topic in ('workout', 'diet') then p_topic else 'general' end, b);
  select id into tr from staff where id = m.pt_trainer and active;
  perform notify(m.gym_id, 'coach_message', 'Message from ' || m.full_name, left(b, 120), 'coach:' || m.id,
                 'coach:' || m.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, tr);
end $$;

-- staff: everyone they coach who has written, or can be written to
create or replace function public.coach_threads() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_coach() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('member_id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'trainer', s.full_name,
             'last', x.body, 'me', not x.from_member, 'at', x.created_at, 'new', n.c) order by (n.c > 0) desc, x.created_at desc), '[]'::jsonb)
    from members m
    join lateral (select * from coach_messages c where c.member_id = m.id order by c.created_at desc limit 1) x on true
    cross join lateral (select count(*) c from coach_messages c where c.member_id = m.id and c.from_member and c.read_at is null) n
    left join staff s on s.id = m.pt_trainer
   where m.gym_id = my_gym_id() and can_coach(m.id));
end $$;

create or replace function public.coach_thread(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not is_coach() or not can_coach(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  -- read by the person who answers: their trainer, or anyone if they have none
  if m.pt_trainer is null or m.pt_trainer = auth.uid() then
    update coach_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  end if;
  return jsonb_build_object('name', m.full_name, 'code', m.member_code, 'login', coalesce(m.app_login, false), 'plus', plus_allows(m.id, 'coach'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', not x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id));
end $$;

create or replace function public.coach_reply(p_member uuid, p_body text, p_topic text default 'general') returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, ''));
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not is_coach() or not can_coach(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(b) = 0 then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if not plus_allows(m.id, 'coach') then raise exception 'This member doesn’t have Giants Plus, so they can’t read messages in the app'; end if;
  insert into coach_messages (gym_id, member_id, from_member, staff_id, topic, body)
  values (m.gym_id, m.id, false, auth.uid(), case when p_topic in ('workout', 'diet') then p_topic else 'general' end, b);
  update coach_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  perform member_notify(m.id, 'coach_message', 'Message from ' || coalesce((select full_name from staff where id = auth.uid()), 'your trainer'), left(b, 120), 'chat',
                        'coach:' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;
revoke all on function public.member_chat(), public.member_chat_send(text, text), public.coach_threads(), public.coach_thread(uuid), public.coach_reply(uuid, text, text) from public, anon;
grant execute on function public.member_chat(), public.member_chat_send(text, text), public.coach_threads(), public.coach_thread(uuid), public.coach_reply(uuid, text, text) to authenticated;
revoke all on function public.guard_diet_plan(), public.notify_diet_submitted() from public, anon, authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 088_visit_streak.sql =====
-- =====================================================================
-- Giants Gym: "weeks in a row" on the member card (members app, Home)
--   Counts the weeks in a row (Monday to Sunday) with at least one visit, up to this week.
--   A week that has only just started doesn't break the streak.
--   Members see only their own number.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================
create or replace function public.member_visit_weeks() returns integer
language plpgsql stable security definer set search_path = public as $$
declare m members; tz text; wk date; n integer := 0;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  select coalesce(timezone, 'Asia/Karachi') into tz from gyms where id = m.gym_id;
  wk := date_trunc('week', now() at time zone tz)::date;
  if not exists (select 1 from attendance where member_id = m.id and (checked_in_at at time zone tz)::date >= wk) then wk := wk - 7; end if;
  while n < 520 and exists (select 1 from attendance where member_id = m.id
      and checked_in_at >= (wk::timestamp at time zone tz) and checked_in_at < ((wk + 7)::timestamp at time zone tz)) loop
    n := n + 1; wk := wk - 7;
  end loop;
  return n;
end $$;
revoke all on function public.member_visit_weeks() from public, anon;
grant execute on function public.member_visit_weeks() to authenticated;
notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 089_live_messages.sql =====
-- =====================================================================
-- Giants Gym: live messages between members and trainers
--   * New messages and "Seen" reach the other side at once (Supabase Realtime).
--   * The member's bell also updates at once.
--   * Who may see a message doesn't change: a member sees only their own chat (with Giants Plus),
--     a trainer only the members they train, the administrator and managers everyone.
--     Messages can still only be written through the app's own functions.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 087 first. Safe to run again. If you ever run 087 again, run this one after it.)
-- =====================================================================
-- is the signed-in member allowed to use messages? (false for staff)
create or replace function public.my_chat_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_member_id() is not null and plus_allows(my_member_id(), 'coach'), false)
$$;
revoke all on function public.my_chat_ok() from public, anon;
grant execute on function public.my_chat_ok() to authenticated;

grant select on public.coach_messages to authenticated;
drop policy if exists cm_staff on public.coach_messages;
drop policy if exists cm_member on public.coach_messages;
create policy cm_staff on public.coach_messages for select to authenticated
  using (gym_id = my_gym_id() and is_coach() and can_coach(member_id));
create policy cm_member on public.coach_messages for select to authenticated
  using (member_id = my_member_id() and my_chat_ok());

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['coach_messages', 'member_notifications'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- the member's chat, now with whether each message was seen
create or replace function public.member_chat() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; ok boolean; hp boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  ok := plus_allows(m.id, 'coach'); hp := coach_has_plan(m.id);
  if ok then update coach_messages set read_at = now() where member_id = m.id and not from_member and read_at is null; end if;
  return jsonb_build_object('on', ok, 'can', hp, 'trainer', (select full_name from staff where id = m.pt_trainer and active),
    'items', case when ok then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id) else '[]'::jsonb end);
end $$;
revoke all on function public.member_chat() from public, anon;
grant execute on function public.member_chat() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 090_chat_photos.sql =====
-- =====================================================================
-- Giants Gym: photos in messages
--   * Pictures are kept in a private bucket (chat-photos), one folder per member. Only that member
--     (with Giants Plus) and the staff who can open the chat can see them: their trainer, managers
--     and the administrator. Reception and other members can't.
--   * The person who sent a photo can delete it; so can the administrator.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 087 and 089 first. Safe to run again. If you ever run 087 or 089 again, run this one after.)
-- =====================================================================
alter table public.coach_messages add column if not exists photo_path text;
alter table public.coach_messages add column if not exists gone boolean not null default false;
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.coach_messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%body%' loop
    execute format('alter table public.coach_messages drop constraint %I', c);
  end loop;
end $$;
alter table public.coach_messages add constraint coach_messages_body_check
  check (length(body) <= 1000 and (length(trim(body)) > 0 or photo_path is not null or gone));
create unique index if not exists coach_messages_photo_idx on public.coach_messages (photo_path) where photo_path is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-photos', 'chat-photos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- may the signed-in person open this chat's pictures?  path = gym / member / name.jpg
create or replace function public.chat_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; m uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; m := split_part(p_name, '/', 2)::uuid;
  if not exists (select 1 from members where id = m and gym_id = g) then return false; end if;
  return coalesce((m = my_member_id() and my_chat_ok()) or (g = my_gym_id() and is_coach() and can_coach(m)), false);
exception when invalid_text_representation then return false;
end $$;
-- upload: the same people, and no more than 10 pictures waiting to be sent (nobody can fill the storage)
create or replace function public.chat_photo_add(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select chat_photo_see(p_name) and (select count(*) from storage.objects o where o.bucket_id = 'chat-photos'
     and o.name like split_part(p_name, '/', 1) || '/' || split_part(p_name, '/', 2) || '/%'
     and not exists (select 1 from coach_messages c where c.photo_path = o.name)) < 10
$$;
-- delete: whoever sent it, the administrator, or a picture that was never sent
create or replace function public.chat_photo_del(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select chat_photo_see(p_name) and (is_owner()
    or not exists (select 1 from coach_messages c where c.photo_path = p_name)
    or exists (select 1 from coach_messages c where c.photo_path = p_name and ((c.from_member and c.member_id = my_member_id()) or (not c.from_member and c.staff_id = auth.uid()))))
$$;
revoke all on function public.chat_photo_see(text), public.chat_photo_add(text), public.chat_photo_del(text) from public, anon;
grant execute on function public.chat_photo_see(text), public.chat_photo_add(text), public.chat_photo_del(text) to authenticated;
drop policy if exists "chat photos read" on storage.objects;
drop policy if exists "chat photos add" on storage.objects;
drop policy if exists "chat photos delete" on storage.objects;
create policy "chat photos read" on storage.objects for select to authenticated using (bucket_id = 'chat-photos' and public.chat_photo_see(name));
create policy "chat photos add" on storage.objects for insert to authenticated with check (bucket_id = 'chat-photos' and public.chat_photo_add(name));
create policy "chat photos delete" on storage.objects for delete to authenticated using (bucket_id = 'chat-photos' and public.chat_photo_del(name));

create or replace function public.chat_words(p_body text, p_photo text) returns text
language sql immutable as $$ select case when p_photo is null then p_body when length(trim(coalesce(p_body, ''))) = 0 then '📷 Photo' else '📷 ' || p_body end $$;
-- the picture must belong to this chat, be uploaded and not be used already
create or replace function public.chat_photo_check(p_photo text, p_gym uuid, p_member uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_photo is null then return; end if;
  if p_photo not like p_gym::text || '/' || p_member::text || '/%' or not chat_photo_see(p_photo)
     or not exists (select 1 from storage.objects where bucket_id = 'chat-photos' and name = p_photo)
     or exists (select 1 from coach_messages where photo_path = p_photo) then
    raise exception 'The photo didn’t arrive. Please send it again';
  end if;
end $$;
revoke all on function public.chat_photo_check(text, uuid, uuid) from public, anon, authenticated;

-- after its picture is deleted, the message only says so
create or replace function public.chat_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c coach_messages;
begin
  select * into c from coach_messages where id = p_id for update;
  if c.id is null or c.photo_path is null or not chat_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update coach_messages set photo_path = null, body = '', gone = true where id = p_id;
end $$;
revoke all on function public.chat_delete_photo(uuid) from public, anon;
grant execute on function public.chat_delete_photo(uuid) to authenticated;

/* ---------------- the chat's own functions, now with photos ---------------- */
drop function if exists public.member_chat_send(text, text);
drop function if exists public.coach_reply(uuid, text, text);
create or replace function public.member_chat() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; ok boolean; hp boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  ok := plus_allows(m.id, 'coach'); hp := coach_has_plan(m.id);
  if ok then update coach_messages set read_at = now() where member_id = m.id and not from_member and read_at is null; end if;
  return jsonb_build_object('on', ok, 'folder', m.gym_id::text || '/' || m.id::text, 'can', hp, 'trainer', (select full_name from staff where id = m.pt_trainer and active),
    'items', case when ok then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id) else '[]'::jsonb end);
end $$;

create or replace function public.member_chat_send(p_body text, p_topic text default 'general', p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, '')); tr uuid;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'coach') then raise exception 'Messages with your trainer are part of Giants Plus'; end if;
  if not coach_has_plan(m.id) then raise exception 'You can message a trainer once you have a plan or personal training'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if (select count(*) from coach_messages where member_id = m.id and from_member and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That’s a lot of messages for one day. Please speak to your trainer at the gym'; end if;
  perform chat_photo_check(p_photo, m.gym_id, m.id);
  insert into coach_messages (gym_id, member_id, from_member, topic, photo_path, body)
  values (m.gym_id, m.id, true, case when p_topic in ('workout', 'diet') then p_topic else 'general' end, p_photo, b);
  select id into tr from staff where id = m.pt_trainer and active;
  perform notify(m.gym_id, 'coach_message', 'Message from ' || m.full_name, left(chat_words(b, p_photo), 120), 'coach:' || m.id,
                 'coach:' || m.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, tr);
end $$;

create or replace function public.coach_threads() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_coach() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('member_id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'trainer', s.full_name,
             'last', case when x.gone then 'Photo deleted' else chat_words(x.body, x.photo_path) end, 'me', not x.from_member, 'at', x.created_at, 'new', n.c) order by (n.c > 0) desc, x.created_at desc), '[]'::jsonb)
    from members m
    join lateral (select * from coach_messages c where c.member_id = m.id order by c.created_at desc limit 1) x on true
    cross join lateral (select count(*) c from coach_messages c where c.member_id = m.id and c.from_member and c.read_at is null) n
    left join staff s on s.id = m.pt_trainer
   where m.gym_id = my_gym_id() and can_coach(m.id));
end $$;

create or replace function public.coach_thread(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not is_coach() or not can_coach(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  -- read by the person who answers: their trainer, or anyone if they have none
  if m.pt_trainer is null or m.pt_trainer = auth.uid() then
    update coach_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  end if;
  return jsonb_build_object('name', m.full_name, 'folder', m.gym_id::text || '/' || m.id::text, 'code', m.member_code, 'login', coalesce(m.app_login, false), 'plus', plus_allows(m.id, 'coach'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', not x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id));
end $$;

create or replace function public.coach_reply(p_member uuid, p_body text, p_topic text default 'general', p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, ''));
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not is_coach() or not can_coach(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if not plus_allows(m.id, 'coach') then raise exception 'This member doesn’t have Giants Plus, so they can’t read messages in the app'; end if;
  perform chat_photo_check(p_photo, m.gym_id, m.id);
  insert into coach_messages (gym_id, member_id, from_member, staff_id, topic, photo_path, body)
  values (m.gym_id, m.id, false, auth.uid(), case when p_topic in ('workout', 'diet') then p_topic else 'general' end, p_photo, b);
  update coach_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  perform member_notify(m.id, 'coach_message', 'Message from ' || coalesce((select full_name from staff where id = auth.uid()), 'your trainer'), left(chat_words(b, p_photo), 120), 'chat',
                        'coach:' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;
revoke all on function public.member_chat(), public.member_chat_send(text, text, text), public.coach_threads(), public.coach_thread(uuid), public.coach_reply(uuid, text, text, text) from public, anon;
grant execute on function public.member_chat(), public.member_chat_send(text, text, text), public.coach_threads(), public.coach_thread(uuid), public.coach_reply(uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 091_reception_staff_chat.sql =====
-- =====================================================================
-- Giants Gym: Gym Reception chat for members, and chats between staff
--   1. Members with Giants Plus can message "Gym Reception". Gents' messages go only to the gents'
--      reception and ladies' only to the ladies'. The administrator and managers can see both.
--      Trainers can't, and reception still can't see members' chats with their trainer.
--      Ready-made questions the member can tap; the administrator or a manager can change them.
--   2. Staff: private one-to-one chats, and an "All staff" group. A one-to-one chat can be read only
--      by the two people in it.
--   3. Photos, live delivery and "Seen" in both.
--   4. "Message reception" becomes a Giants Plus item that can be switched on or off in Settings.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 087, 089 and 090 first. Safe to run again. If you ever run 087 again, run 089, 090 and this after it.)
-- =====================================================================

/* ---------------- Giants Plus: the new item ---------------- */
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member
              and (gym_id = my_gym_id() or user_id = auth.uid() or auth.uid() is null)),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today, plus_blocked_why(m.id) as why, m.is_self,
                      case when m.is_self then null else m.plus_off_at end as off_at
                 from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       next as (select max(end_date) as until from member_plus where member_id = p_member
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       f as (select cfg.off_at is null and coalesce((cfg.c->>'free')::boolean, true)
                    and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today) as free from cfg)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', f.free,
    'free_until', case when cfg.off_at is null then nullif(cfg.c->>'free_until', '') end,
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'diet', coalesce((cfg.c->>'diet')::boolean, true),
    'coach', coalesce((cfg.c->>'coach')::boolean, true),
    'desk', coalesce((cfg.c->>'desk')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'blocked', cfg.why,
    'off', cfg.off_at is not null,
    'on', cfg.is_self or (cfg.why is null and (f.free or coalesce(paid.until >= cfg.today, false))))
  from cfg, paid, next, f
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true),
    'nutrition', coalesce((p->>'nutrition')::boolean, true),
    'lifts', coalesce((p->>'lifts')::boolean, true),
    'diet', coalesce((p->>'diet')::boolean, true),
    'coach', coalesce((p->>'coach')::boolean, true),
    'desk', coalesce((p->>'desk')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

alter table public.gyms add column if not exists desk_questions text[];
insert into public.notification_kinds (kind, default_roles, personal) values
  ('desk_message', '{front_desk}', false), ('staff_message', '{}', true)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

/* =====================================================================
   1. members <-> Gym Reception
   ===================================================================== */
create table if not exists public.desk_messages (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  from_member boolean not null,
  staff_id    uuid references public.staff(id) on delete set null,
  body        text not null default '',
  photo_path  text unique,
  gone        boolean not null default false,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  check (length(body) <= 1000 and (length(trim(body)) > 0 or photo_path is not null or gone))
);
create index if not exists desk_messages_idx on public.desk_messages (member_id, created_at desc);
alter table public.desk_messages enable row level security;
revoke all on public.desk_messages from anon, authenticated;
grant select on public.desk_messages to authenticated;          -- reading only; writing is through the functions below

-- the reception of this member's own section, the administrator and managers
create or replace function public.rec_ok(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = p_member and m.gym_id = my_gym_id()
    and (is_boss() or (has_role('{front_desk}') and (my_section() is null or m.section is null or my_section() = m.section))))
$$;
create or replace function public.my_desk_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_member_id() is not null and plus_allows(my_member_id(), 'desk'), false)
$$;
revoke all on function public.rec_ok(uuid), public.my_desk_ok() from public, anon;
grant execute on function public.rec_ok(uuid), public.my_desk_ok() to authenticated;
drop policy if exists dm_staff on public.desk_messages;  drop policy if exists dm_member on public.desk_messages;
create policy dm_staff on public.desk_messages for select to authenticated using (gym_id = my_gym_id() and rec_ok(member_id));
create policy dm_member on public.desk_messages for select to authenticated using (member_id = my_member_id() and my_desk_ok());

/* =====================================================================
   2. staff <-> staff.  room: 'all', or the two people's ids in order, joined by '_'
   ===================================================================== */
create table if not exists public.staff_messages (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  room       text not null,
  staff_id   uuid references public.staff(id) on delete set null,
  body       text not null default '',
  photo_path text unique,
  gone       boolean not null default false,
  created_at timestamptz not null default now(),
  check (length(body) <= 1000 and (length(trim(body)) > 0 or photo_path is not null or gone))
);
create index if not exists staff_messages_idx on public.staff_messages (gym_id, room, created_at desc);
create table if not exists public.staff_reads (
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  room     text not null,
  staff_id uuid not null references public.staff(id) on delete cascade,
  read_at  timestamptz not null default now(),
  primary key (staff_id, room)
);
-- gym_id must stay out of the key: with both in it, Supabase sees a second link between staff and gyms and refuses staff queries that ask for the gym
alter table public.staff_reads drop constraint if exists staff_reads_pkey;
alter table public.staff_reads add constraint staff_reads_pkey primary key (staff_id, room);
alter table public.staff_messages enable row level security;  alter table public.staff_reads enable row level security;
revoke all on public.staff_messages, public.staff_reads from anon, authenticated;
grant select on public.staff_messages, public.staff_reads to authenticated;

create or replace function public.staff_room_ok(p_room text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare a uuid; b uuid; me uuid := auth.uid();
begin
  if my_gym_id() is null then return false; end if;
  if p_room = 'all' then return true; end if;
  if p_room !~ '^[0-9a-f-]{36}_[0-9a-f-]{36}$' then return false; end if;
  a := split_part(p_room, '_', 1)::uuid; b := split_part(p_room, '_', 2)::uuid;
  return a < b and me in (a, b) and exists (select 1 from staff where id = case when a = me then b else a end and gym_id = my_gym_id());
exception when invalid_text_representation then return false;
end $$;
revoke all on function public.staff_room_ok(text) from public, anon;
grant execute on function public.staff_room_ok(text) to authenticated;
drop policy if exists sm_read on public.staff_messages;  drop policy if exists sr_read on public.staff_reads;
create policy sm_read on public.staff_messages for select to authenticated using (gym_id = my_gym_id() and staff_room_ok(room));
create policy sr_read on public.staff_reads for select to authenticated using (gym_id = my_gym_id() and staff_room_ok(room));

/* =====================================================================
   3. photos: same private bucket.  gym/desk/member/name.jpg  and  gym/staff/room/name.jpg
   ===================================================================== */
create or replace function public.room_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; k text; r text;
begin
  if p_name !~ '^[0-9a-f-]{36}/(desk|staff)/[0-9a-z_-]{3,73}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; k := split_part(p_name, '/', 2); r := split_part(p_name, '/', 3);
  if k = 'staff' then return coalesce(g = my_gym_id() and staff_room_ok(r), false); end if;
  if not exists (select 1 from members where id = r::uuid and gym_id = g) then return false; end if;
  return coalesce((r::uuid = my_member_id() and my_desk_ok()) or (g = my_gym_id() and rec_ok(r::uuid)), false);
exception when invalid_text_representation then return false;
end $$;
create or replace function public.room_photo_used(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from desk_messages where photo_path = p_name) or exists (select 1 from staff_messages where photo_path = p_name)
$$;
create or replace function public.room_photo_add(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select room_photo_see(p_name) and (select count(*) from storage.objects o where o.bucket_id = 'chat-photos'
     and o.name like split_part(p_name, '/', 1) || '/' || split_part(p_name, '/', 2) || '/' || replace(split_part(p_name, '/', 3), '_', '\_') || '/%'
     and not room_photo_used(o.name)) < 10
$$;
create or replace function public.room_photo_del(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select room_photo_see(p_name) and (is_owner() or not room_photo_used(p_name)
    or exists (select 1 from desk_messages c where c.photo_path = p_name and ((c.from_member and c.member_id = my_member_id()) or (not c.from_member and c.staff_id = auth.uid())))
    or exists (select 1 from staff_messages c where c.photo_path = p_name and c.staff_id = auth.uid()))
$$;
revoke all on function public.room_photo_see(text), public.room_photo_used(text), public.room_photo_add(text), public.room_photo_del(text) from public, anon, authenticated;
grant execute on function public.room_photo_see(text), public.room_photo_add(text), public.room_photo_del(text) to authenticated;
drop policy if exists "room photos read" on storage.objects;  drop policy if exists "room photos add" on storage.objects;  drop policy if exists "room photos delete" on storage.objects;
create policy "room photos read" on storage.objects for select to authenticated using (bucket_id = 'chat-photos' and public.room_photo_see(name));
create policy "room photos add" on storage.objects for insert to authenticated with check (bucket_id = 'chat-photos' and public.room_photo_add(name));
create policy "room photos delete" on storage.objects for delete to authenticated using (bucket_id = 'chat-photos' and public.room_photo_del(name));
create or replace function public.room_photo_check(p_photo text, p_folder text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_photo is null then return; end if;
  if left(p_photo, length(p_folder) + 1) <> p_folder || '/' or not room_photo_see(p_photo) or room_photo_used(p_photo)
     or not exists (select 1 from storage.objects where bucket_id = 'chat-photos' and name = p_photo) then
    raise exception 'The photo didn’t arrive. Please send it again';
  end if;
end $$;
revoke all on function public.room_photo_check(text, text) from public, anon, authenticated;

create or replace function public.desk_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c desk_messages;
begin
  select * into c from desk_messages where id = p_id for update;
  if c.id is null or c.photo_path is null or not room_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update desk_messages set photo_path = null, body = '', gone = true where id = p_id;
end $$;
create or replace function public.staff_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c staff_messages;
begin
  select * into c from staff_messages where id = p_id for update;
  if c.id is null or c.photo_path is null or not room_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update staff_messages set photo_path = null, body = '', gone = true where id = p_id;
end $$;

/* ---------------- reception chat: the member's side ---------------- */
create or replace function public.member_desk() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; ok boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  ok := plus_allows(m.id, 'desk');
  if ok then update desk_messages set read_at = now() where member_id = m.id and not from_member and read_at is null; end if;
  return jsonb_build_object('on', ok, 'folder', m.gym_id::text || '/desk/' || m.id::text,
    'questions', (select to_jsonb(desk_questions) from gyms where id = m.gym_id),
    'items', case when ok then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_member, 'by', s.full_name, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from desk_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id) else '[]'::jsonb end);
end $$;

-- the last line of each of the member's chats, for their Messages page (marks nothing as read)
create or replace function public.member_chats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; c jsonb; d jsonb;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if plus_allows(m.id, 'coach') then
    select jsonb_build_object('last', case when gone then 'Photo deleted' else chat_words(body, photo_path) end, 'me', from_member, 'at', created_at,
      'new', (select count(*) from coach_messages where member_id = m.id and not from_member and read_at is null)) into c
      from coach_messages where member_id = m.id order by created_at desc limit 1;
  end if;
  if plus_allows(m.id, 'desk') then
    select jsonb_build_object('last', case when gone then 'Photo deleted' else chat_words(body, photo_path) end, 'me', from_member, 'at', created_at,
      'new', (select count(*) from desk_messages where member_id = m.id and not from_member and read_at is null)) into d
      from desk_messages where member_id = m.id order by created_at desc limit 1;
  end if;
  return jsonb_build_object('trainer', (select full_name from staff where id = m.pt_trainer and active), 'coach', c, 'desk', d);
end $$;

create or replace function public.member_desk_send(p_body text, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, ''));
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'desk') then raise exception 'Messages with reception are part of Giants Plus'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if (select count(*) from desk_messages where member_id = m.id and from_member and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That’s a lot of messages for one day. Please call the gym or ask at reception'; end if;
  perform room_photo_check(p_photo, m.gym_id::text || '/desk/' || m.id::text);
  insert into desk_messages (gym_id, member_id, from_member, photo_path, body) values (m.gym_id, m.id, true, p_photo, b);
  perform notify(m.gym_id, 'desk_message', 'Message for reception from ' || m.full_name, left(chat_words(b, p_photo), 120), 'desk:' || m.id,
                 'desk:' || m.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, null, m.section::text);
end $$;

/* ---------------- reception chat: the staff side ---------------- */
create or replace function public.desk_threads() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_boss() or has_role('{front_desk}')) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('member_id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section,
             'last', case when x.gone then 'Photo deleted' else chat_words(x.body, x.photo_path) end, 'me', not x.from_member, 'at', x.created_at, 'new', n.c) order by x.created_at desc), '[]'::jsonb)
    from members m
    join lateral (select * from desk_messages c where c.member_id = m.id order by c.created_at desc limit 1) x on true
    cross join lateral (select count(*) c from desk_messages c where c.member_id = m.id and c.from_member and c.read_at is null) n
   where m.gym_id = my_gym_id() and rec_ok(m.id));
end $$;

create or replace function public.desk_thread(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not rec_ok(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  -- "Seen" means reception saw it; the administrator looking in doesn't count
  if has_role('{front_desk}') then update desk_messages set read_at = now() where member_id = m.id and from_member and read_at is null; end if;
  return jsonb_build_object('name', m.full_name, 'code', m.member_code, 'section', m.section, 'folder', m.gym_id::text || '/desk/' || m.id::text,
    'login', coalesce(m.app_login, false), 'plus', plus_allows(m.id, 'desk'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', not x.from_member, 'mine', x.staff_id = auth.uid(), 'by', s.full_name, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from desk_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id));
end $$;

create or replace function public.desk_reply(p_member uuid, p_body text, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, ''));
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not rec_ok(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if not plus_allows(m.id, 'desk') then raise exception 'This member doesn’t have Giants Plus, so they can’t read messages in the app'; end if;
  perform room_photo_check(p_photo, m.gym_id::text || '/desk/' || m.id::text);
  insert into desk_messages (gym_id, member_id, from_member, staff_id, photo_path, body) values (m.gym_id, m.id, false, auth.uid(), p_photo, b);
  update desk_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  perform member_notify(m.id, 'desk_message', 'Message from Gym Reception', left(chat_words(b, p_photo), 120), 'desk',
                        'desk:' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;

-- the ready-made questions (empty: back to the app's own list)
create or replace function public.set_desk_questions(p text[]) returns void
language plpgsql security definer set search_path = public as $$
declare q text[];
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  select array_agg(left(trim(x), 120) order by o) into q from unnest(p) with ordinality t(x, o) where length(trim(x)) > 0;
  if cardinality(q) > 12 then raise exception 'Please keep it to 12 questions'; end if;
  update gyms set desk_questions = q where id = my_gym_id();
end $$;

/* ---------------- staff chats ---------------- */
create or replace function public.staff_rooms() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); me uuid := auth.uid();
begin
  if g is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (with r as (
      select 'all'::text as room, null::uuid as id, 'All staff'::text as name, null::text as role, null::text as section
      union all
      select case when s.id < me then s.id || '_' || me else me || '_' || s.id end, s.id, s.full_name, s.role::text, s.section::text
        from staff s where s.gym_id = g and s.active and s.id <> me)
    select jsonb_agg(jsonb_build_object('room', r.room, 'id', r.id, 'name', r.name, 'role', r.role, 'section', r.section,
        'last', case when x.gone then 'Photo deleted' else chat_words(x.body, x.photo_path) end, 'me', x.staff_id = me, 'by', case when r.room = 'all' and x.staff_id <> me then w.full_name end, 'at', x.created_at,
        'new', (select count(*) from staff_messages c where c.gym_id = g and c.room = r.room and c.staff_id is distinct from me
                 and c.created_at > coalesce((select read_at from staff_reads where gym_id = g and room = r.room and staff_id = me), (select created_at from staff where id = me), '-infinity')))
        order by x.created_at desc nulls last, (r.room = 'all') desc, r.name)
      from r left join lateral (select * from staff_messages c where c.gym_id = g and c.room = r.room order by c.created_at desc limit 1) x on true
             left join staff w on w.id = x.staff_id);
end $$;

create or replace function public.staff_room(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me uuid := auth.uid(); o staff;
begin
  if not staff_room_ok(p_room) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_room <> 'all' then select * into o from staff where gym_id = g and id::text in (split_part(p_room, '_', 1), split_part(p_room, '_', 2)) and id <> me; end if;
  -- only when there is something new, so that "Seen" doesn't go back and forth for ever
  if exists (select 1 from staff_messages c where c.gym_id = g and c.room = p_room and c.staff_id is distinct from me
              and c.created_at > coalesce((select read_at from staff_reads where gym_id = g and room = p_room and staff_id = me), '-infinity')) then
    insert into staff_reads (gym_id, room, staff_id, read_at) values (g, p_room, me, now()) on conflict (staff_id, room) do update set read_at = now();
  end if;
  return jsonb_build_object('name', case when p_room = 'all' then 'All staff' else o.full_name end, 'role', o.role, 'section', o.section, 'active', p_room = 'all' or coalesce(o.active, false),
    'folder', g::text || '/staff/' || p_room, 'people', case when p_room = 'all' then (select string_agg(full_name, ', ' order by full_name) from staff where gym_id = g and active) end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.staff_id = me, 'mine', x.staff_id = me, 'by', s.full_name, 'body', x.body, 'at', x.created_at, 'photo', x.photo_path, 'gone', x.gone,
        -- in the group: seen once everyone else has
        'read', not exists (select 1 from staff p where p.gym_id = g and p.active and p.id is distinct from x.staff_id and (p_room = 'all' or p.id = o.id) and p.created_at <= x.created_at
                  and not exists (select 1 from staff_reads r where r.gym_id = g and r.room = p_room and r.staff_id = p.id and r.read_at >= x.created_at))) order by x.created_at), '[]'::jsonb)
      from (select * from staff_messages where gym_id = g and room = p_room order by created_at desc limit 200) x left join staff s on s.id = x.staff_id));
end $$;

create or replace function public.staff_send(p_room text, p_body text, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; b text := trim(coalesce(p_body, '')); r record;
begin
  if not staff_room_ok(p_room) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into me from staff where id = auth.uid();
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if p_room <> 'all' and not exists (select 1 from staff where gym_id = g and active and id <> me.id and id::text in (split_part(p_room, '_', 1), split_part(p_room, '_', 2))) then
    raise exception 'This person no longer works here'; end if;
  perform room_photo_check(p_photo, g::text || '/staff/' || p_room);
  insert into staff_messages (gym_id, room, staff_id, photo_path, body) values (g, p_room, me.id, p_photo, b);
  for r in select id from staff where gym_id = g and active and id <> me.id and (p_room = 'all' or id::text in (split_part(p_room, '_', 1), split_part(p_room, '_', 2))) loop
    perform notify(g, 'staff_message', case when p_room = 'all' then me.full_name || ' to all staff' else 'Message from ' || me.full_name end, left(chat_words(b, p_photo), 120), 'staff:' || p_room,
                   'staff:' || p_room || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, r.id);
  end loop;
end $$;

revoke all on function public.desk_delete_photo(uuid), public.staff_delete_photo(uuid), public.member_desk(), public.member_chats(), public.member_desk_send(text, text), public.desk_threads(), public.desk_thread(uuid),
  public.desk_reply(uuid, text, text), public.set_desk_questions(text[]), public.staff_rooms(), public.staff_room(text), public.staff_send(text, text, text) from public, anon;
grant execute on function public.desk_delete_photo(uuid), public.staff_delete_photo(uuid), public.member_desk(), public.member_chats(), public.member_desk_send(text, text), public.desk_threads(), public.desk_thread(uuid),
  public.desk_reply(uuid, text, text), public.set_desk_questions(text[]), public.staff_rooms(), public.staff_room(text), public.staff_send(text, text, text) to authenticated;

/* ---------------- live ---------------- */
do $$ declare t text; begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['desk_messages', 'staff_messages', 'staff_reads'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 092_task_chat.sql =====
-- 092: every task has its own chat. Run after 072, 073, 074, 090 and 091. Safe to run again.
-- (If 074 or 091 is ever run again, run this file again after it.)
--
--   • The updates and replies already on a task become the start of its chat; nothing is lost.
--   • In it: the person doing the task, the person who gave it, the administrator, and the staff member's managers.
--   • Status changes (Started, Working on it, Waiting, Need help, Done, Reopened) and "asked for an update" show inside the chat.
--   • Photos, "Seen" and live messages work as in the other chats.
--   • A finished task's chat can be read but not written in, until the task is reopened.

alter table public.task_updates add column if not exists photo_path text;
alter table public.task_updates add column if not exists gone boolean not null default false;
create unique index if not exists task_updates_photo on public.task_updates (photo_path) where photo_path is not null;
-- photos only through task_say below; the older app keeps working
revoke insert, update, delete on public.task_updates from authenticated, anon;
grant insert (gym_id, task_id, by_staff, kind, body) on public.task_updates to authenticated;

create or replace function public.task_see(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select t.gym_id = my_gym_id() and (is_owner() or t.assigned_to = auth.uid() or t.created_by = auth.uid() or manages_staff(t.assigned_to))
                     from tasks t where t.id = p_task), false)
$$;
revoke all on function public.task_see(uuid) from public, anon;
grant execute on function public.task_see(uuid) to authenticated;

/* ---------------- who has read up to where ---------------- */
-- staff_id has no foreign key on purpose: with one, this table would become a second link between staff and tasks (see 091)
create table if not exists public.task_reads (
  task_id  uuid not null references public.tasks(id) on delete cascade,
  staff_id uuid not null,
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  read_at  timestamptz not null default now(),
  primary key (task_id, staff_id)
);
alter table public.task_reads enable row level security;
revoke all on public.task_reads from anon, authenticated;
grant select on public.task_reads to authenticated;
drop policy if exists tr_read on public.task_reads;
create policy tr_read on public.task_reads for select to authenticated using (gym_id = my_gym_id() and task_see(task_id));
-- the first time: what is already there counts as read, so nobody starts with a pile of "new" messages
insert into public.task_reads (task_id, staff_id, gym_id)
  select t.id, s.id, t.gym_id from public.tasks t join public.staff s on s.gym_id = t.gym_id and s.active
   where not exists (select 1 from public.task_reads)
on conflict do nothing;

/* ---------------- photos: gym/task/<task>/name.jpg in the same private bucket ---------------- */
create or replace function public.room_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; k text; r text;
begin
  if p_name !~ '^[0-9a-f-]{36}/(desk|staff|task)/[0-9a-z_-]{3,73}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; k := split_part(p_name, '/', 2); r := split_part(p_name, '/', 3);
  if k = 'staff' then return coalesce(g = my_gym_id() and staff_room_ok(r), false); end if;
  if k = 'task' then return coalesce(g = my_gym_id() and task_see(r::uuid), false); end if;
  if not exists (select 1 from members where id = r::uuid and gym_id = g) then return false; end if;
  return coalesce((r::uuid = my_member_id() and my_desk_ok()) or (g = my_gym_id() and rec_ok(r::uuid)), false);
exception when invalid_text_representation then return false;
end $$;
create or replace function public.room_photo_used(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from desk_messages where photo_path = p_name) or exists (select 1 from staff_messages where photo_path = p_name)
      or exists (select 1 from task_updates where photo_path = p_name)
$$;
create or replace function public.room_photo_del(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select room_photo_see(p_name) and (is_owner() or not room_photo_used(p_name)
    or exists (select 1 from desk_messages c where c.photo_path = p_name and ((c.from_member and c.member_id = my_member_id()) or (not c.from_member and c.staff_id = auth.uid())))
    or exists (select 1 from staff_messages c where c.photo_path = p_name and c.staff_id = auth.uid())
    or exists (select 1 from task_updates c where c.photo_path = p_name and c.by_staff = auth.uid()))
$$;
create or replace function public.task_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c task_updates;
begin
  select * into c from task_updates where id = p_id for update;
  if c.id is null or c.photo_path is null or not room_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update task_updates set photo_path = null, body = null, gone = true where id = p_id;
end $$;

/* ---------------- the chats ---------------- */
create or replace function public.task_words(p_kind text, p_body text, p_photo text, p_gone boolean) returns text
language sql immutable as $$
  select case when p_gone then 'Photo deleted' when length(trim(coalesce(p_body, ''))) > 0 or p_photo is not null then chat_words(coalesce(p_body, ''), p_photo)
    else case p_kind when 'started' then 'Started' when 'working' then 'Working on it' when 'waiting' then 'Waiting' when 'help' then 'Need help'
                     when 'done' then 'Done' when 'reopened' then 'Reopened' when 'ask' then 'Asked for an update' else '' end end
$$;

-- one line for each task somebody has written in; finished ones stay for two weeks
create or replace function public.task_chats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); me uuid := auth.uid();
begin
  if g is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('task', q.id, 'name', q.title, 'code', q.who, 'status', q.status, 'stage', q.stage, 'section', q.section,
             'last', q.last, 'me', q.by_staff = me, 'by', case when q.by_staff <> me then q.writer end, 'at', q.at, 'new', q.new) order by q.at desc), '[]'::jsonb)
    from (select t.id, t.title, t.status, t.stage, s.full_name as who, s.section, x.by_staff, x.at, w.full_name as writer, task_words(x.kind, x.body, x.photo_path, x.gone) as last,
                 case when t.assigned_to = me or t.created_by = me or exists (select 1 from task_updates u where u.task_id = t.id and u.by_staff = me) then
                   (select count(*) from task_updates u where u.task_id = t.id and u.by_staff <> me
                      and u.at > coalesce((select read_at from task_reads r where r.task_id = t.id and r.staff_id = me), (select created_at from staff where id = me), '-infinity')) else 0 end as new
            from tasks t join staff s on s.id = t.assigned_to
            join lateral (select * from task_updates u where u.task_id = t.id order by u.at desc limit 1) x on true
            left join staff w on w.id = x.by_staff
           where t.gym_id = g and (is_owner() or t.assigned_to = me or t.created_by = me or manages_staff(t.assigned_to))
             and (t.status = 'open' or (x.at > now() - interval '14 days' and exists (select 1 from task_updates u where u.task_id = t.id and u.kind <> 'done')))
           order by x.at desc limit 100) q);
end $$;

create or replace function public.task_chat(p_task uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t tasks; me uuid := auth.uid(); giver uuid;
begin
  if not task_see(p_task) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into t from tasks where id = p_task;
  giver := nullif(t.created_by, t.assigned_to);
  -- only when there is something new, so that "Seen" doesn't go back and forth for ever
  if exists (select 1 from task_updates u where u.task_id = t.id and u.by_staff <> me
              and u.at > coalesce((select read_at from task_reads where task_id = t.id and staff_id = me), '-infinity')) then
    insert into task_reads (task_id, staff_id, gym_id, read_at) values (t.id, me, t.gym_id, now()) on conflict (task_id, staff_id) do update set read_at = now();
  end if;
  return jsonb_build_object('name', t.title, 'details', t.details, 'status', t.status, 'stage', t.stage, 'urgent', t.urgent, 'due', t.due_date, 'done_at', t.done_at,
    'mine', t.assigned_to = me, 'who', (select full_name from staff where id = t.assigned_to), 'section', (select section from staff where id = t.assigned_to),
    'from', (select full_name from staff where id = t.created_by), 'from_me', t.created_by = me, 'member_id', t.member_id, 'folder', t.gym_id::text || '/task/' || t.id::text,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.by_staff = me, 'mine', x.by_staff = me, 'by', s.full_name, 'kind', x.kind, 'body', coalesce(x.body, ''), 'at', x.at, 'photo', x.photo_path, 'gone', x.gone,
        -- seen by the other side: the person doing the task, or the one who gave it
        'read', exists (select 1 from task_reads r where r.task_id = t.id and r.read_at >= x.at and r.staff_id <> x.by_staff
                          and (case when x.by_staff = t.assigned_to then giver is null or r.staff_id = giver else r.staff_id = t.assigned_to end))) order by x.at), '[]'::jsonb)
      from (select * from task_updates where task_id = t.id order by at desc limit 200) x left join staff s on s.id = x.by_staff));
end $$;

-- a message (kind 'note'), a new status, "asked for an update", done or reopened
create or replace function public.task_say(p_task uuid, p_kind text default 'note', p_body text default null, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t tasks; me uuid := auth.uid(); b text := nullif(trim(coalesce(p_body, '')), '');
begin
  if not task_see(p_task) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into t from tasks where id = p_task for update;
  if p_kind is null or p_kind not in ('note', 'started', 'working', 'waiting', 'help', 'ask', 'done', 'reopened') then raise exception 'Choose a status'; end if;
  if p_kind = 'note' and b is null and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if p_kind = 'reopened' and t.status = 'open' then raise exception 'This task is already open'; end if;
  if p_kind <> 'reopened' and t.status = 'done' then raise exception 'This task is finished. Reopen it to write again'; end if;
  if p_kind in ('started', 'working', 'waiting', 'help') and t.assigned_to <> me then raise exception 'Only the person doing the task can say where it’s at'; end if;
  if p_kind = 'ask' and t.assigned_to = me then raise exception 'This task is yours'; end if;
  if p_photo is not null then perform room_photo_check(p_photo, t.gym_id::text || '/task/' || t.id::text); end if;
  if p_kind = 'done' then update tasks set status = 'done', reply = coalesce(b, reply) where id = t.id;
  elsif p_kind = 'reopened' then update tasks set status = 'open' where id = t.id; end if;
  insert into task_updates (gym_id, task_id, by_staff, kind, body, photo_path) values (t.gym_id, t.id, me, p_kind, b, p_photo);
end $$;

revoke all on function public.task_delete_photo(uuid), public.task_chats(), public.task_chat(uuid), public.task_say(uuid, text, text, text) from public, anon;
grant execute on function public.task_delete_photo(uuid), public.task_chats(), public.task_chat(uuid), public.task_say(uuid, text, text, text) to authenticated;

/* ---------------- who is told ---------------- */
-- the person doing the task, the person who gave it, and the administrator or managers who wrote in the chat; never the writer.
-- Tapping it opens the task's chat.
create or replace function public.task_update_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; who text; ttl text; words text; r uuid;
begin
  select * into t from tasks where id = new.task_id;
  if not found then return new; end if;
  update tasks set last_update_at = case when new.kind = 'ask' then last_update_at else new.at end,
         stage = case when new.kind in ('started', 'working', 'waiting', 'help') and new.by_staff = t.assigned_to then new.kind
                      when new.kind in ('done', 'reopened') then null else stage end
   where id = t.id;
  select full_name into who from staff where id = new.by_staff;
  who := coalesce(who, 'Staff');
  ttl := case new.kind when 'started' then who || ' started: ' when 'working' then who || ' is working on: ' when 'waiting' then who || ' is waiting on: '
                       when 'help' then who || ' needs help with: ' when 'done' then who || ' finished: ' when 'reopened' then who || ' reopened: '
                       when 'ask' then who || ' asked for an update: ' else who || ' about: ' end || left(t.title, 80);
  words := case when new.photo_path is null then coalesce(new.body, '') else chat_words(coalesce(new.body, ''), new.photo_path) end;
  if new.kind = 'ask' and words = '' then words := 'Tap to answer.'; end if;
  for r in
    select s.id from staff s where s.gym_id = t.gym_id and s.active and s.id <> new.by_staff
       and (s.id = t.assigned_to
            or (new.kind <> 'ask' and s.id = t.created_by and new.kind <> 'done')        -- "Task done" already tells the giver (012)
            or (new.kind <> 'ask' and s.id is distinct from t.created_by and s.role::text in ('owner', 'manager') and exists (select 1 from task_updates u where u.task_id = t.id and u.by_staff = s.id)))
  loop
    perform notify(t.gym_id, 'task_update', ttl, left(words, 160), 'task:' || t.id, 'tu:' || new.id, r);
  end loop;
  return new;
end $$;

/* ---------------- live ---------------- */
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_reads') then
    alter publication supabase_realtime add table public.task_reads;
  end if;
end $$;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 093_public_shop.sql =====
-- =====================================================================
-- Giants Gym: Giants Gear on the website (gym.html)
--   Anyone can see what the shop sells, without signing in: name, photo,
--   note, price, offer, and "Available / Only a few left / Sold out /
--   Coming soon". Never the number in stock, the cost or the sales.
--   Settings -> Public page has a switch to take it off the website.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 081 and 086 first. Safe to run again.)
-- =====================================================================

create or replace function public.public_shop() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when coalesce((g.public_info ->> 'show_shop')::boolean, true) then
    (select coalesce(jsonb_agg(jsonb_build_object(
              'id', i.id, 'name', i.name, 'category', i.category, 'section', i.section, 'note', i.note, 'unit', i.unit,
              'price', i.price,
              'now', case when i.coming_soon then i.price else shop_offer_price(i) end,
              'offer_type', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_type end,
              'offer_value', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_value end,
              'offer_until', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_until end,
              'photo', i.photo_path,
              'soon_on', case when i.coming_soon and i.coming_on >= (now() at time zone 'Asia/Karachi')::date then i.coming_on end,
              'state', case when i.coming_soon then 'soon' when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
            order by i.coming_soon, (i.stock <= 0), i.category, i.name), '[]'::jsonb)
       from shop_items i where i.gym_id = g.id and i.active) end
  from gyms g order by g.created_at limit 1       -- the same gym as public_gym_info
$$;
revoke all on function public.public_shop() from public;
grant execute on function public.public_shop() to anon, authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 094_voice_messages.sql =====
-- =====================================================================
-- Giants Gym: voice messages in every chat (trainer, Gym Reception, staff and tasks)
--   * Recordings go in the same private place as the photos, with the same rules: only the people in
--     that chat can hear them; the sender or the administrator can delete them.
--   * Up to 2 minutes each. The name ends in the length: …_012.webm is 12 seconds.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 090, 091 and 092 first. Safe to run again. If you ever run one of those again, run this one after.)
-- =====================================================================
update storage.buckets set allowed_mime_types = array['image/jpeg', 'audio/mp4', 'audio/webm', 'audio/ogg'] where id = 'chat-photos';

create or replace function public.chat_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; m uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}(\.jpg|_[0-9]{3}\.(m4a|webm|ogg))$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; m := split_part(p_name, '/', 2)::uuid;
  if not exists (select 1 from members where id = m and gym_id = g) then return false; end if;
  return coalesce((m = my_member_id() and my_chat_ok()) or (g = my_gym_id() and is_coach() and can_coach(m)), false);
exception when invalid_text_representation then return false;
end $$;

create or replace function public.room_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; k text; r text;
begin
  if p_name !~ '^[0-9a-f-]{36}/(desk|staff|task)/[0-9a-z_-]{3,73}/[0-9a-f-]{36}(\.jpg|_[0-9]{3}\.(m4a|webm|ogg))$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; k := split_part(p_name, '/', 2); r := split_part(p_name, '/', 3);
  if k = 'staff' then return coalesce(g = my_gym_id() and staff_room_ok(r), false); end if;
  if k = 'task' then return coalesce(g = my_gym_id() and task_see(r::uuid), false); end if;
  if not exists (select 1 from members where id = r::uuid and gym_id = g) then return false; end if;
  return coalesce((r::uuid = my_member_id() and my_desk_ok()) or (g = my_gym_id() and rec_ok(r::uuid)), false);
exception when invalid_text_representation then return false;
end $$;

-- the words for the chat list and the notification
create or replace function public.chat_words(p_body text, p_photo text) returns text
language sql immutable as $$
  select case when p_photo is null then p_body
    when p_photo !~ '\.jpg$' then '🎤 Voice message' || coalesce(' (' || (substring(p_photo from '_([0-9]{3})\.')::int / 60) || ':' || lpad((substring(p_photo from '_([0-9]{3})\.')::int % 60)::text, 2, '0') || ')', '')
    when length(trim(coalesce(p_body, ''))) = 0 then '📷 Photo' else '📷 ' || p_body end
$$;

-- the app shows the microphone only when this answers
create or replace function public.chat_voice_on() returns boolean language sql immutable as $$ select true $$;
revoke all on function public.chat_voice_on() from public, anon;
grant execute on function public.chat_voice_on() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 095_launch_and_app_usage.sql =====
-- =====================================================================
-- Giants Gym
--   1. The Giants Plus launch offer can be on for Gents and off for Ladies (or the other way round),
--      each with its own end date.
--   2. Analysis -> Members app (administrator only): which parts of the members app are used most.
--      Counts only: how many times a page was opened or a button tapped, and for how long. Nothing
--      that members write, search or log is recorded here, and the report never names a member.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 091 first. Safe to run again. If you ever run 091 again, run this one after.)
-- =====================================================================

/* ---------------- 1. launch offer by section ---------------- */
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member
              and (gym_id = my_gym_id() or user_id = auth.uid() or auth.uid() is null)),
       cfg as (select g.plus as c, m.section::text as sec, (now() at time zone g.timezone)::date as today, plus_blocked_why(m.id) as why, m.is_self,
                      case when m.is_self then null else m.plus_off_at end as off_at
                 from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       next as (select max(end_date) as until from member_plus where member_id = p_member
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       -- the launch offer of this member's section; settings saved before 095 count for both
       o as (select coalesce((cfg.c->>('free_' || cfg.sec))::boolean, (cfg.c->>'free')::boolean, true) as free,
                    nullif(case when cfg.c ? ('free_until_' || cfg.sec) then cfg.c->>('free_until_' || cfg.sec) else cfg.c->>'free_until' end, '') as until from cfg),
       f as (select cfg.off_at is null and o.free and (o.until is null or o.until::date >= cfg.today) as free, o.until from cfg, o)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', f.free,
    'free_until', case when cfg.off_at is null then f.until end,
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'diet', coalesce((cfg.c->>'diet')::boolean, true),
    'coach', coalesce((cfg.c->>'coach')::boolean, true),
    'desk', coalesce((cfg.c->>'desk')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'blocked', cfg.why,
    'off', cfg.off_at is not null,
    'on', cfg.is_self or (cfg.why is null and (f.free or coalesce(paid.until >= cfg.today, false))))
  from cfg, paid, next, f
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb; fg boolean := coalesce((p->>'free_gents')::boolean, (p->>'free')::boolean, true); fl boolean := coalesce((p->>'free_ladies')::boolean, (p->>'free')::boolean, true);
  ug text := nullif(case when p ? 'free_until_gents' then p->>'free_until_gents' else p->>'free_until' end, ''); ul text := nullif(case when p ? 'free_until_ladies' then p->>'free_until_ladies' else p->>'free_until' end, '');
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', fg and fl, 'free_gents', fg, 'free_ladies', fl,
    'free_until', case when fg and fl and ug is not distinct from ul then ug end,
    'free_until_gents', case when fg then ug end, 'free_until_ladies', case when fl then ul end,
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true),
    'nutrition', coalesce((p->>'nutrition')::boolean, true),
    'lifts', coalesce((p->>'lifts')::boolean, true),
    'diet', coalesce((p->>'diet')::boolean, true),
    'coach', coalesce((p->>'coach')::boolean, true),
    'desk', coalesce((p->>'desk')::boolean, true));
  perform ug::date, ul::date;
  if not (fg and fl) and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off the launch offer'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;

-- the settings page shows the two switches as soon as this answers
create or replace function public.plus_by_section() returns boolean language sql immutable as $$ select true $$;
revoke all on function public.plus_by_section() from public, anon;
grant execute on function public.plus_by_section() to authenticated;

/* ---------------- 2. how the members app is used ---------------- */
-- one line per member, day and thing. key: v:page opened, t:button tapped, o:app opened, h:hour it was opened, d:installed app or browser
create table if not exists public.app_usage (
  member_id uuid not null references public.members(id) on delete cascade,
  day       date not null,
  key       text not null,
  gym_id    uuid not null references public.gyms(id) on delete cascade,
  n         int not null default 0,
  secs      int not null default 0,
  primary key (member_id, day, key)
);
create index if not exists app_usage_gym_day on public.app_usage (gym_id, day);
alter table public.app_usage enable row level security;      -- no policies: only the two functions below reach it
revoke all on public.app_usage from anon, authenticated;

-- the members app sends its counts: { "2026-12-28": { "v:home": [times, seconds], … } }
create or replace function public.member_usage(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m members; today date; d record; k record; dd date; c int := 0;
begin
  select * into m from members where user_id = auth.uid() and active and app_login and not is_self;
  if not found or jsonb_typeof(p) <> 'object' then return; end if;
  today := (now() at time zone (select timezone from gyms where id = m.gym_id))::date;
  for d in select key, value from jsonb_each(p) limit 8 loop
    if d.key !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(d.value) <> 'object' then continue; end if;
    begin dd := d.key::date; exception when others then continue; end;
    if dd > today + 1 or dd < today - 7 then continue; end if;
    dd := least(dd, today);
    for k in select key, value from jsonb_each(d.value) loop
      c := c + 1; exit when c > 200;
      if k.key !~ '^[vtohd]:[a-z0-9_.-]{1,40}$' or jsonb_typeof(k.value) <> 'array' or jsonb_typeof(k.value->0) <> 'number' or jsonb_typeof(k.value->1) <> 'number' then continue; end if;
      insert into app_usage (member_id, day, key, gym_id, n, secs)
      values (m.id, dd, k.key, m.gym_id, least(greatest((k.value->>0)::numeric, 0), 500)::int, least(greatest((k.value->>1)::numeric, 0), 14400)::int)
      on conflict (member_id, day, key) do update set n = least(app_usage.n + excluded.n, 2000), secs = least(app_usage.secs + excluded.secs, 43200);
    end loop;
  end loop;
  if random() < 0.01 then delete from app_usage where gym_id = m.gym_id and day < today - 800; end if;     -- two years are enough
end $$;

create or replace function public.usage_report(p_from date, p_to date, p_prev_from date default null, p_prev_to date default null, p_section text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); r jsonb; first_day date;
begin
  if g is null or not is_owner() then raise exception 'Only the administrator can see this' using errcode = '42501'; end if;
  select min(day) into first_day from app_usage where gym_id = g;
  with mem as (select id, app_last_seen from members where gym_id = g and not is_self and active and app_login and user_id is not null and (p_section is null or section::text = p_section)),
       u as (select a.* from app_usage a join members m on m.id = a.member_id where a.gym_id = g and not m.is_self and (p_section is null or m.section::text = p_section)),
       cur as (select * from u where day between p_from and p_to)
  select jsonb_build_object(
    'since', first_day,
    'logins', (select count(*) from mem), 'never', (select count(*) from mem where app_last_seen is null),
    'quiet', (select count(*) from mem where app_last_seen < now() - interval '14 days'),
    'active', (select count(distinct member_id) from cur),
    'opens', (select coalesce(sum(n), 0) from cur where key = 'o:open'),
    'secs', (select coalesce(sum(secs), 0) from cur where key like 'v:%'),
    'prev', case when first_day <= p_prev_from then jsonb_build_object('active', (select count(distinct member_id) from u where day between p_prev_from and p_prev_to),
              'opens', (select coalesce(sum(n), 0) from u where day between p_prev_from and p_prev_to and key = 'o:open')) end,
    'keys', (select coalesce(jsonb_agg(jsonb_build_object('k', key, 'n', n, 'm', m, 's', s) order by n desc), '[]'::jsonb)
               from (select key, sum(n) n, count(distinct member_id) m, sum(secs) s from cur where key ~ '^[vtd]:' group by key) q),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('d', day, 'm', m, 'n', n) order by day), '[]'::jsonb)
               from (select day, count(distinct member_id) m, coalesce(sum(n) filter (where key = 'o:open'), 0) n from cur group by day) q),
    'hours', (select coalesce(jsonb_object_agg(substr(key, 3), n), '{}'::jsonb) from (select key, sum(n) n from cur where key like 'h:%' group by key) q)
  ) into r;
  return r;
end $$;
revoke all on function public.member_usage(jsonb), public.usage_report(date, date, date, date, text) from public, anon;
grant execute on function public.member_usage(jsonb), public.usage_report(date, date, date, date, text) to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 096_member_in_staff_chat.sql =====
-- =====================================================================
-- Giants Gym: attach a member to a message in the staff and task chats
--   * The message shows the member's name to everyone in that chat.
--   * The member's card opens beside the chat only for people who may already see that member:
--     the administrator, managers, the reception of the member's section, and the member's own trainer.
--     Each sees what their role allows (trainers still see no money).
--   * You can only attach a member you can see yourself.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 091, 092 and 094 first. Safe to run again.)
-- =====================================================================
alter table public.staff_messages add column if not exists member_id uuid references public.members(id) on delete set null;
alter table public.task_updates   add column if not exists member_id uuid references public.members(id) on delete set null;
create index if not exists staff_messages_member_idx on public.staff_messages (member_id) where member_id is not null;
create index if not exists task_updates_member_idx   on public.task_updates (member_id) where member_id is not null;

-- the same people as the members list (076)
create or replace function public.member_card_ok(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = p_member and m.gym_id = my_gym_id() and not m.is_self
    and (is_boss() or desk_ok(m.section) or (has_role('{trainer}') and (m.pt_trainer = auth.uid() or has_pt_request(m.id)))))
$$;
create or replace function public.member_tag(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'can', member_card_ok(m.id))
    from members m where m.id = p_member and m.gym_id = my_gym_id()
$$;
revoke all on function public.member_card_ok(uuid), public.member_tag(uuid) from public, anon, authenticated;

-- the chats as before (091, 092), plus who each message is about
create or replace function public.staff_room_about(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb := staff_room(p_room);      -- refuses anyone who isn't in this chat
begin
  return d || jsonb_build_object('members', (select coalesce(jsonb_object_agg(x.id, member_tag(x.member_id)), '{}'::jsonb)
    from (select id, member_id, gone from staff_messages where gym_id = my_gym_id() and room = p_room order by created_at desc limit 200) x where x.member_id is not null and not x.gone));
end $$;
create or replace function public.task_chat_about(p_task uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb := task_chat(p_task);
begin
  return d || jsonb_build_object('member', member_tag(nullif(d->>'member_id', '')::uuid),
    'members', (select coalesce(jsonb_object_agg(x.id, member_tag(x.member_id)), '{}'::jsonb)
      from (select id, member_id, gone from task_updates where task_id = p_task order by at desc limit 200) x where x.member_id is not null and not coalesce(x.gone, false)));
end $$;

-- the words for the notification and the chat list: the name, then the message
create or replace function public.staff_send_about(p_room text, p_body text, p_member uuid, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b text := trim(coalesce(p_body, '')); n text;
begin
  if not staff_room_ok(p_room) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not member_card_ok(p_member) then raise exception 'You can only attach members you can see' using errcode = '42501'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  select '👤 ' || full_name into n from members where id = p_member;
  perform staff_send(p_room, left(concat_ws(': ', n, nullif(b, '')), 1000), p_photo);
  update staff_messages set member_id = p_member, body = case when b <> '' then b when p_photo is null then n else '' end
   where gym_id = my_gym_id() and room = p_room and staff_id = auth.uid() and created_at = now();
end $$;
create or replace function public.task_say_about(p_task uuid, p_body text, p_member uuid, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b text := trim(coalesce(p_body, '')); n text;
begin
  if not task_see(p_task) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not member_card_ok(p_member) then raise exception 'You can only attach members you can see' using errcode = '42501'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  select '👤 ' || full_name into n from members where id = p_member;
  perform task_say(p_task, 'note', left(concat_ws(': ', n, nullif(b, '')), 1000), p_photo);
  update task_updates set member_id = p_member, body = case when b <> '' then b when p_photo is null then n end
   where task_id = p_task and by_staff = auth.uid() and at = now();
end $$;
revoke all on function public.staff_room_about(text), public.task_chat_about(uuid), public.staff_send_about(text, text, uuid, text), public.task_say_about(uuid, text, uuid, text) from public, anon;
grant execute on function public.staff_room_about(text), public.task_chat_about(uuid), public.staff_send_about(text, text, uuid, text), public.task_say_about(uuid, text, uuid, text) to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 097_public_plus.sql =====
-- =====================================================================
-- Giants Gym: Giants Plus on the public website
--   * What is in the package now, and for which section the launch offer is running, straight from
--     Settings -> Giants Plus, so the website always says the same as the members app.
--   * The price only when "Show membership fees" is ticked for the public page.
--   * Nothing at all when Giants Plus is blocked for everyone. No member's details, ever.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 091 and 095 first. Safe to run again.)
-- =====================================================================
create or replace function public.public_plus() returns jsonb
language sql stable security definer set search_path = public as $$
  with g as (select coalesce(plus, '{}'::jsonb) as c, plus_block as b, public_info as i, (now() at time zone coalesce(timezone, 'Asia/Karachi'))::date as today
               from gyms order by created_at limit 1),
       s as (select x.sec, coalesce((c->>('free_' || x.sec))::boolean, (c->>'free')::boolean, true) as free,
                    nullif(case when c ? ('free_until_' || x.sec) then c->>('free_until_' || x.sec) else c->>'free_until' end, '')::date as until
               from g, (values ('gents'), ('ladies')) x(sec) where b is distinct from x.sec)
  select case when b = 'all' or coalesce((i->>'show_plus')::boolean, true) is false then jsonb_build_object('off', true) else jsonb_build_object(
    'name', coalesce(nullif(trim(c->>'name'), ''), 'Giants Plus'),
    'items', (select coalesce(jsonb_agg(k order by n), '[]'::jsonb) from unnest(array['workout', 'diet', 'coach', 'nutrition', 'lifts', 'videos', 'consult', 'desk']) with ordinality u(k, n) where coalesce((c->>k)::boolean, true)),
    'price', case when (i->>'show_prices')::boolean and coalesce((c->>'price')::numeric, 0) > 0 then (c->>'price')::numeric end,
    'for', (select jsonb_agg(sec order by sec) from s),
    'free', (select coalesce(jsonb_object_agg(sec, until), '{}'::jsonb) from s, g gg where s.free and (until is null or until >= gg.today))) end
  from g
$$;
revoke all on function public.public_plus() from public;
grant execute on function public.public_plus() to anon, authenticated;
notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 098_admission_by_section.sql =====
-- =====================================================================
-- Giants Gym: a separate admission fee for gents and for ladies
--   * Set both in Plans & Fees -> Admission fee. Until the ladies' fee is set, ladies pay the same as now.
--   * Used at registration (typed or scanned) by the member's own section, and shown on the website when fees are shown.
--   * Members who already registered are not changed.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 022, 034 and 056 first. Safe to run again; if one of those is ever run again, run this one after it.)
-- =====================================================================
alter table public.gyms add column if not exists admission_fee_ladies numeric(10,2) check (admission_fee_ladies >= 0);

-- managers may change it too, like the admission fee
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'section_hours', 'admission_fee', 'admission_fee_ladies', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies', 'day_pass_types'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;

create or replace function public.register_member(
  p_full_name text, p_phone text, p_section public.gym_section,
  p_date_of_birth date default null,
  p_emergency_name text default null, p_emergency_phone text default null, p_notes text default null,
  p_blood_pressure text default null, p_conditions text default null, p_injuries text default null, p_medications text default null,
  p_plan uuid default null, p_start date default null,
  p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method public.payment_method default 'cash',
  p_discount numeric default 0, p_due_by date default null,
  p_waive_admission boolean default false
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  g gyms; m members; pl plans; sub subscriptions; pay payments;
  v_price numeric; v_adm numeric; v_disc numeric := 0; v_start date := coalesce(p_start, current_date); w admission_waivers;
begin
  if gid is null then raise exception 'Your login isn''t linked to a gym'; end if;
  select * into g from gyms where id = gid;
  -- each section has its own admission fee; ladies pay the gents' one until theirs is set
  if p_section = 'ladies' then g.admission_fee := coalesce(g.admission_fee_ladies, g.admission_fee); end if;
  -- only the administrator may register with just a name; the rest is filled in later
  if coalesce(trim(p_phone), '') = '' and not is_owner() then raise exception 'Enter a phone number'; end if;

  insert into members (gym_id, full_name, phone, section, date_of_birth, emergency_contact_name, emergency_contact_phone, notes, details_pending)
  values (gid, p_full_name, nullif(trim(p_phone), ''), p_section, p_date_of_birth, nullif(trim(p_emergency_name), ''), nullif(trim(p_emergency_phone), ''), nullif(trim(p_notes), ''),
          coalesce(trim(p_phone), '') = '' or p_plan is null)
  returning * into m;

  if coalesce(p_blood_pressure, p_conditions, p_injuries, p_medications) is not null then
    insert into health_screening (member_id, gym_id, blood_pressure, conditions, injuries, medications, updated_by)
    values (m.id, gid, nullif(trim(p_blood_pressure), ''), nullif(trim(p_conditions), ''), nullif(trim(p_injuries), ''), nullif(trim(p_medications), ''), auth.uid());
  end if;

  if p_plan is not null then
    select * into pl from plans where id = p_plan and gym_id = gid and active;
    if not found then raise exception 'Choose a membership plan'; end if;
    v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
    v_adm   := case when is_boss() then coalesce(p_admission, g.admission_fee) else g.admission_fee end;
    -- the administrator switches the admission fee off straight away; anyone else asks for it
    if p_waive_admission and is_owner() then v_adm := 0; end if;
    v_disc  := check_discount(p_discount, v_price);
    if coalesce(p_amount, 0) > v_price - v_disc + v_adm then raise exception 'The amount received is more than the total'; end if;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
    values (gid, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, v_adm, auth.uid(), v_disc,
            case when coalesce(p_amount, 0) < v_price - v_disc + v_adm then p_due_by end)
    returning * into sub;

    if coalesce(p_amount, 0) > 0 then
      insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
      values (gid, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Registration')
      returning * into pay;
    end if;

    if p_waive_admission and not is_owner() and v_adm > 0 then
      insert into admission_waivers (gym_id, member_id, subscription_id, amount, section)
      values (gid, m.id, sub.id, v_adm, m.section) returning * into w;
    end if;
  end if;

  return jsonb_build_object(
    'member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section,
    'registration_status', m.registration_status,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date,
    'price', sub.price, 'admission_fee', sub.admission_fee, 'discount', coalesce(sub.discount, 0), 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', coalesce(sub.price + sub.admission_fee, 0) - coalesce(pay.amount, 0),
    'waiver', case when w.id is not null then 'requested' when p_waive_admission and is_owner() then 'approved' end);
end $$;

create or replace function public.public_gym_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', g.name, 'address', g.address, 'phone', g.phone,
    'gents_open', to_char(g.gents_open, 'HH24:MI'), 'gents_close', to_char(g.gents_close, 'HH24:MI'),
    'ladies_open', to_char(g.ladies_open, 'HH24:MI'), 'ladies_close', to_char(g.ladies_close, 'HH24:MI'),
    'season', gym_season(g.id),
    'slots', jsonb_build_object('gents', section_slots(g.id, 'gents'), 'ladies', section_slots(g.id, 'ladies')),
    'seasons', g.section_hours - 'mode',
    'timezone', g.timezone,
    'community', case when coalesce((g.public_info ->> 'show_community')::boolean, true) then g.whatsapp_community_url end,
    'info', g.public_info - 'show_prices',
    'supervisor', jsonb_build_object('name', g.supervisor ->> 'name', 'title', g.supervisor ->> 'title', 'credentials', g.supervisor ->> 'credentials'),
    'admission_fee', case when (g.public_info ->> 'show_prices')::boolean then g.admission_fee end,
    'admission', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.admission_fee, 'ladies', coalesce(g.admission_fee_ladies, g.admission_fee)) end,
    'day_pass', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.day_pass_price, 'ladies', coalesce(g.day_pass_price_ladies, g.day_pass_price)) end,
    'plans', case when (g.public_info ->> 'show_prices')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'days', p.duration_days, 'months', p.duration_months,
                                                    'section', p.section, 'pt', p.includes_pt) order by p.section nulls first, p.price), '[]'::jsonb)
         from plans p where p.gym_id = g.id and p.active) end)
  from gyms g order by g.created_at limit 1
$$;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== 099_practice_accounts.sql =====
-- =====================================================================
-- 099: Training accounts for new receptionists.
--   Settings → Front desk → Training accounts: a switch per receptionist.
--   While it is on, that login works inside its own private practice gym: the same screens, plans,
--   prices, shop items and lockers, with sample members. It cannot see or change any real member,
--   payment or total, and it uses no real receipt numbers. The app ticks each task by itself.
--   Fingerprint attendance of the receptionist keeps working as normal.
--   Switch off: the login is back in the real gym.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

create table if not exists public.practice_accounts (
  staff_id      uuid primary key references public.staff(id) on delete cascade,
  practice_gym  uuid unique,                    -- its private practice gym
  is_on         boolean not null default false,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  switched_by   uuid,
  done          jsonb not null default '{}'::jsonb,   -- task -> when it was done
  fingers       uuid[] not null default '{}'          -- practice members whose finger was "scanned"
);
alter table public.practice_accounts enable row level security;     -- no policies: only the functions below
revoke all on public.practice_accounts from anon, authenticated;

create or replace function public.my_practice_gym() returns uuid
language sql stable security definer set search_path = public as $$
  select p.practice_gym from practice_accounts p join staff s on s.id = p.staff_id
   where p.staff_id = auth.uid() and p.is_on and s.active and s.role::text = 'front_desk'
$$;
create or replace function public.is_practice_gym(p_gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from practice_accounts where practice_gym = p_gym)
$$;
revoke all on function public.my_practice_gym(), public.is_practice_gym(uuid) from public, anon;
grant execute on function public.my_practice_gym(), public.is_practice_gym(uuid) to authenticated;

-- Every rule in the database asks "which gym is this login in?" here.
create or replace function public.my_gym_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select p.practice_gym from practice_accounts p where p.staff_id = s.id and p.is_on and s.role::text = 'front_desk'), s.gym_id)
    from staff s where s.id = auth.uid() and s.active
$$;

-- a person can always read their own staff row (their real gym is not the practice gym)
drop policy if exists staff_read_self on public.staff;
create policy staff_read_self on public.staff for select to authenticated using (id = auth.uid());

-- This login's staff row, with the gym it is working in now
create or replace function public.my_staff_row() returns setof public.staff
language plpgsql stable security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where id = auth.uid() and active;
  if not found then return; end if;
  s.gym_id := my_gym_id();
  return next s;
end $$;
revoke all on function public.my_staff_row() from public, anon, authenticated;

create or replace function public.locker_me() returns public.staff
language plpgsql stable security definer set search_path = public as $$
declare me staff;
begin
  select * into me from my_staff_row();
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can manage lockers'; end if;
  return me;
end $$;

do $$
declare d text; a text := 'select * into me from staff where id = auth.uid() and active and gym_id = g;';
begin
  select pg_get_functiondef(oid) into d from pg_proc where proname = 'shop_sell' and pronamespace = 'public'::regnamespace;
  if d is null then raise exception 'Run 063 and 064 (Shop) first'; end if;
  if position(a in d) > 0 then execute replace(d, a, 'select * into me from my_staff_row();');
  elsif position('my_staff_row()' in d) = 0 then raise exception 'shop_sell is not the version this file expects'; end if;
end $$;

-- A training account is open at any hour
create or replace function public.desk_ok(p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff s
     where s.id = auth.uid() and s.active and s.role = 'front_desk'
       and (s.section is null or s.section = p_sec)
       and (s.training_access or section_open(s.gym_id, p_sec) or my_practice_gym() is not null))
$$;
create or replace function public.desk_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', s.role, 'section', s.section, 'active', s.active,
    'open', case when s.role = 'front_desk' and s.section is not null then s.training_access or section_open(s.gym_id, s.section) or my_practice_gym() is not null else true end,
    'hours_open', case when s.section is not null then section_open(s.gym_id, s.section) else true end,
    'training', s.role = 'front_desk' and s.training_access,
    'practice', my_practice_gym(),
    'opens',  case when s.section is not null then section_slots(s.gym_id, s.section) -> 0 ->> 0 end,
    'closes', case when s.section is not null then section_slots(s.gym_id, s.section) -> -1 ->> 1 end,
    'slots',  case when s.section is not null then section_slots(s.gym_id, s.section) end,
    'season', gym_season(s.gym_id))
  from staff s join gyms g on g.id = s.gym_id
  where s.id = auth.uid()
$$;

-- ---------- Receipt numbers: practice receipts count 1, 2, 3 on their own, so real numbers have no gaps ----------
create or replace function public.give_receipt_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if is_practice_gym(new.gym_id) then
    execute format('select coalesce(max(receipt_no), 0) + 1 from public.%I where gym_id = $1', tg_table_name) into n using new.gym_id;
  elsif tg_table_name = 'payments' then n := nextval('public.payments_receipt_seq');
  else n := nextval('public.sales_receipt_seq'); end if;
  new.receipt_no := n;                 -- always given here; a number can't be chosen
  return new;
end $$;
do $$
declare t text; n bigint; used boolean;
begin
  foreach t in array array['payments', 'sales'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'receipt_no' and is_identity = 'YES') then
      execute format('lock table public.%I in access exclusive mode', t);
      execute format('select last_value, is_called from %s', pg_get_serial_sequence('public.' || t, 'receipt_no')) into n, used;
      execute format('create sequence if not exists public.%I', t || '_receipt_seq');
      perform setval(format('public.%I', t || '_receipt_seq')::regclass, n, used);      -- carries on from the same number
      execute format('alter table public.%I alter column receipt_no drop identity', t);
    end if;
    execute format('revoke all on sequence public.%I from anon, authenticated', t || '_receipt_seq');
    execute format('drop trigger if exists aa_receipt_no on public.%I', t);
    execute format('create trigger aa_receipt_no before insert on public.%I for each row execute function public.give_receipt_no()', t);
  end loop;
end $$;

-- deleting a whole (practice) gym: nothing to take off a fingerprint machine
create or replace function public.bio_member_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.bio_id is not null and exists (select 1 from gyms where id = old.gym_id) then
    insert into bio_retired (gym_id, bio_id, name) values (old.gym_id, old.bio_id, old.full_name) on conflict do nothing;
  end if;
  return old;
end $$;

-- ---------- A fresh practice gym ----------
create or replace function public.practice_build(p_staff uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare s staff; src gyms; g uuid := gen_random_uuid(); old uuid; sec gym_section; t date; pl plans; r record;
        mid uuid; sid uuid; fee numeric; n int := 0; nm text[]; fr date; en date; paid numeric;
begin
  select * into s from staff where id = p_staff;
  select * into src from gyms where id = s.gym_id;
  sec := coalesce(s.section, 'gents');
  t := gym_today(s.gym_id);
  select practice_gym into old from practice_accounts where staff_id = p_staff;

  insert into gyms select * from jsonb_populate_record(null::gyms, to_jsonb(src) || jsonb_build_object(
    'id', g, 'created_at', now(), 'next_member_no', 1, 'member_prefix', 'P', 'require_approval', false,
    'whatsapp_community_url', null, 'bio_off_ignored_at', null));
  insert into practice_accounts (staff_id, practice_gym) values (p_staff, g)
    on conflict (staff_id) do update set practice_gym = g, started_at = now(), finished_at = null, done = '{}'::jsonb, fingers = '{}';
  if old is not null then              -- the old practice gym goes, with everything in it
    delete from shop_moves where gym_id = old; delete from sales where gym_id = old; delete from gyms where id = old;
  end if;

  insert into plans (gym_id, name, duration_days, duration_months, price, includes_pt, active, section)
    select g, name, duration_days, duration_months, price, includes_pt, true, section from plans
     where gym_id = s.gym_id and active and (section is null or section = sec);
  if not exists (select 1 from plans where gym_id = g) then
    insert into plans (gym_id, name, duration_days, duration_months, price, active) values (g, 'Monthly', 30, 1, 3000, true);
  end if;
  insert into shop_items (gym_id, name, category, price, stock, unit, offer_type, offer_value, offer_until, photo_path, low_at)
    select g, name, category, price, 20, unit, offer_type, offer_value, offer_until, photo_path, 0 from shop_items
     where gym_id = s.gym_id and active and not coalesce(coming_soon, false) and price > 0 and (section is null or section = sec) order by name limit 30;
  if not exists (select 1 from shop_items where gym_id = g) then
    insert into shop_items (gym_id, name, category, price, stock) values (g, 'Shaker bottle', 'accessory', 800, 20), (g, 'Gym gloves', 'accessory', 1500, 20);
  end if;
  insert into lockers (gym_id, section, number, rent)
    select g, sec, 'P' || x, coalesce((select max(rent) from lockers where gym_id = s.gym_id and active and rent > 0), 500) from generate_series(1, 6) x;

  -- five sample members, on the shortest plan
  select * into pl from plans where gym_id = g and not includes_pt order by duration_days, price limit 1;
  if not found then select * into pl from plans where gym_id = g order by duration_days, price limit 1; end if;
  fee := pl.price;
  nm := case when sec = 'ladies' then array['Ayesha Practice', 'Hina Practice', 'Maryam Practice', 'Sadia Practice', 'Zara Practice']
             else array['Asad Practice', 'Bilal Practice', 'Danish Practice', 'Imran Practice', 'Kamran Practice'] end;
  for r in select * from (values (1, -6, 1.0), (2, 2, 1.0), (3, 15, 0.5), (4, 20, 1.0), (5, 25, 1.0)) v(i, ends, part) loop
    n := n + 1; en := t + r.ends; fr := en - greatest(pl.duration_days, 28);
    insert into members (gym_id, section, full_name, phone, join_date) values (g, sec, nm[r.i], '0300000000' || r.i, fr) returning id into mid;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, created_at)
      values (g, mid, pl.id, fr, en, fee, 0, null, now() - interval '20 days') returning id into sid;
    paid := round(fee * r.part);
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, paid_at, note)
      values (g, mid, sid, paid, 'cash', null, now() - interval '20 days', 'Sample payment');
  end loop;
  return g;
end $$;
revoke all on function public.practice_build(uuid) from public, anon, authenticated;

-- ---------- The switch (administrator; managers for their own staff) ----------
create or replace function public.practice_set(p_staff uuid, p_on boolean, p_restart boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s staff; a practice_accounts;
begin
  select * into s from staff where id = p_staff;
  if not found or not manages_staff(p_staff) then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  if s.role::text <> 'front_desk' or not s.active then raise exception 'Training accounts are for receptionists with a working login'; end if;
  select * into a from practice_accounts where staff_id = p_staff;
  if coalesce(p_restart, false) or (p_on and a.practice_gym is null) then perform practice_build(p_staff); end if;
  update practice_accounts set is_on = coalesce(p_on, false), switched_by = auth.uid() where staff_id = p_staff;
  return practice_progress(p_staff);
end $$;

-- ---------- Which tasks are done (read from what was really saved in the practice gym) ----------
create or replace function public.practice_tasks() returns text[] language sql immutable as $$
  select array['register', 'part', 'finger', 'login', 'renew', 'discount', 'balance', 'plus', 'shop', 'shopdisc', 'daypass', 'locker', 'checkin', 'expense', 'cancel', 'close']
$$;
create or replace function public.practice_progress(p_staff uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w uuid := coalesce(p_staff, auth.uid()); a practice_accounts; g uuid; now_done text[]; d jsonb; k text; s staff; todo int;
begin
  if w is distinct from auth.uid() and not manages_staff(w) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into a from practice_accounts where staff_id = w for update;
  if not found then return null; end if;
  g := a.practice_gym; d := a.done;
  with sub as (select x.*, m.registered_by, x.price + x.admission_fee as total, coalesce((select sum(amount) from payments p where p.subscription_id = x.id), 0) as paid
                 from subscriptions x join members m on m.id = x.member_id where x.gym_id = g and x.created_by = w and not x.cancelled)
  select array_remove(array[
    case when exists (select 1 from sub where registered_by = w and paid >= total) then 'register' end,
    case when exists (select 1 from sub where registered_by = w and paid > 0 and paid < total) then 'part' end,
    case when exists (select 1 from members where gym_id = g and registered_by = w and id = any (a.fingers)) then 'finger' end,
    case when exists (select 1 from members where gym_id = g and app_login) then 'login' end,
    case when exists (select 1 from sub where registered_by is distinct from w) then 'renew' end,
    case when exists (select 1 from sub where registered_by is distinct from w and discount > 0) then 'discount' end,
    case when exists (select 1 from payments p join subscriptions x on x.id = p.subscription_id where p.gym_id = g and p.received_by = w and x.created_by is distinct from w) then 'balance' end,
    case when exists (select 1 from member_plus where gym_id = g and created_by = w) then 'plus' end,
    case when exists (select 1 from sales where gym_id = g and received_by = w and kind = 'shop') then 'shop' end,
    case when exists (select 1 from sales where gym_id = g and received_by = w and kind = 'shop' and discount > 0) then 'shopdisc' end,
    case when exists (select 1 from sales where gym_id = g and received_by = w and kind = 'day_pass') then 'daypass' end,
    case when exists (select 1 from locker_uses where gym_id = g and assigned_by = w) then 'locker' end,
    case when exists (select 1 from attendance where gym_id = g and recorded_by = w) then 'checkin' end,
    case when exists (select 1 from expenses where gym_id = g and created_by = w) then 'expense' end,
    case when exists (select 1 from payment_cancels where gym_id = g and requested_by = w) then 'cancel' end,
    case when exists (select 1 from shift_closings where gym_id = g and staff_id = w) then 'close' end], null) into now_done;
  foreach k in array now_done loop if not d ? k then d := d || jsonb_build_object(k, now()); end if; end loop;
  select count(*) into todo from unnest(practice_tasks()) x where not d ? x;
  if d is distinct from a.done then update practice_accounts set done = d where staff_id = w; end if;
  if todo = 0 and a.finished_at is null then
    update practice_accounts set finished_at = now() where staff_id = w returning * into a;
    select * into s from staff where id = w;
    perform notify(s.gym_id, 'practice_done', s.full_name || ' finished the training tasks',
      'All ' || cardinality(practice_tasks()) || ' practice tasks are done. Check with them, then switch the training account off in Settings, Front desk.',
      'settings', 'practice:' || w || ':' || extract(epoch from a.started_at)::bigint, null, null, false);
  end if;
  return jsonb_build_object('staff', w, 'on', a.is_on, 'started', a.started_at, 'finished', a.finished_at, 'done', d,
    'fingers', to_jsonb(a.fingers), 'total', cardinality(practice_tasks()), 'left', todo);
end $$;
insert into public.notification_kinds (kind, default_roles, personal) values ('practice_done', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- For Settings: every receptionist and how far they are
create or replace function public.practice_list() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'section', s.section, 'p', practice_progress(s.id)) order by s.full_name)
                     from staff s where s.gym_id = my_gym_id() and s.active and s.has_login and s.role::text = 'front_desk'), '[]'::jsonb);
end $$;

-- ---------- Practice versions of two jobs that reach outside the database ----------
create or replace function public.practice_login(p_member uuid) returns void          -- no real login is made
language plpgsql security definer set search_path = public as $$
begin
  if my_practice_gym() is null then raise exception 'Only in a training account'; end if;
  update members set app_login = true where id = p_member and gym_id = my_practice_gym();
  if not found then raise exception 'Member not found'; end if;
end $$;
create or replace function public.practice_finger(p_member uuid) returns void         -- no real machine is touched
language plpgsql security definer set search_path = public as $$
begin
  if my_practice_gym() is null then raise exception 'Only in a training account'; end if;
  if not exists (select 1 from members where id = p_member and gym_id = my_practice_gym()) then raise exception 'Member not found'; end if;
  update practice_accounts set fingers = array_append(array_remove(fingers, p_member), p_member) where staff_id = auth.uid();
end $$;

revoke all on function public.practice_set(uuid, boolean, boolean), public.practice_progress(uuid), public.practice_list(), public.practice_login(uuid), public.practice_finger(uuid) from public, anon;
grant execute on function public.practice_set(uuid, boolean, boolean), public.practice_progress(uuid), public.practice_list(), public.practice_login(uuid), public.practice_finger(uuid) to authenticated;

notify pgrst, 'reload schema';


-- ===== 100_bio_alert.sql =====
-- =====================================================================
-- 100: Tell the administrator and the receptionist when the fingerprint machine stops sending.
--   • Laptop off, asleep, without internet, or its sync program stopped -> "Gym laptop is not sending attendance"
--   • Laptop fine but it can't reach the machine                       -> "Fingerprint machine is not connecting"
--   The server checks every 5 minutes, so it works even when nobody has the app open. The alert comes after about
--   15 minutes without a sync, only in the gym's timings (never at night or on a closed day), again every 3 hours
--   while it stays broken, and one message when it works again. Receptionists hear about their own section's hours.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (038, 044, 052, 059 and 080 first.) Safe to run again.
-- =====================================================================

alter table public.bio_devices add column if not exists fault       text;          -- 'laptop' | 'machine' while something is wrong
alter table public.bio_devices add column if not exists fault_since timestamptz;
alter table public.bio_devices add column if not exists fault_told  timestamptz;   -- when people were last told
alter table public.bio_devices add column if not exists fault_sec   text;          -- whose hours it was then

insert into public.notification_kinds (kind, default_roles, personal) values ('bio_down', '{owner,front_desk}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- Open for at least p_min minutes now, and not a holiday for this section
create or replace function public.section_open_since(p_gym uuid, p_sec public.gym_section, p_min integer) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare loc timestamp; t time; slots jsonb; h gym_holidays;
begin
  select now() at time zone coalesce(timezone, 'Asia/Karachi') into loc from gyms where id = p_gym;
  t := loc::time;
  for h in select * from gym_holidays where gym_id = p_gym and loc::date between from_date and to_date loop
    if h.closed in ('full', p_sec::text) then return false; end if;
    if h.closed = 'half' and h.part = (case when t < time '14:00' then 'morning' else 'evening' end) then return false; end if;
  end loop;
  if not section_open(p_gym, p_sec) then return false; end if;
  slots := coalesce(section_slots(p_gym, p_sec), '[]'::jsonb);
  if jsonb_array_length(slots) = 0 then return true; end if;
  return exists (
    select 1 from jsonb_array_elements(slots) e,
         lateral (select (e ->> 0)::time as o, (e ->> 1)::time as c) x
     where (case when x.o < x.c then t >= x.o and t < x.c else t >= x.o or t < x.c end)
       and mod((extract(epoch from (t - x.o)) / 60 + 1440)::numeric, 1440) >= p_min);
end $$;
revoke all on function public.section_open_since(uuid, public.gym_section, integer) from public, anon, authenticated;

create or replace function public.bio_watch(p_gym uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d bio_devices; gents boolean; ladies boolean; sec text; f text; since text; tz text; n int := 0;
begin
  for d in select * from bio_devices where (p_gym is null or gym_id = p_gym) and last_seen is not null order by created_at for update skip locked loop
    -- an old key nobody uses any more, while another laptop is working
    if d.last_seen < now() - interval '2 days'
       and exists (select 1 from bio_devices o where o.gym_id = d.gym_id and o.id <> d.id and o.last_seen > d.last_seen) then continue; end if;

    gents := section_open_since(d.gym_id, 'gents', 10); ladies := section_open_since(d.gym_id, 'ladies', 10);
    if not gents and not ladies then          -- closed: the laptop may be switched off; start fresh next time
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null where id = d.id;
      end if;
      continue;
    end if;
    sec := case when gents and ladies then null when gents then 'gents' else 'ladies' end;

    if d.last_seen > now() - interval '12 minutes' then
      if d.fault_told is not null then
        perform notify(d.gym_id, 'bio_down', 'Fingerprint machine is working again', 'Attendance is coming in. Punches made in between have been collected from the machine.',
          'biometric', 'bioup:' || d.id || ':' || extract(epoch from d.fault_told)::bigint, null, sec, true);
        n := n + 1;
      end if;
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null where id = d.id;
      end if;
      continue;
    end if;

    f := case when d.last_poll > now() - interval '5 minutes' then 'machine' else 'laptop' end;
    if d.fault is distinct from f then          -- just noticed, or the cause changed: wait for the next check
      update bio_devices set fault = f, fault_since = now() where id = d.id;
      continue;
    end if;
    if d.fault_since > now() - interval '4 minutes' then continue; end if;
    if d.fault_told > now() - interval '20 minutes' then continue; end if;          -- never more often than this
    -- same trouble, same section on duty: remind every 3 hours. When the other section starts, its receptionist is told too.
    if d.fault_told >= d.fault_since and d.fault_told > now() - interval '3 hours' and d.fault_sec is not distinct from coalesce(sec, 'both') then continue; end if;

    tz := coalesce((select timezone from gyms where id = d.gym_id), 'Asia/Karachi');
    since := case when (d.last_seen at time zone tz)::date = (now() at time zone tz)::date then to_char(d.last_seen at time zone tz, 'FMHH12:MI AM')
                  else to_char(d.last_seen at time zone tz, 'FMDD Mon, FMHH12:MI AM') end;
    if f = 'machine' then
      perform notify(d.gym_id, 'bio_down', 'Fingerprint machine is not connecting',
        format('The laptop is on but can’t reach the machine. Last sync: %s. Check the machine’s power and network. If it is off, check members in by hand.', since),
        'biometric', 'biodown:' || d.id || ':' || extract(epoch from now())::bigint, null, sec, true);
    else
      perform notify(d.gym_id, 'bio_down', 'Gym laptop is not sending attendance',
        format('Last sync: %s. Check that the laptop is on, awake and has internet. Punches stay on the machine and arrive when it is back.', since),
        'biometric', 'biodown:' || d.id || ':' || extract(epoch from now())::bigint, null, sec, true);
    end if;
    update bio_devices set fault_told = now(), fault_sec = coalesce(sec, 'both') where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_watch(uuid) from public, anon, authenticated;

-- The app asks too while it is open (in case the server's timer is not switched on)
create or replace function public.bio_watch_mine() returns void
language plpgsql security definer set search_path = public as $$
begin
  if is_staff() and my_gym_id() is not null then perform bio_watch(my_gym_id()); end if;
end $$;
revoke all on function public.bio_watch_mine() from public, anon;
grant execute on function public.bio_watch_mine() to authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-bio-watch';
  perform cron.schedule('gg-bio-watch', '*/5 * * * *', 'select public.bio_watch()');
  perform set_config('gg.bio_watch', 'on', false);
exception when others then
  perform set_config('gg.bio_watch', 'off', false);
  raise notice 'The 5-minute check could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';

select case current_setting('gg.bio_watch', true) when 'on' then 'Done. The machine is checked every 5 minutes.'
  else 'Almost done: turn on pg_cron in Database > Extensions, then run this file again. Until then it is checked only while someone has the app open.' end as result;


-- ===== 101_online_clients.sql =====
-- 101: Online clients (people who train with us from the members app, without a gym membership)
--   • Kept apart from gym members: own number (ONL-0001), no fingerprint ID, no admission fee, and left out of
--     the members list, fees due, check-in, WhatsApp reminders and member counts.
--   • Three packages: App only, Online coaching, Coaching + doctor. Prices start empty; set them in Online clients.
--   • Payments are "Other income" of type Online coaching, with their own receipts.
--   • The administrator chooses the trainer for each client (any trainer).
--   • "Move to gym membership" turns a client into a gym member in one step, keeping their plans, progress and login.
--     A past member can also be moved to online coaching.
-- Run after 098. Safe to run more than once.

-- ---------- Columns ----------
alter table public.members add column if not exists is_online boolean not null default false;
alter table public.members add column if not exists online_package text;          -- the package they asked for
create sequence if not exists public.online_no_seq;
revoke all on sequence public.online_no_seq from public, anon, authenticated;
create index if not exists members_online_idx on public.members (gym_id) where is_online;

-- ---------- Packages ----------
create table if not exists public.online_packages (
  id       uuid primary key default gen_random_uuid(),
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  key      text not null check (key in ('app', 'coach', 'doctor')),
  name     text not null check (length(name) between 2 and 40),
  about    text check (length(about) <= 200),
  price    numeric(10,2) check (price > 0),            -- a month; empty = not decided yet
  has      text[] not null,
  sort     integer not null default 1,
  active   boolean not null default true,
  unique (gym_id, key)
);
alter table public.online_packages enable row level security;
drop policy if exists online_packages_read on public.online_packages;
create policy online_packages_read on public.online_packages for select to authenticated using (gym_id = my_gym_id() and is_staff());
revoke all on public.online_packages from anon, authenticated;
grant select on public.online_packages to authenticated;
grant all on public.online_packages to service_role;
insert into public.online_packages (gym_id, key, name, about, has, sort)
select g.id, x.key, x.name, x.about, x.has, x.sort from public.gyms g cross join (values
  ('app',    'App only',            'A ready-made workout plan, exercise videos, workout log and food diary', array['workout','videos','lifts','nutrition','desk'], 1),
  ('coach',  'Online coaching',     'A workout and diet plan made for you, and messages with your trainer',   array['workout','videos','lifts','nutrition','desk','diet','coach'], 2),
  ('doctor', 'Coaching + doctor',   'Everything in Online coaching, and advice from the clinic''s doctor',    array['workout','videos','lifts','nutrition','desk','diet','coach','consult'], 3)
) x(key, name, about, has, sort) on conflict (gym_id, key) do nothing;

-- ---------- What each client has paid for ----------
create table if not exists public.online_subs (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  package     text not null check (package in ('app', 'coach', 'doctor')),
  start_date  date not null,
  end_date    date not null,
  months      integer not null check (months between 1 and 24),
  amount      numeric(10,2) not null default 0,
  sale_id     uuid references public.sales(id) on delete cascade,     -- payment deleted = package gone
  created_by  uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists online_subs_member_idx on public.online_subs (member_id, end_date desc);
alter table public.online_subs enable row level security;
drop policy if exists online_subs_read on public.online_subs;
create policy online_subs_read on public.online_subs for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or exists (select 1 from members m where m.id = member_id and desk_ok(m.section))));
revoke all on public.online_subs from anon, authenticated;
grant select on public.online_subs to authenticated;
grant all on public.online_subs to service_role;

-- income type and request type
do $$ declare c text; d text; begin
  select conname, pg_get_constraintdef(oid) into c, d from pg_constraint where conrelid = 'public.sales'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%personal_training%';
  if d is not null and d not like '%online_coaching%' then
    execute format('alter table public.sales drop constraint %I', c);
    execute format('alter table public.sales add constraint %I %s', c, replace(d, '''personal_training''::text', '''personal_training''::text, ''online_coaching''::text'));
  end if;
  c := null; d := null;
  select conname, pg_get_constraintdef(oid) into c, d from pg_constraint where conrelid = 'public.member_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%renewal%';
  if d is not null and d not like '%''online''%' then
    execute format('alter table public.member_requests drop constraint %I', c);
    execute format('alter table public.member_requests add constraint %I %s', c, replace(d, '''renewal''::text', '''renewal''::text, ''online''::text'));
  end if;
end $$;
alter table public.member_requests add column if not exists package text;

-- ---------- Small changes inside functions that are already there ----------
-- Each one is read as it is now, changed in one place, and saved. Already changed = left alone.
do $$
declare x record; def text; n int;
begin
  for x in select * from (values
    -- no gym number, no "awaiting approval" and no locked details while a client moves in or out
    ('guard_member', 'if new.member_code is null then', 'if new.member_code is null and new.is_online then
      new.member_code := ''ONL-'' || lpad(nextval(''online_no_seq'')::text, 4, ''0'');
    elsif new.member_code is null then'),
    ('guard_member', 'if new.member_code is distinct from old.member_code then raise', 'if new.member_code is distinct from old.member_code and coalesce(current_setting(''gg.online_move'', true), '''') <> ''1'' then raise'),
    ('lock_member_edits', 'if auth.uid() is null or is_owner()', 'if coalesce(current_setting(''gg.online_move'', true), '''') = ''1'' or auth.uid() is null or is_owner()'),
    ('notify_member', '''New member registered'',', 'case when new.is_online then ''New online client'' else ''New member registered'' end,'),
    -- no fingerprint number
    ('bio_id_guard', 'if not is_staff_row and tg_op = ''INSERT'' and new.bio_id is null and', 'if not is_staff_row and tg_op = ''INSERT'' and new.bio_id is null and not coalesce((to_jsonb(new)->>''is_online'')::boolean, false) and'),
    ('bio_member_autonumber', 'and active and bio_id is null', 'and active and not is_online and bio_id is null'),
    -- their plans are part of the package, so they lock when it ends
    ('member_diet', 'if not plus and not m.pt_active then', 'if not plus and (m.is_online or not m.pt_active) then'),
    -- trainers can't ask for them as gym PT members; the administrator gives the client
    ('pt_search', 'm.registration_status = ''approved'' and has_role', 'm.registration_status = ''approved'' and not m.is_online and has_role'),
    ('pt_requestable', 'x.active', 'x.active and not x.is_online'),
    ('clinic_consults', '''plan'', st.plan_name', '''plan'', coalesce(st.plan_name, online_words(m.id))'),
    ('renew_member', 'select * into pl from plans', 'if m.is_online then raise exception ''This is an online client. Use Move to gym membership on their card.''; end if;
  select * into pl from plans'),
    ('plus_sell', 'if p_months is null or', 'if m.is_online then raise exception ''This is an online client. Add a package on their card instead.''; end if;
  if p_months is null or'),
    ('member_notify_due', 'return n;', 'return n + online_notify_due();')
  ) v(fn, old, new) loop
    for def in select pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.fn loop
      if position(x.new in def) > 0 then continue; end if;
      n := (length(def) - length(replace(def, x.old, ''))) / length(x.old);
      if n <> 1 then raise exception 'Could not update % (found % times). Please send this message to Claude.', x.fn, n; end if;
      execute replace(def, x.old, x.new);
    end loop;
  end loop;
end $$;

-- the gym's own lists read member_status: online clients are not in it
do $$ declare d text; o text; begin
  d := pg_get_viewdef('public.member_status'::regclass);
  if d like '%is_online%' then return; end if;
  select array_to_string(reloptions, ', ') into o from pg_class where oid = 'public.member_status'::regclass;
  if d !~ 'WHERE m\.active;\s*$' then raise exception 'Could not update member_status. Please send this message to Claude.'; end if;
  execute 'create or replace view public.member_status ' || case when o <> '' then 'with (' || o || ') ' else '' end || 'as '
    || regexp_replace(d, 'WHERE m\.active;\s*$', 'WHERE m.active AND NOT m.is_online;');
end $$;

-- only the functions below may turn a member into an online client or back
create or replace function public.guard_member_online() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('gg.online_move', true), '') <> '1'
     and new.is_online is distinct from (case when tg_op = 'UPDATE' then old.is_online else false end) then
    raise exception 'Use Online clients to add or move an online client' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_online on public.members;
create trigger members_guard_online before insert or update of is_online on public.members for each row execute function public.guard_member_online();

-- ---------- What a client has now ----------
create or replace function public.online_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select x.*, (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date as today from members x join gyms g on g.id = x.gym_id
              where x.id = p_member and x.is_online and (x.gym_id = my_gym_id() or x.user_id = auth.uid() or auth.uid() is null)),
       cur as (select s.* from online_subs s, m where s.member_id = m.id and m.today between s.start_date and s.end_date order by s.created_at desc limit 1),
       lst as (select s.* from online_subs s, m where s.member_id = m.id order by s.end_date desc, s.created_at desc limit 1),
       k as (select coalesce((select package from cur), m.online_package, (select package from lst), 'coach') as key from m),
       p as (select o.* from online_packages o, m, k where o.gym_id = m.gym_id and o.key = k.key)
  select jsonb_build_object(
    'online', true, 'package', p.key, 'name', p.name, 'price', coalesce(p.price, 0), 'free', false, 'free_until', null, 'blocked', null, 'off', false,
    'videos', true, 'workout', true, 'consult', true, 'nutrition', true, 'lifts', true, 'diet', true, 'coach', true, 'desk', true,
    'no', (select coalesce(jsonb_agg(b), '[]'::jsonb) from unnest(array['videos','workout','consult','nutrition','lifts','diet','coach','desk']) b where not b = any(p.has)),
    'on', exists (select 1 from cur),
    'start', (select start_date from cur), 'paid_until', (select end_date from cur), 'last_until', (select end_date from lst),
    'packages', (select jsonb_agg(jsonb_build_object('key', o.key, 'name', o.name, 'about', o.about, 'price', coalesce(o.price, 0), 'has', to_jsonb(o.has)) order by o.sort)
                   from online_packages o where o.gym_id = m.gym_id and (o.active or o.key = p.key)))
  from m, p
$$;
revoke all on function public.online_state(uuid) from public, anon;
grant execute on function public.online_state(uuid) to authenticated;

-- "Online coaching, until 5 Feb" for the clinic
create or replace function public.online_words(p_member uuid) returns text
language sql stable security definer set search_path = public as $$
  select 'Online client: ' || o.name || case when max(s.end_date) is not null then ' (until ' || to_char(max(s.end_date), 'DD Mon') || ')' else '' end
    from members m join online_packages o on o.gym_id = m.gym_id and o.key = coalesce(m.online_package, 'coach') left join online_subs s on s.member_id = m.id
   where m.id = p_member and m.is_online group by o.name
$$;
revoke all on function public.online_words(uuid) from public, anon, authenticated;

-- Giants Plus answers for gym members; the package answers for online clients
do $$ declare d text := pg_get_functiondef('public.plus_state(uuid)'::regprocedure); begin
  if d not like '%online_state(%' then
    execute replace(d, 'FUNCTION public.plus_state(', 'FUNCTION public.plus_state_gym(');
    revoke all on function public.plus_state_gym(uuid) from public, anon, authenticated;
  end if;
end $$;
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(online_state(p_member), plus_state_gym(p_member))
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_allows(p_member uuid, p_benefit text) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce(s->'no' ? p_benefit, false) and (not coalesce((s->>p_benefit)::boolean, false) or (s->>'on')::boolean)
  from (select plus_state(p_member) s) x
$$;
revoke all on function public.plus_allows(uuid, text) from public, anon, authenticated;

-- ---------- Member app home ----------
create or replace function public.member_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare h jsonb; m members; s jsonb; d date; dl int;
begin
  h := member_home_base();
  select * into m from members where user_id = auth.uid() and active and app_login;
  s := plus_state(m.id);
  if (s->>'workout')::boolean and not (s->>'on')::boolean and (m.is_online or not coalesce(m.pt_active, false)) then
    h := h - 'workout' || jsonb_build_object('workout_locked', true);
  end if;
  if m.is_online and (not (s->>'on')::boolean or s->'no' ? 'diet') then h := h - 'diet'; end if;
  if m.is_online then
    d := (h->'member'->>'today')::date;
    dl := (s->>'last_until')::date - d;
    h := h || jsonb_build_object('online', true, 'plans', '[]'::jsonb,
      'membership', jsonb_build_object('status', case when dl is null then 'no_plan' when not (s->>'on')::boolean and dl < 0 then 'expired' when dl <= 7 then 'expiring_soon' else 'active' end,
        'plan', case when dl is not null then s->>'name' end, 'start', s->>'start', 'end', s->>'last_until', 'days_left', dl,
        'total_days', (select max(end_date) - min(start_date) + 1 from online_subs where member_id = m.id and end_date >= coalesce((s->>'start')::date, (s->>'last_until')::date)),
        'balance', 0, 'owed', 0),
      'payments', (h->'payments') || (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'receipt_no', 'S' || x.receipt_no, 'amount', x.amount, 'method', x.method, 'paid_at', x.sold_at,
                        'txn_ref', x.txn_ref, 'verified', x.verified_at is not null, 'plan', split_part(x.description, ' · ', 1), 'start_date', o.start_date, 'end_date', o.end_date) order by x.sold_at desc), '[]'::jsonb)
                      from sales x left join online_subs o on o.sale_id = x.id where x.member_id = m.id and x.kind = 'online_coaching'));
  end if;
  return h || jsonb_build_object('plus', s);
end $$;
revoke all on function public.member_home() from public, anon;
grant execute on function public.member_home() to authenticated;

-- the client asks for a package (or more months) from the app
create or replace function public.online_request(p_package text, p_months integer, p_method text default 'jazzcash', p_txn text default null, p_proof text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare m members; o online_packages; v_id uuid;
begin
  select * into m from members where user_id = auth.uid() and active and app_login and is_online;
  if not found then raise exception 'Your login is switched off. Please contact the gym.'; end if;
  select * into o from online_packages where gym_id = m.gym_id and key = p_package and active;
  if not found then raise exception 'Choose a package'; end if;
  if p_months is null or p_months not in (1, 3, 6, 12) then raise exception 'Choose how many months'; end if;
  if p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer') then raise exception 'Choose how you are paying'; end if;
  if p_proof is not null and p_proof not like m.gym_id::text || '/' || m.id::text || '/%' then raise exception 'Upload the screenshot again'; end if;
  if exists (select 1 from member_requests where member_id = m.id and kind = 'online' and status = 'new') then raise exception 'You already have a request waiting. We will get back to you soon.'; end if;
  insert into member_requests (gym_id, member_id, section, kind, package, months, amount, method, txn_ref, proof_path, note)
  values (m.gym_id, m.id, m.section, 'online', o.key, p_months, o.price * p_months, p_method, left(nullif(trim(coalesce(p_txn, '')), ''), 60), p_proof, left(nullif(trim(coalesce(p_note, '')), ''), 500))
  returning id into v_id;
  perform notify(m.gym_id, 'member_request', 'Online package request', format('%s · %s · %s month%s%s', m.full_name, o.name, p_months, case when p_months = 1 then '' else 's' end,
    case when p_proof is not null then ' · screenshot attached' else '' end), 'requests', 'mreq:' || v_id, null, m.section::text);
  return v_id;
end $$;
revoke all on function public.online_request(text, integer, text, text, text, text) from public, anon;
grant execute on function public.online_request(text, integer, text, text, text, text) to authenticated;

-- package ending: tell the client, once each time
create or replace function public.online_notify_due() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select x.*, x.until - x.today as left_days from (
      select m.id, (select max(end_date) from online_subs s where s.member_id = m.id) as until, (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date as today, o.name
        from members m join gyms g on g.id = m.gym_id left join online_packages o on o.gym_id = m.gym_id and o.key = m.online_package
       where m.is_online and m.active and m.app_login and m.user_id is not null
         and extract(hour from now() at time zone coalesce(g.timezone, 'Asia/Karachi')) between 10 and 19) x
     where x.until - x.today in (3, 0, -1)
  loop
    perform member_notify(r.id, 'plan_end', case r.left_days when 3 then 'Your package ends in 3 days' when 0 then 'Your package ends today' else 'Your package has ended' end,
      format('%s. Renew in the app to keep your plan%s.', coalesce(r.name, 'Online coaching'), case when r.left_days < 0 then ' and open it again' else ' without a break' end),
      'home', 'onl' || r.left_days || ':' || r.id || ':' || r.until);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.online_notify_due() from public, anon, authenticated;

-- ---------- Staff: the list ----------
create or replace function public.online_list(p_member uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id();
begin
  if g is null or not (is_boss() or has_role('{front_desk}')) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'name', m.full_name, 'code', m.member_code, 'phone', m.phone, 'section', m.section, 'active', m.active, 'joined', m.join_date,
      'test', m.is_test, 'login', coalesce(m.app_login, false), 'seen', m.app_last_seen, 'trainer_id', m.pt_trainer, 'trainer', t.full_name,
      'state', online_state(m.id) - 'packages',
      'health', exists (select 1 from health_screening h where h.member_id = m.id and coalesce(h.conditions, h.injuries, h.medications, h.blood_pressure) is not null),
      'plan', (select w.status from workout_plans w where w.member_id = m.id and w.status <> 'archived' order by (w.status = 'approved' and w.active) desc, w.updated_at desc limit 1),
      'request', exists (select 1 from member_requests r where r.member_id = m.id and r.kind = 'online' and r.status = 'new')) order by m.full_name), '[]'::jsonb)
    from members m left join staff t on t.id = m.pt_trainer
   where m.gym_id = g and m.is_online and (p_member is null or m.id = p_member) and (is_boss() or desk_ok(m.section)));
end $$;
revoke all on function public.online_list(uuid) from public, anon;
grant execute on function public.online_list(uuid) to authenticated;

-- trainers see their clients in My members, with the package in place of a gym plan
create or replace function public.my_trainees() returns table (
  member_id uuid, full_name text, member_code text, phone text, section text, gender text, date_of_birth date,
  join_date date, plan_name text, start_date date, end_date date, status text, days_left int, pt_active boolean, requested boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.full_name, m.member_code, case when m.pt_trainer = auth.uid() then m.phone end, m.section::text, m.gender, m.date_of_birth, m.join_date,
         s.name, s.start_date, s.end_date,
         case when s.end_date is null then 'no_plan' when s.end_date < current_date then 'expired'
              when s.end_date <= current_date + 7 then 'expiring_soon' else 'active' end,
         (s.end_date - current_date)::int, m.pt_active and m.pt_trainer = auth.uid(),
         m.pt_trainer is distinct from auth.uid()
    from members m
    left join lateral (
      (select p.name, x.start_date, x.end_date from subscriptions x left join plans p on p.id = x.plan_id where not m.is_online and x.member_id = m.id and not x.cancelled order by x.end_date desc limit 1)
      union all
      (select 'Online: ' || o.name, x.start_date, x.end_date from online_packages o left join online_subs x on x.member_id = m.id and x.package = o.key
        where m.is_online and o.gym_id = m.gym_id and o.key = coalesce((select package from online_subs where member_id = m.id order by end_date desc limit 1), m.online_package, 'coach') order by x.end_date desc nulls last limit 1)
    ) s on true
   where m.gym_id = my_gym_id() and m.active and has_role('{trainer}')
     and (m.pt_trainer = auth.uid() or exists (select 1 from pt_requests r where r.member_id = m.id and r.trainer_id = auth.uid() and r.status = 'requested'))
   order by m.full_name
$$;
revoke all on function public.my_trainees() from public, anon;
grant execute on function public.my_trainees() to authenticated;

-- ---------- Staff: add, sell, trainer, move ----------
create or replace function public.online_register(
  p_name text, p_phone text, p_section gym_section, p_package text, p_dob date default null, p_goal text default null,
  p_bp text default null, p_conditions text default null, p_injuries text default null, p_medications text default null, p_trainer uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); m members; d text := gg_phone_digits(p_phone); x members;
begin
  if g is null or not (is_boss() or desk_ok(p_section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the client''s name'; end if;
  if length(coalesce(d, '')) < 10 then raise exception 'Enter their mobile number: they sign in to the app with it'; end if;
  if not exists (select 1 from online_packages where gym_id = g and key = p_package) then raise exception 'Choose a package'; end if;
  if coalesce(trim(p_conditions), '') = '' then raise exception 'Fill in the health question, or tick No health problems'; end if;
  if p_dob is not null and p_dob > current_date - 365 * 16 then raise exception 'Online clients must be 16 or older'; end if;
  select * into x from members where gym_id = g and gg_phone_digits(phone) = d and (active or user_id is not null) order by active desc limit 1;
  if found then
    raise exception '%', case when x.is_online then format('%s (%s) is already an online client with this number', x.full_name, x.member_code)
      else format('This number belongs to %s (%s), a gym member. Each app login needs its own number. If it is the same person, open their card in Members and tap Move to online coaching.', x.full_name, x.member_code) end;
  end if;
  if p_trainer is not null and (not is_owner() or not exists (select 1 from staff where id = p_trainer and gym_id = g and active)) then raise exception 'Only the administrator chooses the trainer'; end if;
  perform set_config('gg.online_move', '1', true);
  insert into members (gym_id, full_name, phone, section, date_of_birth, notes, is_online, online_package, pt_active, pt_trainer, app_access)
  values (g, p_name, trim(p_phone), p_section, p_dob, left(nullif(trim(coalesce(p_goal, '')), ''), 500), true, p_package, true, p_trainer, '{"workout": true, "diet": true, "progress": true}')
  returning * into m;
  if m.registration_status = 'pending' then update members set registration_status = 'approved' where id = m.id and is_boss(); end if;
  perform set_config('gg.online_move', '', true);
  insert into health_screening (member_id, gym_id, blood_pressure, conditions, injuries, medications, updated_by)
  values (m.id, g, nullif(trim(p_bp), ''), trim(p_conditions), nullif(trim(p_injuries), ''), nullif(trim(p_medications), ''), auth.uid());
  if p_trainer is not null then perform online_tell_trainer(m, p_trainer); end if;
  return jsonb_build_object('id', m.id, 'code', m.member_code, 'name', m.full_name);
end $$;

create or replace function public.online_tell_trainer(m members, p_trainer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_trainer = auth.uid() then return; end if;
  perform notify(m.gym_id, 'pt_decided', 'New online client for you', format('%s · %s. Make their plan and send it for approval.', m.full_name, m.member_code), 'members', 'onl_tr:' || m.id || ':' || p_trainer, p_trainer);
end $$;
revoke all on function public.online_tell_trainer(members, uuid) from public, anon, authenticated;

create or replace function public.online_sell(p_member uuid, p_package text, p_months integer, p_amount numeric, p_method text default 'cash', p_txn text default null, p_now boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; o online_packages; d date; lst date; st date; en date; sid uuid; rno bigint;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and is_online and active;
  if not found then raise exception 'Online client not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into o from online_packages where gym_id = m.gym_id and key = p_package and active;
  if not found then raise exception 'Choose a package'; end if;
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'Choose 1 to 24 months'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Enter the amount'; end if;
  if p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how they paid'; end if;
  if not is_boss() then
    if o.price is null then raise exception 'The price of % isn''t set yet. Ask the administrator.', o.name; end if;
    if p_amount <> o.price * p_months then raise exception 'The amount for % month% is Rs %. Only the administrator or a manager can change it.', p_months, case when p_months = 1 then '' else 's' end, to_char(o.price * p_months, 'FM999,999,990'); end if;
  end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  if p_now then     -- a different package from today: the running one stops, one waiting to start is dropped only if it was free
    if exists (select 1 from online_subs where member_id = m.id and start_date >= d and amount > 0) then raise exception 'A paid package that starts today or later is already there. Remove it first, or let this one follow it.'; end if;
    delete from online_subs where member_id = m.id and start_date >= d;
    update online_subs set end_date = d - 1 where member_id = m.id and end_date >= d;
  end if;
  select max(end_date) into lst from online_subs where member_id = m.id;
  st := greatest(d, coalesce(lst + 1, d)); en := (st + make_interval(months => p_months))::date - 1;
  if p_amount > 0 then
    insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by)
    values (m.gym_id, 'online_coaching', format('%s · %s month%s · %s', o.name, p_months, case when p_months = 1 then '' else 's' end, m.full_name),
            p_amount, p_method::payment_method, m.id, m.section, nullif(trim(coalesce(p_txn, '')), ''), auth.uid())
    returning id, receipt_no into sid, rno;
  end if;
  insert into online_subs (gym_id, member_id, package, start_date, end_date, months, amount, sale_id) values (m.gym_id, m.id, o.key, st, en, p_months, p_amount, sid);
  update members set online_package = o.key where id = m.id;
  return jsonb_build_object('name', o.name, 'start', st, 'end', en, 'receipt_no', rno, 'amount', p_amount);
end $$;

create or replace function public.online_set_trainer(p_member uuid, p_trainer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  if not is_owner() then raise exception 'Only the administrator chooses the trainer' using errcode = '42501'; end if;
  select * into m from members where id = p_member and gym_id = my_gym_id() and is_online;
  if not found then raise exception 'Online client not found'; end if;
  if p_trainer is not null and not exists (select 1 from staff where id = p_trainer and gym_id = m.gym_id and active) then raise exception 'Choose a trainer'; end if;
  if p_trainer is not distinct from m.pt_trainer then return; end if;
  update members set pt_trainer = p_trainer, pt_active = true where id = m.id;
  if p_trainer is not null then perform online_tell_trainer(m, p_trainer); end if;
end $$;

create or replace function public.online_package_save(p_key text, p_name text, p_about text, p_price numeric, p_active boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change the packages' using errcode = '42501'; end if;
  if coalesce(p_price, 1) <= 0 then raise exception 'Enter a price above zero, or leave it empty'; end if;
  update online_packages set name = trim(p_name), about = nullif(trim(coalesce(p_about, '')), ''), price = p_price, active = coalesce(p_active, true) where gym_id = my_gym_id() and key = p_key;
  if not found then raise exception 'Package not found'; end if;
end $$;

-- a package entered by mistake: takes out the package and its receipt
create or replace function public.online_remove(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s online_subs;
begin
  if not is_owner() then raise exception 'Only the administrator can remove a package' using errcode = '42501'; end if;
  select * into s from online_subs where id = p_id and gym_id = my_gym_id();
  if not found then raise exception 'Package not found'; end if;
  delete from online_subs where id = s.id;
  if s.sale_id is not null then delete from sales where id = s.sale_id; end if;
end $$;

-- the client joins the gym: gym number, fingerprint ID, plan and admission fee in one step.
-- Days left on the online package carry on as Giants Plus, so nothing they paid for is lost.
create or replace function public.online_join_gym(p_member uuid, p_plan uuid, p_start date default null, p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method payment_method default 'cash', p_discount numeric default 0, p_due_by date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g gyms; m members; pl plans; sub subscriptions; pay payments; v_price numeric; v_adm numeric; v_disc numeric; v_start date := coalesce(p_start, current_date); en date; code text;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and is_online for update;
  if not found then raise exception 'Online client not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into g from gyms where id = m.gym_id;
  select * into pl from plans where id = p_plan and gym_id = g.id and active and (section is null or section = m.section);
  if not found then raise exception 'Choose a membership plan'; end if;
  v_adm   := case when m.section = 'ladies' then coalesce(g.admission_fee_ladies, g.admission_fee) else g.admission_fee end;
  v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
  v_adm   := coalesce(case when is_boss() then coalesce(p_admission, v_adm) else v_adm end, 0);
  v_disc  := check_discount(p_discount, v_price);
  if coalesce(p_amount, 0) > v_price - v_disc + v_adm then raise exception 'The amount received is more than the total'; end if;
  code := m.member_code;
  if code is null or code like 'ONL-%' then
    update gyms set next_member_no = next_member_no + 1 where id = g.id returning next_member_no - 1 into g.next_member_no;
    code := g.member_prefix || '-' || lpad(g.next_member_no::text, 4, '0');
  end if;
  select max(end_date) into en from online_subs where member_id = m.id and end_date >= current_date;
  perform set_config('gg.online_move', '1', true);
  update members set is_online = false, active = true, member_code = code, join_date = case when m.member_code like 'ONL-%' then current_date else m.join_date end,
         bio_id = coalesce(bio_id, bio_next_member_id(g.id)) where id = m.id returning * into m;
  perform set_config('gg.online_move', '', true);
  if en is not null then
    insert into member_plus (gym_id, member_id, start_date, end_date, months, amount) values (g.id, m.id, current_date, en, greatest(1, least(24, ceil((en - current_date + 1) / 31.0)::int)), 0);
  end if;
  insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
  values (g.id, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, v_adm, auth.uid(), v_disc, case when coalesce(p_amount, 0) < v_price - v_disc + v_adm then p_due_by end)
  returning * into sub;
  if coalesce(p_amount, 0) > 0 then
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
    values (g.id, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Registration') returning * into pay;
  end if;
  return jsonb_build_object('member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section, 'registration_status', m.registration_status, 'bio_id', m.bio_id,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date, 'price', sub.price, 'admission_fee', sub.admission_fee, 'discount', sub.discount, 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no, 'balance', sub.price + sub.admission_fee - coalesce(pay.amount, 0));
end $$;

-- a past member trains online from now on (keeps their member number, history and login)
create or replace function public.online_from_member(p_member uuid, p_package text) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and not is_online for update;
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if m.is_self or m.is_test or m.registration_status <> 'approved' then raise exception 'This member can''t be moved'; end if;
  if m.phone is null then raise exception 'Add their mobile number first: they sign in to the app with it'; end if;
  if not exists (select 1 from online_packages where gym_id = m.gym_id and key = p_package) then raise exception 'Choose a package'; end if;
  if exists (select 1 from subscriptions where member_id = m.id and not cancelled and end_date >= current_date) then raise exception 'Their gym membership is still running. They already have the app; move them after it ends.'; end if;
  if exists (select 1 from subscriptions a where a.member_id = m.id and not a.cancelled and a.price + a.admission_fee > (select coalesce(sum(amount), 0) from payments x where x.subscription_id = a.id)) then
    raise exception 'They still owe a gym fee. Collect it first.'; end if;
  if exists (select 1 from locker_uses where member_id = m.id and ended_at is null) then raise exception 'They still have a locker. Give it back first.'; end if;
  perform set_config('gg.online_move', '1', true);
  update members set is_online = true, active = true, bio_id = null, online_package = p_package where id = m.id;
  perform set_config('gg.online_move', '', true);
  perform notify(m.gym_id, 'new_member', 'New online client', format('%s · %s · was a gym member', m.full_name, m.member_code), 'member:' || m.id, 'onl:' || m.id || ':' || current_date, null, m.section::text);
end $$;

do $$ declare f text; begin
  foreach f in array array['online_register(text,text,gym_section,text,date,text,text,text,text,text,uuid)', 'online_sell(uuid,text,integer,numeric,text,text,boolean)', 'online_set_trainer(uuid,uuid)',
    'online_package_save(text,text,text,numeric,boolean)', 'online_remove(uuid)', 'online_join_gym(uuid,uuid,date,numeric,numeric,numeric,payment_method,numeric,date)', 'online_from_member(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
notify pgrst, 'reload schema';


-- ===== 102_home_workouts.sql =====
-- 102: Home workouts (part of Giants Plus and of every online package)
--   • New home exercises with key points, an easier and a harder version; and the same added to the ones we already had.
--   • Ready-made home programs, with a section of their own for ladies. The two 15-minute ones are free to try.
--   • Nobody sees a program until the administrator (medical supervisor) approves it in Workout Plans → Home programs.
--   • Finished home workouts are saved; the trainer and the medical supervisor can see them.
--   • The public website can show the approved ladies programs (names and descriptions only).
-- Run after 101. Safe to run more than once: programs you changed or approved are left as they are.
do $$ begin if to_regprocedure('public.online_state(uuid)') is null then raise exception 'Run 101_online_clients.sql first, then this file.'; end if; end $$;

-- ---------- Exercises ----------
alter table public.exercises add column if not exists easier text;
alter table public.exercises add column if not exists harder text;
insert into public.exercises as e (gym_id, name, muscle_group, equipment, category, level, tags, cues, easier, harder, load_type)
select null, v.n, v.m, v.e, v.c, 'beginner', v.t, v.k, v.ea, v.ha, case when v.c = 'cardio' or v.e = 'Dumbbells' then null else 'body' end from (values
  ('Bodyweight squat', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['Feet shoulder width, toes slightly out','Sit back and down, chest up','Push the floor away through your whole foot']::text[], 'Hold a door frame or table and go halfway down', 'Pause for 3 seconds at the bottom'),
  ('Chair squat', 'Quads', 'Chair', 'strength', array['home']::text[], array['Chair against a wall','Lower slowly until you touch the seat','Lean forward a little and stand up without using your hands']::text[], 'Use your hands on your thighs, or a higher seat', 'Take 4 seconds to sit down'),
  ('Reverse lunge', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['Step one foot back and lower gently','Front heel stays down','Push through the front foot to stand']::text[], 'Hold a wall and make a smaller step', 'Hold water bottles or a backpack'),
  ('Split squat', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['One foot in front, one behind, stay in that position','Lower straight down','Keep your body tall']::text[], 'Hold a wall and go halfway down', 'Lower for 4 seconds each time'),
  ('Wall sit', 'Quads', 'Bodyweight', 'strength', array['home']::text[], array['Back flat on the wall','Slide down as far as is comfortable','Keep breathing, never hold your breath']::text[], 'Stay higher on the wall', 'Slide lower, thighs level with the floor'),
  ('Single-leg glute bridge', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['Lie on your back, one foot down, other leg lifted','Push through the heel and lift your hips','Keep both hips level']::text[], 'Do it with both feet on the floor', 'Hold the top for 3 seconds'),
  ('Bodyweight calf raise', 'Calves', 'Bodyweight', 'strength', array['home']::text[], array['Hold a wall for balance','Rise as high as you can','Lower slowly']::text[], 'Use both hands on the wall', 'One leg at a time'),
  ('Side-lying leg raise', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['Lie on your side in a straight line','Lift the top leg with the toes facing forward','Lower slowly, do not swing']::text[], 'Bend the bottom knee and lift less', 'Hold the top for 3 seconds'),
  ('Donkey kick', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['On hands and knees, back flat','Push one heel up to the ceiling, knee bent','Do not let your lower back sag']::text[], 'Lift less, and rest on your forearms', 'Hold the top for 3 seconds'),
  ('Fire hydrant', 'Glutes', 'Bodyweight', 'strength', array['home']::text[], array['On hands and knees, back flat','Lift one bent knee out to the side','Keep your weight even on both hands']::text[], 'Lift only as far as you can without leaning', 'Hold the top for 3 seconds'),
  ('Hip hinge', 'Hamstrings', 'Bodyweight', 'strength', array['home']::text[], array['Soft knees, hands on hips','Push your hips back with a flat back','Squeeze your glutes to stand tall']::text[], 'Stand a foot from a wall and touch it with your hips', 'Hold a backpack close to your body'),
  ('Wall push-up', 'Chest', 'Bodyweight', 'strength', array['home']::text[], array['Hands on the wall at chest height','Body in one straight line','Bring your chest to the wall, then push away']::text[], 'Stand closer to the wall', 'Step further back'),
  ('Table push-up', 'Chest', 'Table', 'strength', array['home']::text[], array['Use a heavy table or counter that cannot slide','Body straight from head to heels','Lower your chest to the edge, elbows not flared']::text[], 'Do it on a wall', 'Use a lower, solid surface'),
  ('Knee push-up', 'Chest', 'Bodyweight', 'strength', array['home']::text[], array['Knees down, body straight from head to knees','Hands slightly wider than shoulders','Lower with control, then push up']::text[], 'Do it on a table or wall', 'Lower for 4 seconds, or do full push-ups'),
  ('Pike push-up', 'Shoulders', 'Bodyweight', 'strength', array['home']::text[], array['Hips high, like an upside-down V','Bend your elbows and lower the top of your head towards the floor','Push back up']::text[], 'Do a table push-up instead', 'Put your feet on a low step'),
  ('Backpack row', 'Back', 'Backpack', 'strength', array['home']::text[], array['Fill a backpack with books or water bottles','Hinge at the hips with a flat back','Pull your elbows back to your pockets']::text[], 'Use a lighter bag and rest one hand on a chair', 'Hold the top for 2 seconds, or add weight'),
  ('Face-down Y raise', 'Back', 'Bodyweight', 'strength', array['home']::text[], array['Lie on your front, arms up in a Y','Lift your arms, thumbs up','Keep your neck long, eyes on the floor']::text[], 'Do one arm at a time', 'Hold the top for 3 seconds'),
  ('Superman hold', 'Lower back', 'Bodyweight', 'core', array['home']::text[], array['Lie on your front, arms forward','Lift arms and legs a little','Breathe, do not throw your head back']::text[], 'Lift one arm and the opposite leg', 'Hold for longer each time'),
  ('Heel taps', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Lie on your back, knees bent','Lower back stays gently on the floor','Reach side to side to touch your heels']::text[], 'Keep your head on the floor', 'Slow down and hold each side'),
  ('Lying toe tap', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Lie on your back, knees above your hips','Lower one foot to tap the floor','Lower back stays still']::text[], 'Keep one foot on the floor', 'Straighten the leg a little more'),
  ('Standing cross crunch', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Stand tall, hands by your head','Bring one knee up towards the opposite elbow','Stand tall again before you change sides']::text[], 'Hold a wall and lift the knee lower', 'Slow it down and hold each side'),
  ('Slow mountain climber', 'Core', 'Bodyweight', 'core', array['home']::text[], array['Strong plank on your hands','Step one knee in, then change','Hips stay low and still']::text[], 'Put your hands on a table', 'Go faster, but keep your hips still'),
  ('Standing knee drive', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Lean slightly forward, arms up','Pull your arms down as one knee comes up','Same side first, then change']::text[], 'Slower, and lift the knee lower', 'Go faster'),
  ('March in place', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Stand tall','Lift your knees and swing your arms','Land softly']::text[], 'Small steps', 'Knees to hip height'),
  ('High knees', 'Full body', 'Bodyweight', 'cardio', array['home','impact']::text[], array['Run on the spot, knees up','Land softly on the front of your feet','Stand tall']::text[], 'March in place', 'Go faster'),
  ('Step jack', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Step one foot out as your arms go up','Step back in, change sides','No jumping']::text[], 'Arms only to shoulder height', 'Add a small squat with each step'),
  ('Squat jump', 'Quads', 'Bodyweight', 'cardio', array['home','impact']::text[], array['Squat halfway down','Jump up, land softly','Settle before the next one']::text[], 'Bodyweight squat without the jump', 'Jump higher'),
  ('Skater step', 'Glutes', 'Bodyweight', 'cardio', array['home']::text[], array['Take a wide step to the side','Other foot crosses behind','Stay low and change sides']::text[], 'Smaller steps', 'Go lower and faster'),
  ('Shadow boxing', 'Full body', 'Bodyweight', 'cardio', array['home']::text[], array['Soft knees, hands up by your face','Punch and turn your hips','Bring the hand straight back']::text[], 'Slower punches', 'Add a small squat after every 4 punches'),
  ('Band row', 'Back', 'Band', 'strength', array['home']::text[], array['Sit with legs forward, band round your feet','Sit tall and pull your elbows back','Let it go back slowly']::text[], 'Use a lighter band', 'Hold the end for 2 seconds'),
  ('Band squat', 'Quads', 'Band', 'strength', array['home']::text[], array['Stand on the band, hold it at your shoulders','Sit back and down','Push up against the band']::text[], 'Use a lighter band', 'Pause for 2 seconds at the bottom'),
  ('Band chest press', 'Chest', 'Band', 'strength', array['home']::text[], array['Band across your upper back, one end in each hand','Push forward until your arms are straight','Come back slowly']::text[], 'Use a lighter band', 'Take 3 seconds to come back'),
  ('Band overhead press', 'Shoulders', 'Band', 'strength', array['home']::text[], array['Stand on the band','Push up from your shoulders','Keep your ribs down, do not lean back']::text[], 'One arm at a time', 'Take 3 seconds to come down'),
  ('Band side step', 'Glutes', 'Band', 'strength', array['home']::text[], array['Short band above your knees','Small squat, step to the side','Keep the band tight']::text[], 'Stand taller', 'Put the band at your ankles'),
  ('Dumbbell floor press', 'Chest', 'Dumbbells', 'strength', array['home']::text[], array['Lie on the floor, knees bent','Lower until your upper arms touch the floor','Push up, then lower slowly']::text[], 'Use lighter weights', 'Pause for 2 seconds on the floor'),
  ('Standing dumbbell press', 'Shoulders', 'Dumbbells', 'strength', array['home']::text[], array['Feet hip width, stomach tight','Push up from your shoulders','Do not lean back']::text[], 'Sit on a chair, or one arm at a time', 'Take 3 seconds to come down'),
  ('Arm circles', 'Shoulders', 'Bodyweight', 'mobility', array['home']::text[], array['Arms out to the sides','Small circles, then bigger','Change direction halfway']::text[], 'Lower your arms a little', null),
  ('Hip circles', 'Hips', 'Bodyweight', 'mobility', array['home']::text[], array['Hands on hips, feet apart','Slow, wide circles','Change direction halfway']::text[], 'Smaller circles', null),
  ('Child''s pose', 'Spine', 'Bodyweight', 'mobility', array['home']::text[], array['Kneel and sit back towards your heels','Reach your arms forward','Breathe slowly']::text[], 'Put a pillow under your hips', null),
  ('Hamstring stretch', 'Hamstrings', 'Bodyweight', 'mobility', array['home']::text[], array['One heel forward, that knee almost straight','Lean from the hips with a flat back','Gentle stretch, no bouncing']::text[], 'Bend the knee more', null),
  ('Calf stretch', 'Calves', 'Bodyweight', 'mobility', array['home']::text[], array['Hands on a wall, one foot back','Back heel down, knee straight','Lean in gently']::text[], 'Bring the back foot closer', null),
  ('Doorway chest stretch', 'Chest', 'Bodyweight', 'mobility', array['home']::text[], array['Forearm on a door frame, elbow at shoulder height','Turn gently away','Stop if the shoulder hurts']::text[], 'Lower your elbow', null)
) v(n, m, e, c, t, k, ea, ha)
on conflict (lower(name)) where gym_id is null do update set easier = coalesce(e.easier, excluded.easier), harder = coalesce(e.harder, excluded.harder),
  cues = case when cardinality(e.cues) = 0 then excluded.cues else e.cues end;
update public.exercises e set easier = coalesce(e.easier, v.ea), harder = coalesce(e.harder, v.ha), cues = case when cardinality(e.cues) = 0 then v.k else e.cues end
from (values
  ('Glute bridge', array['Lie on your back, feet close to your hips','Push through your heels and lift','Squeeze at the top, do not arch your back']::text[], 'Lift halfway', 'One leg at a time'),
  ('Dead bug', array['Lower back stays on the floor','Reach the opposite arm and leg away','Breathe out as you reach']::text[], 'Move only the legs', 'Move slower and reach further'),
  ('Bird dog', array['Hands under shoulders, knees under hips','Reach the opposite arm and leg','Hold for 2 seconds, hips level']::text[], 'Move only the leg', 'Hold for 5 seconds'),
  ('Plank', array['Forearms down, body in one straight line','Squeeze your glutes and stomach','Keep breathing']::text[], 'Put your knees down, or forearms on a table', 'Lift one foot for a few seconds'),
  ('Side plank', array['Elbow under your shoulder','Lift your hips into a straight line','Keep breathing']::text[], 'Bend your knees and keep them down', 'Lift the top leg'),
  ('Push-up', array['Hands slightly wider than your shoulders','Body in one straight line','Chest close to the floor, then push up']::text[], 'Knees down, or hands on a table', 'Lower for 4 seconds'),
  ('Cat-camel', array['On hands and knees','Round your back slowly, then let it dip','Move only as far as is comfortable']::text[], 'Smaller movement', null),
  ('Clamshell', array['Lie on your side, knees bent, feet together','Open the top knee','Hips stay still']::text[], 'Do it without a band', 'Hold the top for 3 seconds'),
  ('Wall slide', array['Back and arms on the wall','Slide your arms up, then down','Ribs stay down']::text[], 'Slide less high', 'Take 4 seconds each way'),
  ('Thoracic rotation', array['On hands and knees, one hand behind your head','Turn your elbow up to the ceiling','Eyes follow the elbow']::text[], 'Turn less', null),
  ('Hip flexor stretch', array['One knee on a cushion, other foot in front','Tuck your hips under and lean forward','Stretch in the front of the hip']::text[], 'Do it standing, with one foot back', null),
  ('Jumping jacks', array['Soft knees','Jump the feet out as the arms go up','Land softly']::text[], 'Step jack, without jumping', 'Go faster'),
  ('Step-up', array['Use a strong, steady step','Whole foot on the step','Stand up tall, then lower slowly']::text[], 'Lower step, hold a wall', 'Hold weights or a backpack'),
  ('Goblet squat', array['Hold one weight at your chest','Sit down between your knees','Stand tall']::text[], 'Use no weight', 'Pause for 3 seconds at the bottom'),
  ('Dumbbell Romanian deadlift', array['Soft knees, flat back','Push your hips back, weights close to your legs','Stand tall']::text[], 'Use lighter weights', 'Take 4 seconds to go down'),
  ('One-arm dumbbell row', array['One hand on a chair, back flat','Pull your elbow to your pocket','Lower slowly']::text[], 'Use a lighter weight', 'Hold the top for 2 seconds'),
  ('Dumbbell curl', '{}'::text[], 'Use lighter weights, or one arm at a time', 'Take 4 seconds to lower'),
  ('Hammer curl', array['Palms face each other','Elbows by your sides','Lower slowly']::text[], 'Use lighter weights', 'Take 4 seconds to lower'),
  ('Lateral raise', array['Small bend in your elbows','Lift to shoulder height, no higher','Lower slowly']::text[], 'Use lighter weights or water bottles', 'Hold the top for 2 seconds'),
  ('Band pull-apart', array['Arms straight in front at chest height','Pull the band apart','Shoulders down']::text[], 'Use a lighter band', 'Hold for 2 seconds')
) v(n, k, ea, ha) where e.gym_id is null and lower(e.name) = lower(v.n);

-- ---------- Programs ----------
create table if not exists public.home_programs (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  key         text not null,
  name        text not null check (length(name) between 3 and 60),
  about       text check (length(about) <= 240),
  audience    text not null default 'all' check (audience in ('all', 'ladies')),
  need        text not null default 'none' check (need in ('none', 'bands', 'dumbbells')),
  level       text, goal text,
  per_week    integer not null default 3 check (per_week between 1 and 7),
  weeks       integer not null default 6 check (weeks between 1 and 24),
  free        boolean not null default false,        -- open to members without Giants Plus
  days        jsonb not null,                        -- [{name, warm:[], items:[{x: exercise, t: seconds | r: reps, s: each side, rest, low: no-jump version}], cool:[]}]
  sort        integer not null default 1,
  approved    boolean not null default false,
  approved_by uuid references public.staff(id) on delete set null,
  approved_at timestamptz,
  unique (gym_id, key)
);
alter table public.home_programs enable row level security;
drop policy if exists home_programs_read on public.home_programs;
create policy home_programs_read on public.home_programs for select to authenticated using (gym_id = my_gym_id() and is_staff());
revoke all on public.home_programs from anon, authenticated;
grant select on public.home_programs to authenticated;
grant all on public.home_programs to service_role;
insert into public.home_programs (gym_id, key, name, about, audience, need, level, goal, per_week, weeks, free, sort, days)
select g.id, v.* from public.gyms g cross join (values
  ('start', 'Start at home', 'New to exercise, or back after a break. Simple moves with a chair and a wall.', 'all', 'none', 'Beginner', 'General fitness', 3, 6, false, 1, '[{"name":"Day A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Chair squat","r":10,"rest":30},{"x":"Wall push-up","r":10,"rest":30},{"x":"Glute bridge","r":12,"rest":30},{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"March in place","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Day B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Hip hinge","r":12,"rest":30},{"x":"Table push-up","r":8,"rest":30},{"x":"Bodyweight calf raise","r":12,"rest":30},{"x":"Lying toe tap","r":10,"rest":30,"s":1},{"x":"Step jack","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('quick', '15-minute workout', 'Short on time? Two full-body workouts you can fit in anywhere.', 'all', 'none', 'All levels', 'General fitness', 3, 4, true, 2, '[{"name":"Full body 1","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Knee push-up","t":30,"rest":20},{"x":"Jumping jacks","t":30,"rest":20,"low":"Step jack"},{"x":"Plank","t":30,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Full body 2","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Reverse lunge","t":40,"rest":20,"s":1},{"x":"Glute bridge","t":40,"rest":20},{"x":"High knees","t":30,"rest":20,"low":"March in place"},{"x":"Dead bug","t":40,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('fatloss', 'Fat loss at home', 'Keeps you moving and builds muscle at the same time. Works best with your diet plan.', 'all', 'none', 'All levels', 'Fat loss', 4, 8, false, 3, '[{"name":"Legs and heart","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Jumping jacks","t":40,"rest":20,"low":"Step jack"},{"x":"Reverse lunge","t":40,"rest":20,"s":1},{"x":"Skater step","t":40,"rest":20},{"x":"Glute bridge","t":40,"rest":20},{"x":"Shadow boxing","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Upper body and core","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Knee push-up","t":30,"rest":20},{"x":"High knees","t":30,"rest":20,"low":"March in place"},{"x":"Backpack row","t":40,"rest":20},{"x":"Standing knee drive","t":40,"rest":20,"s":1},{"x":"Slow mountain climber","t":30,"rest":20},{"x":"Plank","t":30,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Whole body","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Squat jump","t":30,"rest":25,"low":"Bodyweight squat"},{"x":"Table push-up","t":30,"rest":20},{"x":"Standing cross crunch","t":40,"rest":20},{"x":"Hip hinge","t":40,"rest":20},{"x":"Step jack","t":40,"rest":20},{"x":"Side plank","t":40,"rest":30,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('strength', 'Strong without equipment', 'Harder bodyweight work for people who already train.', 'all', 'none', 'Intermediate', 'Muscle gain', 3, 8, false, 4, '[{"name":"Push","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Push-up","r":10,"rest":60},{"x":"Pike push-up","r":8,"rest":60},{"x":"Knee push-up","r":12,"rest":45},{"x":"Heel taps","r":12,"rest":45,"s":1},{"x":"Plank","t":45,"rest":45}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Legs","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Split squat","r":10,"rest":60,"s":1},{"x":"Single-leg glute bridge","r":10,"rest":45,"s":1},{"x":"Bodyweight squat","r":15,"rest":60},{"x":"Bodyweight calf raise","r":20,"rest":45},{"x":"Wall sit","t":40,"rest":45}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Pull and core","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Backpack row","r":12,"rest":60},{"x":"Face-down Y raise","r":12,"rest":45},{"x":"Superman hold","t":30,"rest":40},{"x":"Dead bug","r":10,"rest":45,"s":1},{"x":"Side plank","t":50,"rest":45,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('dumbbell', 'Dumbbells at home', 'One pair of dumbbells, whole body, three days a week.', 'all', 'dumbbells', 'All levels', 'Muscle gain', 3, 8, false, 5, '[{"name":"Full body A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Goblet squat","r":10,"rest":75},{"x":"Dumbbell floor press","r":10,"rest":75},{"x":"One-arm dumbbell row","r":10,"rest":60,"s":1},{"x":"Lateral raise","r":12,"rest":45},{"x":"Plank","t":30,"rest":45}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Full body B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Dumbbell Romanian deadlift","r":10,"rest":75},{"x":"Standing dumbbell press","r":10,"rest":75},{"x":"Reverse lunge","r":8,"rest":60,"s":1},{"x":"Dumbbell curl","r":12,"rest":45},{"x":"Dead bug","r":8,"rest":45,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('bands', 'Bands at home', 'Light, easy to travel with, and kind to the joints.', 'all', 'bands', 'All levels', 'General fitness', 3, 6, false, 6, '[{"name":"Full body A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Band squat","r":12,"rest":45},{"x":"Band row","r":12,"rest":45},{"x":"Band chest press","r":12,"rest":45},{"x":"Clamshell","r":12,"rest":30,"s":1},{"x":"Dead bug","r":8,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Full body B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Band side step","r":10,"rest":45,"s":1},{"x":"Band overhead press","r":10,"rest":45},{"x":"Band pull-apart","r":12,"rest":40},{"x":"Glute bridge","r":15,"rest":40},{"x":"Side plank","t":40,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('back', 'Back and posture', 'Gentle strength for people who sit for long hours. Not a treatment for back pain.', 'all', 'none', 'Beginner', 'General fitness', 3, 6, false, 7, '[{"name":"Core and hips","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"Glute bridge","r":12,"rest":30},{"x":"Dead bug","r":8,"rest":30,"s":1},{"x":"Side plank","t":30,"rest":30,"s":1},{"x":"Hip hinge","r":12,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Upper back","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Wall slide","r":10,"rest":30},{"x":"Face-down Y raise","r":10,"rest":30},{"x":"Thoracic rotation","r":8,"rest":30,"s":1},{"x":"Backpack row","r":12,"rest":40},{"x":"Plank","t":25,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_start', 'Ladies: strong start', 'Your first four weeks. Clear steps, no jumping, no equipment.', 'ladies', 'none', 'Beginner', 'General fitness', 3, 4, false, 8, '[{"name":"Day A","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Chair squat","r":10,"rest":30},{"x":"Wall push-up","r":10,"rest":30},{"x":"Glute bridge","r":12,"rest":30},{"x":"Side-lying leg raise","r":10,"rest":20,"s":1},{"x":"Lying toe tap","r":8,"rest":30,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Day B","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Hip hinge","r":12,"rest":30},{"x":"Donkey kick","r":10,"rest":20,"s":1},{"x":"Table push-up","r":8,"rest":30},{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"Step jack","t":30,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_lower', 'Ladies: lower body and core', 'Glutes, thighs and a stronger middle, three days a week.', 'ladies', 'none', 'All levels', 'Muscle gain', 3, 8, false, 9, '[{"name":"Glutes","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Glute bridge","r":15,"rest":30},{"x":"Donkey kick","r":12,"rest":20,"s":1},{"x":"Fire hydrant","r":12,"rest":20,"s":1},{"x":"Split squat","r":8,"rest":45,"s":1},{"x":"Dead bug","r":8,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Legs","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","r":12,"rest":40},{"x":"Reverse lunge","r":8,"rest":45,"s":1},{"x":"Wall sit","t":30,"rest":40},{"x":"Bodyweight calf raise","r":15,"rest":30},{"x":"Heel taps","r":12,"rest":40,"s":1}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Hips and core","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Single-leg glute bridge","r":8,"rest":40,"s":1},{"x":"Side-lying leg raise","r":12,"rest":20,"s":1},{"x":"Hip hinge","r":15,"rest":30},{"x":"Side plank","t":30,"rest":30,"s":1},{"x":"Plank","t":25,"rest":40}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_fat', 'Ladies: fat loss, no jumping', 'Raises your heart rate without disturbing the neighbours downstairs.', 'ladies', 'none', 'All levels', 'Fat loss', 4, 8, false, 10, '[{"name":"Steady burn 1","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Step jack","t":40,"rest":20},{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Shadow boxing","t":40,"rest":20},{"x":"Glute bridge","t":40,"rest":20},{"x":"Standing cross crunch","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Steady burn 2","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"March in place","t":40,"rest":20},{"x":"Reverse lunge","t":40,"rest":20,"s":1},{"x":"Standing knee drive","t":40,"rest":20,"s":1},{"x":"Table push-up","t":30,"rest":20},{"x":"Skater step","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Steady burn 3","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Skater step","t":40,"rest":20},{"x":"Hip hinge","t":40,"rest":20},{"x":"Shadow boxing","t":40,"rest":20},{"x":"Donkey kick","t":40,"rest":20,"s":1},{"x":"Lying toe tap","t":40,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_upper', 'Ladies: arms, shoulders and posture', 'Light dumbbells or two water bottles. Firm arms and an upright back.', 'ladies', 'dumbbells', 'All levels', 'Muscle gain', 2, 6, false, 11, '[{"name":"Arms and shoulders","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Standing dumbbell press","r":10,"rest":45},{"x":"Hammer curl","r":12,"rest":30},{"x":"Lateral raise","r":10,"rest":30},{"x":"Table push-up","r":8,"rest":40},{"x":"Wall slide","r":10,"rest":30}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]},{"name":"Back and posture","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"One-arm dumbbell row","r":10,"rest":40,"s":1},{"x":"Face-down Y raise","r":10,"rest":30},{"x":"Dumbbell curl","r":12,"rest":30},{"x":"Bird dog","r":8,"rest":30,"s":1},{"x":"Plank","t":25,"rest":40}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb),
  ('l_quick', 'Ladies: 15-minute express', 'For busy days. No equipment and no jumping.', 'ladies', 'none', 'All levels', 'General fitness', 3, 4, true, 12, '[{"name":"Express 1","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Bodyweight squat","t":40,"rest":20},{"x":"Wall push-up","t":30,"rest":20},{"x":"Glute bridge","t":40,"rest":20},{"x":"Step jack","t":30,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Hamstring stretch","t":40,"rest":0,"s":1},{"x":"Hip flexor stretch","t":40,"rest":0,"s":1}]},{"name":"Express 2","warm":[{"x":"March in place","t":40,"rest":0},{"x":"Arm circles","t":30,"rest":0},{"x":"Hip circles","t":30,"rest":0},{"x":"Cat-camel","t":30,"rest":0},{"x":"Hip hinge","t":30,"rest":0}],"items":[{"x":"Chair squat","t":40,"rest":20},{"x":"Donkey kick","t":40,"rest":20,"s":1},{"x":"Shadow boxing","t":30,"rest":20},{"x":"Lying toe tap","t":40,"rest":20}],"cool":[{"x":"Child''s pose","t":30,"rest":0},{"x":"Doorway chest stretch","t":40,"rest":0,"s":1},{"x":"Calf stretch","t":40,"rest":0,"s":1}]}]'::jsonb)
) v(key, name, about, audience, need, level, goal, per_week, weeks, free, sort, days)
on conflict (gym_id, key) do nothing;

create table if not exists public.home_sessions (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  program_id  uuid references public.home_programs(id) on delete set null,
  title       text not null,
  day         integer not null,
  done_on     date not null,
  minutes     integer not null check (minutes between 1 and 180),
  level       text check (level in ('easy', 'normal', 'hard')),
  felt        text check (felt in ('easy', 'right', 'hard')),
  created_at  timestamptz not null default now()
);
create index if not exists home_sessions_member_idx on public.home_sessions (member_id, done_on desc);
alter table public.home_sessions enable row level security;
drop policy if exists home_sessions_staff on public.home_sessions;
create policy home_sessions_staff on public.home_sessions for select to authenticated using (gym_id = my_gym_id() and is_coach() and can_coach(member_id));
revoke all on public.home_sessions from anon, authenticated;
grant select on public.home_sessions to authenticated;
grant all on public.home_sessions to service_role;

-- Giants Plus and the online packages now include home workouts, once a program is approved
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select x.s || jsonb_build_object('home', exists (select 1 from members m join home_programs h on h.gym_id = m.gym_id where m.id = p_member and h.approved and (h.audience = 'all' or m.section = 'ladies')))
  from (select coalesce(online_state(p_member), plus_state_gym(p_member)) s) x where x.s is not null
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

-- ---------- Members app ----------
create or replace function public.member_home_workouts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; s jsonb; op boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  s := plus_state(m.id);
  if s->>'blocked' is not null then return jsonb_build_object('programs', '[]'::jsonb); end if;
  op := (s->>'on')::boolean;
  return jsonb_build_object('open', op,
    -- something on the health form: the app asks them to check with the trainer first (it does not say what is written)
    'ask', exists (select 1 from health_screening h, unnest(array[h.conditions, h.injuries, h.medications]) t
                    where h.member_id = m.id and trim(coalesce(t, '')) <> '' and trim(t) !~* '^(none( reported)?|no|nil|nothing|n/?a|-+)\.?$'),
    'programs', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'about', p.about, 'audience', p.audience, 'need', p.need, 'level', p.level, 'goal', p.goal,
                    'per_week', p.per_week, 'weeks', p.weeks, 'free', p.free, 'open', op or p.free,
                    'days', case when op or p.free then p.days else (select jsonb_agg(jsonb_build_object('name', d->>'name') order by n) from jsonb_array_elements(p.days) with ordinality x(d, n)) end)
                    order by p.sort), '[]'::jsonb)
                  from home_programs p where p.gym_id = m.gym_id and p.approved and (p.audience = 'all' or m.section = 'ladies')),
    'ex', (select coalesce(jsonb_object_agg(lower(e.name), jsonb_build_object('muscle', e.muscle_group, 'equipment', e.equipment, 'cues', to_jsonb(coalesce(n.cues, e.cues)), 'easier', e.easier, 'harder', e.harder)), '{}'::jsonb)
             from exercises e left join exercise_notes n on n.exercise_id = e.id and n.gym_id = m.gym_id
            where e.gym_id is null and lower(e.name) in (select lower(v) from home_programs p, jsonb_path_query(p.days, '$[*].*[*].x') a(j), lateral (select j #>> '{}') b(v) where p.gym_id = m.gym_id and p.approved
                                                         union select lower(v) from home_programs p, jsonb_path_query(p.days, '$[*].*[*].low') a(j), lateral (select j #>> '{}') b(v) where p.gym_id = m.gym_id and p.approved)),
    'done', (select coalesce(jsonb_agg(jsonb_build_object('p', h.program_id, 'title', h.title, 'day', h.day, 'on', h.done_on, 'min', h.minutes) order by h.created_at desc), '[]'::jsonb)
               from (select * from home_sessions where member_id = m.id order by created_at desc limit 60) h));
end $$;
revoke all on function public.member_home_workouts() from public, anon;
grant execute on function public.member_home_workouts() to authenticated;

create or replace function public.member_home_done(p_program uuid, p_day integer, p_minutes integer, p_level text default 'normal', p_felt text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; p home_programs;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  select * into p from home_programs where id = p_program and gym_id = m.gym_id and approved and (audience = 'all' or m.section = 'ladies');
  if not found or p_day not between 1 and jsonb_array_length(p.days) then raise exception 'This workout is not available any more'; end if;
  if not p.free and not (plus_state(m.id)->>'on')::boolean then raise exception 'Home workouts are part of Giants Plus'; end if;
  if (select count(*) from home_sessions where member_id = m.id and created_at > now() - interval '1 day') >= 6 then return; end if;
  insert into home_sessions (gym_id, member_id, program_id, title, day, done_on, minutes, level, felt)
  values (m.gym_id, m.id, p.id, p.name || ': ' || coalesce(p.days->(p_day - 1)->>'name', 'Day ' || p_day), p_day,
          (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date, least(180, greatest(1, coalesce(p_minutes, 1))), p_level, p_felt);
end $$;
revoke all on function public.member_home_done(uuid, integer, integer, text, text) from public, anon;
grant execute on function public.member_home_done(uuid, integer, integer, text, text) to authenticated;

-- ---------- Medical supervisor: approve, change ----------
create or replace function public.home_program_approve(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Only the medical supervisor approves home programs' using errcode = '42501'; end if;
  update home_programs set approved = p_on, approved_by = case when p_on then auth.uid() end, approved_at = case when p_on then now() end where id = p_id and gym_id = my_gym_id();
  if not found then raise exception 'Program not found'; end if;
end $$;

create or replace function public.home_program_save(p_id uuid, p_name text, p_about text, p_free boolean, p_days jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d jsonb; k text; i jsonb; x text;
begin
  if not is_owner() then raise exception 'Only the medical supervisor changes home programs' using errcode = '42501'; end if;
  if jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) not between 1 and 7 then raise exception 'A program needs 1 to 7 days'; end if;
  for d in select * from jsonb_array_elements(p_days) loop
    if coalesce(trim(d->>'name'), '') = '' or jsonb_array_length(coalesce(d->'items', '[]')) not between 1 and 12 then raise exception 'Each day needs a name and 1 to 12 exercises'; end if;
    foreach k in array array['warm', 'items', 'cool'] loop
      for i in select * from jsonb_array_elements(coalesce(d->k, '[]')) loop
        foreach x in array array[i->>'x', coalesce(i->>'low', i->>'x')] loop
          if not exists (select 1 from exercises where gym_id is null and lower(name) = lower(x)) then raise exception 'Exercise not found: %', coalesce(x, '(empty)'); end if;
        end loop;
        if coalesce((i->>'t')::numeric, 0) not between 0 and 300 or coalesce((i->>'r')::numeric, 0) not between 0 and 100 or coalesce((i->>'t')::numeric, (i->>'r')::numeric, 0) < 1 then raise exception 'Check the seconds or reps of %', i->>'x'; end if;
        if coalesce((i->>'rest')::numeric, 0) not between 0 and 300 then raise exception 'Check the rest after %', i->>'x'; end if;
      end loop;
    end loop;
  end loop;
  update home_programs set name = trim(p_name), about = nullif(trim(coalesce(p_about, '')), ''), free = coalesce(p_free, false), days = p_days where id = p_id and gym_id = my_gym_id();
  if not found then raise exception 'Program not found'; end if;
end $$;

-- ---------- Public website ----------
create or replace function public.public_home() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when coalesce((g.public_info->>'show_ladies_home')::boolean, true) then jsonb_build_object(
    'any', exists (select 1 from home_programs h where h.gym_id = g.id and h.approved),
    'ladies', (select coalesce(jsonb_agg(jsonb_build_object('key', h.key, 'name', h.name, 'about', h.about, 'days', h.per_week, 'weeks', h.weeks, 'need', h.need, 'free', h.free) order by h.sort), '[]'::jsonb)
                 from home_programs h where h.gym_id = g.id and h.approved and h.audience = 'ladies')) else '{}'::jsonb end
  from (select * from gyms order by created_at limit 1) g
$$;
revoke all on function public.public_home() from public;
grant execute on function public.public_home() to anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['home_program_approve(uuid,boolean)', 'home_program_save(uuid,text,text,boolean,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
notify pgrst, 'reload schema';


-- ===== 103_chat_tools.sql =====
-- 103: Chat tools: reply to a message, reactions, PDF files, quick replies
--   • Works in all four kinds of chat: staff, task, reception and training; and for members in their own two chats.
--   • Who can read a chat doesn't change: every function here first asks the same rule that the chat itself uses.
--   • Reactions are quiet: nobody gets a notification for them.
-- Run after 096 (and 094 for voice messages). Safe to run more than once.
do $$ declare t text; begin
  foreach t in array array['staff_messages', 'task_updates', 'desk_messages', 'coach_messages'] loop
    execute format('alter table public.%I add column if not exists reply_to uuid', t);
    execute format('alter table public.%I add column if not exists file_name text', t);
    execute format('alter table public.%I add column if not exists rx jsonb not null default ''{}''::jsonb', t);      -- { who: emoji }
  end loop;
end $$;

-- ---------- PDF files, in the same private place as photos ----------
update storage.buckets set file_size_limit = 8388608,
  allowed_mime_types = (select array_agg(distinct x) from unnest(allowed_mime_types || array['application/pdf']) x) where id = 'chat-photos' and allowed_mime_types is not null;
do $$ declare f text; d text; begin
  foreach f in array array['chat_photo_see', 'room_photo_see'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f;
    if d is null then raise exception 'Run 090 to 096 first, then this file.'; end if;
    if position('\.pdf' in d) = 0 then
      if position('(\.jpg|' in d) = 0 then raise exception 'Run 094_voice_messages.sql first, then this file.'; end if;
      execute replace(d, '(\.jpg|', '(\.jpg|\.pdf|');
    end if;
  end loop;
end $$;
create or replace function public.chat_words(p_body text, p_photo text) returns text language sql immutable set search_path = public as $$
  select case when p_photo is null then p_body
    when p_photo ~ '\.pdf$' then case when length(trim(coalesce(p_body, ''))) = 0 then '📄 PDF file' else '📄 ' || p_body end
    when p_photo !~ '\.jpg$' then '🎤 Voice message' || coalesce(' (' || (substring(p_photo from '_([0-9]{3})\.')::int / 60) || ':' || lpad((substring(p_photo from '_([0-9]{3})\.')::int % 60)::text, 2, '0') || ')', '')
    when length(trim(coalesce(p_body, ''))) = 0 then '📷 Photo' else '📷 ' || p_body end
$$;

-- ---------- one place that knows each kind of chat ----------
-- kinds: staff (key: room), task (key: task), desk and coach (key: member), and for a member's own app: m_desk, m_chat (no key)
create or replace function public.chat_place(p_kind text, p_key text, out tbl text, out col text, out val text, out ok boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  ok := false;
  if p_kind = 'staff' then tbl := 'staff_messages'; col := 'room'; val := p_key; ok := staff_room_ok(p_key);
  elsif p_kind = 'task' then tbl := 'task_updates'; col := 'task_id'; val := p_key; ok := task_see(p_key::uuid);
  elsif p_kind = 'desk' then tbl := 'desk_messages'; col := 'member_id'; val := p_key; ok := rec_ok(p_key::uuid);
  elsif p_kind = 'coach' then tbl := 'coach_messages'; col := 'member_id'; val := p_key; ok := is_coach() and can_coach(p_key::uuid) and exists (select 1 from members where id = p_key::uuid and gym_id = my_gym_id());
  elsif p_kind = 'm_desk' then tbl := 'desk_messages'; col := 'member_id'; val := my_member_id()::text; ok := my_desk_ok();
  elsif p_kind = 'm_chat' then tbl := 'coach_messages'; col := 'member_id'; val := my_member_id()::text; ok := my_chat_ok();
  end if;
  ok := coalesce(ok, false);
exception when invalid_text_representation then ok := false;
end $$;
revoke all on function public.chat_place(text, text) from public, anon, authenticated;

create table if not exists public.chat_quick (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  kind text not null check (kind in ('staff', 'task', 'desk', 'coach')),
  items text[] not null,
  unique (gym_id, kind)
);
alter table public.chat_quick enable row level security;
revoke all on public.chat_quick from anon, authenticated;
grant all on public.chat_quick to service_role;

-- open a chat: what the chat's own function gives, and the replies, files and reactions of those messages
create or replace function public.chat_open(p_kind text, p_key text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j jsonb; c record; x jsonb; mem boolean := p_kind in ('m_desk', 'm_chat'); team boolean := p_kind in ('staff', 'task'); mine text; who text; txt text;
begin
  j := case p_kind when 'staff' then staff_room_about(p_key) when 'task' then task_chat_about(p_key::uuid) when 'desk' then desk_thread(p_key::uuid) when 'coach' then coach_thread(p_key::uuid)
                   when 'm_desk' then member_desk() when 'm_chat' then member_chat() end;
  if j is null then raise exception 'Chat not found'; end if;
  select * into c from chat_place(p_kind, p_key);
  mine := case when p_kind = 'staff' then 'r.staff_id = $2' when p_kind = 'task' then 'r.by_staff = $2' when mem then 'r.from_member' else 'not r.from_member' end;
  who := case when p_kind = 'staff' then '(select full_name from staff where id = r.staff_id)' when p_kind = 'task' then '(select full_name from staff where id = r.by_staff)'
              when p_kind = 'm_desk' then '''Reception''' else 'case when r.from_member then (select full_name from members where id = r.member_id) else (select full_name from staff where id = r.staff_id) end' end;
  txt := case when p_kind = 'task' then 'task_words(r.kind, r.body, r.photo_path, r.gone)' else 'chat_words(coalesce(r.body, ''''), r.photo_path)' end;
  if c.ok then
    execute format($q$ select jsonb_object_agg(x.id, jsonb_strip_nulls(jsonb_build_object('f', case when not x.gone then x.file_name end,
        're', case when r.id is not null then jsonb_build_object('id', r.id, 'me', coalesce(%s, false), 'by', %s, 't', case when r.gone then 'Message deleted' else left(%s, 120) end) end,
        'rx', case when x.rx <> '{}'::jsonb then (select jsonb_agg(jsonb_build_object('e', q.e, 'n', q.n, 'me', q.me, 'by', q.names) order by q.n desc, q.e)
           from (select v.value as e, count(*) as n, bool_or(v.key = $2::text) as me, %s as names from jsonb_each_text(x.rx) v group by v.value) q) end)))
      from %I x left join %I r on r.id = x.reply_to and r.%I::text = $3
      where x.%I::text = $3 and x.id in (select (i->>'id')::uuid from jsonb_array_elements($1) i) and (r.id is not null or x.file_name is not null or x.rx <> '{}'::jsonb) $q$,
      mine, who, txt, case when team then '(select string_agg(s.full_name, '', '' order by s.full_name) from staff s where s.id::text = any(array_agg(v.key)) and s.id <> $2)' else 'null::text' end, c.tbl, c.tbl, c.col, c.col)
      into x using coalesce(j->'items', '[]'::jsonb), auth.uid(), c.val;
  end if;
  return j || jsonb_build_object('tools', true, 'x', coalesce(x, '{}'::jsonb)) || case when mem then '{}'::jsonb else jsonb_build_object('quick', (select to_jsonb(items) from chat_quick where gym_id = my_gym_id() and kind = p_kind)) end;
end $$;

-- send: the chat's own function checks and saves the message; this adds what it answers and the file's name
create or replace function public.chat_send(p_kind text, p_key text, p_body text, p_photo text default null, p_topic text default 'general', p_member uuid default null, p_reply uuid default null, p_file text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c record; w text;
begin
  if p_kind = 'staff' then if p_member is null then perform staff_send(p_key, p_body, p_photo); else perform staff_send_about(p_key, p_body, p_member, p_photo); end if;
  elsif p_kind = 'task' then if p_member is null then perform task_say(p_key::uuid, 'note', p_body, p_photo); else perform task_say_about(p_key::uuid, p_body, p_member, p_photo); end if;
  elsif p_kind = 'desk' then perform desk_reply(p_key::uuid, p_body, p_photo);
  elsif p_kind = 'coach' then perform coach_reply(p_key::uuid, p_body, p_topic, p_photo);
  elsif p_kind = 'm_desk' then perform member_desk_send(p_body, p_photo);
  elsif p_kind = 'm_chat' then perform member_chat_send(p_body, p_topic, p_photo);
  else raise exception 'Chat not found'; end if;
  if p_reply is null and p_file is null then return; end if;
  select * into c from chat_place(p_kind, p_key);
  if not c.ok then return; end if;
  w := case p_kind when 'task' then 'by_staff = $4 and at = now()' when 'm_desk' then 'from_member and created_at = now()' when 'm_chat' then 'from_member and created_at = now()' else 'staff_id = $4 and created_at = now()' end;
  execute format('update %I x set reply_to = (select r.id from %I r where r.id = $1 and r.%I::text = $3), file_name = case when x.photo_path like ''%%.pdf'' then $2 end where x.%I::text = $3 and %s', c.tbl, c.tbl, c.col, c.col, w)
    using p_reply, left(nullif(trim(regexp_replace(coalesce(p_file, ''), '[[:cntrl:]/\\]', ' ', 'g')), ''), 80), c.val, auth.uid();
end $$;

-- one reaction for each person on a message; the same one again takes it away
create or replace function public.chat_react(p_kind text, p_key text, p_message uuid, p_emoji text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; n int;
begin
  select * into c from chat_place(p_kind, p_key);
  if not c.ok then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_emoji is null or p_emoji not in ('👍', '✅', '❤️', '🙏') then raise exception 'Choose a reaction'; end if;
  execute format('update %I set rx = case when rx->>$2 = $3 then rx - $2 else rx || jsonb_build_object($2, $3) end where id = $1 and %I::text = $4 and not coalesce(gone, false)', c.tbl, c.col)
    using p_message, auth.uid()::text, p_emoji, c.val;
  get diagnostics n = row_count; if n = 0 then raise exception 'This message was deleted'; end if;
end $$;

create or replace function public.set_quick_replies(p_kind text, p text[]) returns void
language plpgsql security definer set search_path = public as $$
declare q text[];
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  select array_agg(left(trim(x), 200) order by o) into q from unnest(p) with ordinality t(x, o) where length(trim(x)) > 0;
  if cardinality(q) > 12 then raise exception 'Please keep it to 12 quick replies'; end if;
  if q is null then delete from chat_quick where gym_id = my_gym_id() and kind = p_kind; return; end if;
  insert into chat_quick (gym_id, kind, items) values (my_gym_id(), p_kind, q) on conflict (gym_id, kind) do update set items = excluded.items;
end $$;

do $$ declare f text; begin
  foreach f in array array['chat_open(text,text)', 'chat_send(text,text,text,text,text,uuid,uuid,text)', 'chat_react(text,text,uuid,text)', 'set_quick_replies(text,text[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
notify pgrst, 'reload schema';


-- ===== 104_gym_phone.sql =====
-- =====================================================================
-- 104: The gym phone: a backup for the staff logins and for the fingerprint sync.
--   1. A "Gym phone" login (Staff -> Logins). It stays logged in all day and follows the timings: gents members in
--      gents timing, ladies members in ladies timing. It can: read and answer reception chats, write to the staff,
--      find a member (number, Machine ID, plan), check a member in, and give a Machine ID.
--      It cannot see money, members' phone numbers, health forms, training chats or anything else.
--   2. Backup fingerprint sync on the phone (Settings -> Biometric -> Set up the phone). It waits while the laptop
--      is working, takes over about 10 minutes after the laptop goes quiet, and stops when the laptop is back.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (091, 100 and 103 first.) Safe to run again.
-- =====================================================================

alter type public.staff_role add value if not exists 'phone';

do $$ begin
  if to_regprocedure('public.bio_watch(uuid)') is null then raise exception 'Run 100_bio_alert.sql first'; end if;
  if to_regprocedure('public.chat_open(text,text)') is null then raise exception 'Run 103_chat_tools.sql first'; end if;
end $$;

create or replace function public.is_gym_phone() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_staff_role()::text = 'phone', false)
$$;
-- "Staff" in every other rule means a person. The phone gets nothing from those rules, only what this file gives it.
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_staff_role()::text <> 'phone', false)
$$;
revoke all on function public.is_gym_phone() from public, anon;
grant execute on function public.is_gym_phone() to authenticated;

-- The members this phone may see now: those of the section that is open
create or replace function public.phone_sees(p_section public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select is_gym_phone() and (p_section is null or section_open(my_gym_id(), p_section))
$$;
revoke all on function public.phone_sees(public.gym_section) from public, anon;
grant execute on function public.phone_sees(public.gym_section) to authenticated;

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
  if new.role::text = 'phone' and new.role is distinct from old.role and auth.uid() is not null and not is_owner() then
    raise exception 'Only the administrator can set up the gym phone';
  end if;
  if new.role::text in ('owner', 'manager', 'phone') then new.section := null; end if;
  if new.role::text = 'phone' then new.bio_id := null; new.training_access := false; end if;      -- a phone doesn't punch in
  new.full_name := trim(new.full_name);
  return new;
end $$;

-- Reception chats: the phone answers for the section that is open
create or replace function public.rec_ok(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = p_member and m.gym_id = my_gym_id()
    and (is_boss() or (has_role('{front_desk}') and (my_section() is null or m.section is null or my_section() = m.section))
         or (phone_sees(m.section) and not m.is_self)))
$$;

-- small changes inside functions that already exist
create or replace function pg_temp.swap(p_fn text, p_old text, p_new text, p_done text) returns void language plpgsql as $$
declare d text; o oid;
begin
  select oid into o from pg_proc where proname = p_fn and pronamespace = 'public'::regnamespace;
  if o is null then raise exception '% is missing: run the earlier files first', p_fn; end if;
  d := pg_get_functiondef(o);
  if position(p_done in d) > 0 then return; end if;                 -- already changed
  if position(p_old in d) = 0 then raise exception '% is not the version this file expects', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$ begin
  perform pg_temp.swap('desk_thread', $a$if has_role('{front_desk}') then$a$, $a$if has_role('{front_desk}') or is_gym_phone() then$a$, 'is_gym_phone()');
  perform pg_temp.swap('desk_threads', $a$has_role('{front_desk}'))$a$, $a$has_role('{front_desk}') or is_gym_phone())$a$, 'is_gym_phone()');
  perform pg_temp.swap('push_subscribe', 'not is_staff()', 'not (is_staff() or is_gym_phone())', 'is_gym_phone()');
  -- "Seen" in All staff doesn't wait for the phone
  perform pg_temp.swap('staff_room', 'where p.gym_id = g and p.active and p.id is distinct', $a$where p.gym_id = g and p.active and (p.role::text <> 'phone' or p_room <> 'all') and p.id is distinct$a$, $a$<> 'phone'$a$);
  perform pg_temp.swap('bio_autonumber', $a$role <> 'owner'$a$, $a$role::text not in ('owner', 'phone')$a$, $a$'phone'$a$);
  -- the phone only hears about the section that is open
  perform pg_temp.swap('notify', $a$s.section::text = p_section)$a$, $a$s.section::text = p_section)
    and (p_section is null or s.role::text <> 'phone' or section_open(p_gym, p_section::gym_section))$a$, $a$'phone'$a$);
end $$;
update public.notification_kinds set default_roles = array_append(default_roles, 'phone')
 where kind in ('desk_message', 'bio_down') and not 'phone' = any (default_roles);

-- ---------- What the phone's own screen shows ----------
create or replace function public.phone_member(m public.members) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := gym_today(m.gym_id); e date; ahead date; u jsonb;
begin
  select max(end_date) filter (where start_date <= d), min(start_date) filter (where start_date > d) into e, ahead
    from subscriptions where member_id = m.id and not cancelled;
  select x into u from (select last_info from bio_devices where gym_id = m.gym_id and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1) b,
    lateral jsonb_array_elements(b.last_info->'users') x where x->>'id' = m.bio_id::text limit 1;
  return jsonb_build_object('id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'bio', m.bio_id,
    'state', case when coalesce(m.registration_status::text, 'approved') = 'pending' then 'pending' when e >= d then 'active' when ahead is not null then 'ahead' when e is null then 'none' else 'ended' end,
    'end', case when e >= d or ahead is null then e else ahead end,
    'finger', (u->>'fp')::int > 0 or coalesce((u->>'kept')::boolean, false),
    'in', (select max(checked_in_at) from attendance where member_id = m.id and checked_in_at > now() - interval '3 hours'));
end $$;
revoke all on function public.phone_member(public.members) from public, anon, authenticated;

create or replace function public.phone_find(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(trim(coalesce(p_q, ''))); dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  if not is_gym_phone() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(q) < 2 and dig = '' then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(phone_member(m) order by m.full_name) from (
    select x.* from members x where x.gym_id = my_gym_id() and x.active and not x.is_self and not x.is_online
       and coalesce(x.registration_status::text, 'approved') <> 'rejected' and phone_sees(x.section)
       and ((length(q) >= 2 and (position(q in lower(x.full_name)) > 0 or position(q in lower(coalesce(x.member_code, ''))) > 0))
            or (q = dig and length(dig) < 7 and x.bio_id::text = dig)
            or (length(dig) >= 10 and right(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g'), 10) = right(dig, 10)))      -- the whole number only
     order by x.full_name limit 10) m), '[]'::jsonb);
end $$;

create or replace function public.phone_checkin(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and active and not is_self and not is_online for update;
  if m.id is null or not phone_sees(m.section) then raise exception 'This member''s section is closed now' using errcode = '42501'; end if;
  if coalesce(m.registration_status::text, 'approved') <> 'approved' then raise exception 'This registration is waiting for approval'; end if;
  if not exists (select 1 from attendance where member_id = m.id and checked_in_at > now() - interval '3 hours') then
    insert into attendance (gym_id, member_id, method, recorded_by) values (m.gym_id, m.id, 'manual', auth.uid());
  end if;
  return phone_member(m);
end $$;

create or replace function public.phone_give_id(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and active and not is_self and not is_online;
  if m.id is null or not phone_sees(m.section) then raise exception 'This member''s section is closed now' using errcode = '42501'; end if;
  if m.bio_id is null then
    perform pg_advisory_xact_lock(hashtext('bio_id' || m.gym_id));
    update members set bio_id = bio_next_member_id(m.gym_id) where id = m.id and bio_id is null;
    select * into m from members where id = p_member;
  end if;
  return phone_member(m);
end $$;

-- ---------- Backup fingerprint sync ----------
alter table public.bio_devices add column if not exists is_backup boolean not null default false;

-- Is it the backup's turn? (nothing else has synced for 10 minutes)
create or replace function public.bio_backup_go(p_gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from bio_devices where gym_id = p_gym and not is_backup and last_seen > now() - interval '10 minutes')
$$;
create or replace function public.bio_cover(p_gym uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from bio_devices where gym_id = p_gym and is_backup and last_seen > now() - interval '12 minutes')
              then ' The gym phone is sending attendance in the meantime.' else '' end
$$;
revoke all on function public.bio_backup_go(uuid), public.bio_cover(uuid) from public, anon, authenticated;

create or replace function public.phone_home() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d date := gym_today(g); tz text; a timestamptz; b timestamptz;
begin
  if not is_gym_phone() then raise exception 'Not allowed' using errcode = '42501'; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  select max(last_seen) filter (where not is_backup), max(last_seen) filter (where is_backup) into a, b from bio_devices where gym_id = g;
  return jsonb_build_object('gents', section_open(g, 'gents'), 'ladies', section_open(g, 'ladies'),
    'sync', jsonb_build_object('set', exists (select 1 from bio_devices where gym_id = g), 'at', greatest(a, b),
                               'by', case when b > coalesce(a, '-infinity') then 'phone' else 'laptop' end),
    'n', (select count(*) from attendance t join members m on m.id = t.member_id where t.gym_id = g and (t.checked_in_at at time zone tz)::date = d and phone_sees(m.section) and not m.is_self),
    'today', (select coalesce(jsonb_agg(jsonb_build_object('name', q.full_name, 'code', q.member_code, 'at', q.checked_in_at, 'm', q.method) order by q.checked_in_at desc), '[]'::jsonb)
                from (select m.full_name, m.member_code, t.checked_in_at, t.method from attendance t join members m on m.id = t.member_id
                       where t.gym_id = g and (t.checked_in_at at time zone tz)::date = d and phone_sees(m.section) and not m.is_self
                       order by t.checked_in_at desc limit 15) q));
end $$;
revoke all on function public.phone_find(text), public.phone_checkin(uuid), public.phone_give_id(uuid), public.phone_home() from public, anon;
grant execute on function public.phone_find(text), public.phone_checkin(uuid), public.phone_give_id(uuid), public.phone_home() to authenticated;

create or replace function public.bio_poll(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices; go boolean;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not connected (Settings > Biometric)'; end if;
  update bio_devices set last_poll = now() where id = dev.id;
  go := not dev.is_backup or bio_backup_go(dev.gym_id);
  return jsonb_build_object('sync', go and dev.sync_req is not null and (dev.sync_done is null or dev.sync_req > dev.sync_done), 'backup', dev.is_backup, 'go', go);
end $$;
revoke all on function public.bio_poll(text) from public;
grant execute on function public.bio_poll(text) to anon, authenticated;

create or replace function public.bio_sync_now(p_device uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  update bio_devices set sync_req = now(), sync_req_by = auth.uid()
   where gym_id = my_gym_id() and (p_device is null or id = p_device) and (not is_backup or bio_backup_go(gym_id));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.bio_sync_now(uuid) from public, anon;
grant execute on function public.bio_sync_now(uuid) to authenticated;

-- Connecting the phone: the administrator gets a short code (15 minutes, one use); the phone swaps it for its own key.
create table if not exists public.bio_pair_codes (
  code_hash  text primary key,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.bio_pair_codes enable row level security;      -- no policies: only the functions below
revoke all on public.bio_pair_codes from anon, authenticated;

create or replace function public.bio_pair_start() returns text
language plpgsql security definer set search_path = public as $$
declare abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text := ''; b bytea := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')); i int;
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can connect the phone' using errcode = '42501'; end if;
  for i in 0..7 loop c := c || substr(abc, get_byte(b, i) % 32 + 1, 1); end loop;
  delete from bio_pair_codes where gym_id = my_gym_id() or expires_at < now();
  insert into bio_pair_codes values (encode(sha256(convert_to(c, 'UTF8')), 'hex'), my_gym_id(), now() + interval '15 minutes');
  return c;
end $$;
create or replace function public.bio_pair_use(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare g uuid; k text;
begin
  delete from bio_pair_codes where code_hash = encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex') and expires_at > now()
    returning gym_id into g;
  if g is null then raise exception 'This code is wrong or too old. Make a new one in the app (Settings > Biometric).'; end if;
  delete from bio_devices where gym_id = g and is_backup;                   -- one phone at a time
  k := 'gg_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into bio_devices (gym_id, name, key_hash, key_hint, is_backup, last_poll) values (g, 'Gym phone (backup)', encode(sha256(convert_to(k, 'UTF8')), 'hex'), right(k, 4), true, now());
  return k;
end $$;
revoke all on function public.bio_pair_start() from public, anon;
grant execute on function public.bio_pair_start() to authenticated;
revoke all on function public.bio_pair_use(text) from public;
grant execute on function public.bio_pair_use(text) to anon, authenticated;

-- The alert when attendance stops: about the laptop as before, and once a day if the phone's backup itself has stopped
create or replace function public.bio_backup_watch(p_gym uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d bio_devices; n int := 0;
begin
  for d in select * from bio_devices where is_backup and (p_gym is null or gym_id = p_gym) for update skip locked loop
    if d.last_poll > now() - interval '1 hour' then
      if d.fault_told is not null then update bio_devices set fault_told = null where id = d.id; end if;
      continue;
    end if;
    if d.fault_told > now() - interval '1 day' or not (section_open_since(d.gym_id, 'gents', 10) or section_open_since(d.gym_id, 'ladies', 10)) then continue; end if;
    perform notify(d.gym_id, 'bio_down', 'Backup sync on the gym phone has stopped', 'Check that the gym phone is on and has internet, then open Termux on it once. The laptop is not affected.',
      'biometric', 'biobackup:' || d.id || ':' || extract(epoch from now())::bigint, null, null, true);
    update bio_devices set fault_told = now() where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_backup_watch(uuid) from public, anon, authenticated;
do $$ begin
  perform pg_temp.swap('bio_watch', 'and last_seen is not null order by', 'and last_seen is not null and not is_backup order by', 'and not is_backup order by');
  perform pg_temp.swap('bio_watch', 'and o.id <> d.id and o.last_seen', 'and o.id <> d.id and not o.is_backup and o.last_seen', 'and not o.is_backup');
  perform pg_temp.swap('bio_watch', 'by hand.'', since),', 'by hand.'', since) || bio_cover(d.gym_id),', 'by hand.'', since) || bio_cover');
  perform pg_temp.swap('bio_watch', 'when it is back.'', since),', 'when it is back.'', since) || bio_cover(d.gym_id),', 'when it is back.'', since) || bio_cover');
  perform pg_temp.swap('bio_watch', '  return n;', '  n := n + bio_backup_watch(p_gym);
  return n;', 'bio_backup_watch(p_gym)');
end $$;

notify pgrst, 'reload schema';
select 'Done. Next: Staff > Logins > Add login > Gym phone.' as result;


-- ===== 105_phone_reception.sql =====
-- =====================================================================
-- 105: The gym phone can do reception work, with a PIN for each receptionist.
--   • You set a 4-digit PIN for each receptionist (Staff -> Logins -> Manage).
--   • On the gym phone she chooses her name and enters it. Until she taps Lock (or leaves it for 5 minutes) everything
--     done on the phone counts as hers: receipts, cash, check-ins and messages. Only in her section's timing.
--   • Never on the phone: editing a fee or receipt, discounts other than Rs 100, 200 or 300, changed shop prices and
--     locker fees, cancelling a payment, expenses, closing a shift, attendance and leave, private staff chats.
--   • 5 wrong PINs: that name is blocked on the phone for 15 minutes and the administrator is told.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (104 first.) Safe to run again.
--
-- How it works: before each request from the app, the database runs gg_pre_request(). For an unlocked gym phone it
-- makes the request the receptionist's; for everyone else it does nothing. To switch this off completely:
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
-- =====================================================================

do $$ begin
  if to_regprocedure('public.is_gym_phone()') is null then raise exception 'Run 104_gym_phone.sql first'; end if;
end $$;

create table if not exists public.staff_phone_pins (
  staff_id     uuid primary key references public.staff(id) on delete cascade,
  salt         text not null,
  hash         text not null,
  fails        int not null default 0,
  locked_until timestamptz,
  last_used    timestamptz
);
create table if not exists public.phone_unlocks (
  phone_id uuid primary key references public.staff(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  session  text not null,                      -- only this login on this phone, not a second phone with the same password
  until    timestamptz not null
);
alter table public.staff_phone_pins enable row level security;      -- no policies: only the functions below
alter table public.phone_unlocks enable row level security;
revoke all on public.staff_phone_pins, public.phone_unlocks from anon, authenticated;

create or replace function public.jwt_session() returns text
language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')
$$;
-- The gym phone this request comes from, while a receptionist is using it
create or replace function public.on_phone() returns boolean
language sql stable set search_path = public as $$ select nullif(current_setting('gg.phone', true), '') is not null $$;
create or replace function public.phone_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(current_setting('gg.phone', true), '')::uuid, case when is_gym_phone() then auth.uid() end)
$$;

create or replace function public.gg_pre_request() returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; a uuid; c jsonb;
begin
  u := auth.uid();
  if u is null then return; end if;
  select x.staff_id into a from phone_unlocks x
    join staff p on p.id = x.phone_id and p.active and p.role::text = 'phone'
    join staff s on s.id = x.staff_id and s.active and s.role::text = 'front_desk' and s.gym_id = p.gym_id
   where x.phone_id = u and x.until > now() and x.session = jwt_session();
  if a is null then return; end if;
  c := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  perform set_config('gg.phone', u::text, true);
  perform set_config('request.jwt.claims', (c || jsonb_build_object('sub', a))::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
exception when others then return;             -- never stop the app: without this step the phone just stays locked
end $$;
grant execute on function public.gg_pre_request() to public;

-- ---------- PINs (administrator; managers for their receptionists) ----------
create or replace function public.phone_pin_hash(p_salt text, p_pin text) returns text
language sql immutable set search_path = public as $$ select encode(sha256(convert_to(p_salt || ':' || p_pin, 'UTF8')), 'hex') $$;

create or replace function public.phone_pin_set(p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare s staff; v text := gen_random_uuid()::text;
begin
  select * into s from staff where id = p_staff;
  if on_phone() or s.id is null or not manages_staff(p_staff) then raise exception 'Only the administrator or a manager can set this PIN' using errcode = '42501'; end if;
  if s.role::text <> 'front_desk' then raise exception 'Gym phone PINs are for receptionists'; end if;
  delete from phone_unlocks where staff_id = p_staff;                 -- a new PIN ends any use with the old one
  if coalesce(p_pin, '') = '' then delete from staff_phone_pins where staff_id = p_staff; return; end if;
  if p_pin !~ '^[0-9]{4}$' then raise exception 'The PIN must be 4 numbers'; end if;
  if p_pin ~ '^(.)\1\1\1$' or p_pin in ('1234', '4321', '0123') then raise exception 'That PIN is too easy to guess. Choose another'; end if;
  insert into staff_phone_pins (staff_id, salt, hash) values (p_staff, v, phone_pin_hash(v, p_pin))
    on conflict (staff_id) do update set salt = excluded.salt, hash = excluded.hash, fails = 0, locked_until = null;
end $$;
create or replace function public.phone_pin_info(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not manages_staff(p_staff) then return null; end if;
  return coalesce((select jsonb_build_object('set', true, 'last_used', last_used) from staff_phone_pins where staff_id = p_staff), '{"set": false}'::jsonb);
end $$;

-- ---------- On the phone ----------
create or replace function public.phone_desk_open(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff s where s.id = p_staff and s.active and s.role::text = 'front_desk' and (s.training_access or section_open(s.gym_id, s.section)))
$$;
create or replace function public.phone_people() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if phone_id() is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'section', s.section,
        'ok', x.staff_id is not null and not coalesce(pr.is_on, false), 'why', case when coalesce(pr.is_on, false) then 'In a training account' when x.staff_id is null then 'No PIN yet' end) order by s.full_name)
      from staff s left join staff_phone_pins x on x.staff_id = s.id left join practice_accounts pr on pr.staff_id = s.id
     where s.gym_id = my_gym_id() and phone_desk_open(s.id)), '[]'::jsonb);
end $$;
insert into public.notification_kinds (kind, default_roles, personal) values ('phone_pin', '{owner}', false) on conflict (kind) do nothing;

create or replace function public.phone_unlock(p_staff uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ph uuid := phone_id(); g uuid; s staff; x staff_phone_pins;
begin
  if ph is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select gym_id into g from staff where id = ph;
  select * into s from staff where id = p_staff and gym_id = g and active and role::text = 'front_desk';
  select * into x from staff_phone_pins where staff_id = p_staff for update;
  if s.id is null or x.staff_id is null then return jsonb_build_object('ok', false, 'msg', 'No PIN is set for this name. Ask the administrator.'); end if;
  if exists (select 1 from practice_accounts where staff_id = s.id and is_on) then return jsonb_build_object('ok', false, 'msg', 'This name is in a training account.'); end if;
  if not phone_desk_open(s.id) then return jsonb_build_object('ok', false, 'msg', 'This section is closed now.'); end if;
  if x.locked_until > now() then return jsonb_build_object('ok', false, 'msg', 'Too many wrong PINs. Try again after ' || greatest(1, ceil(extract(epoch from x.locked_until - now()) / 60))::int || ' min.'); end if;
  if x.hash <> phone_pin_hash(x.salt, coalesce(p_pin, '')) then
    if x.fails >= 4 then
      update staff_phone_pins set fails = 0, locked_until = now() + interval '15 minutes' where staff_id = s.id;
      perform notify(g, 'phone_pin', 'Wrong PIN on the gym phone', format('5 wrong PINs for %s. That name is blocked on the phone for 15 minutes.', s.full_name), 'staff', 'phonepin:' || s.id || ':' || extract(epoch from now())::bigint, null, null, true);
      return jsonb_build_object('ok', false, 'msg', 'Too many wrong PINs. Try again after 15 min.');
    end if;
    update staff_phone_pins set fails = fails + 1 where staff_id = s.id;
    return jsonb_build_object('ok', false, 'msg', 'Wrong PIN. ' || (4 - x.fails) || case when x.fails = 3 then ' try left.' else ' tries left.' end);
  end if;
  update staff_phone_pins set fails = 0, locked_until = null, last_used = now() where staff_id = s.id;
  insert into phone_unlocks values (ph, s.id, jwt_session(), now() + interval '8 minutes')
    on conflict (phone_id) do update set staff_id = excluded.staff_id, session = excluded.session, until = excluded.until;
  return jsonb_build_object('ok', true, 'id', s.id, 'name', s.full_name, 'section', s.section);
end $$;
-- still in use: 8 more minutes, while her section is open
create or replace function public.phone_touch() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not on_phone() then return false; end if;
  if not phone_desk_open(auth.uid()) then delete from phone_unlocks where phone_id = phone_id(); return false; end if;
  update phone_unlocks u set until = now() + interval '8 minutes' where u.phone_id = phone_id();
  return true;
end $$;
create or replace function public.phone_lock() returns void
language plpgsql security definer set search_path = public as $$
declare ph uuid := phone_id();
begin
  delete from phone_unlocks u where u.phone_id = ph;
end $$;

-- photos and receipts are checked by Storage, which only knows the phone's own login
create or replace function public.phone_unlocked() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from phone_unlocks x join staff p on p.id = x.phone_id and p.active and p.role::text = 'phone'
                  where x.phone_id = auth.uid() and x.until > now() and x.session = jwt_session())
$$;
drop policy if exists "gym phone photos read" on storage.objects;  drop policy if exists "gym phone photos add" on storage.objects;
create policy "gym phone photos read" on storage.objects for select to authenticated
  using (bucket_id in ('paper-forms', 'member-proofs', 'shop-photos') and (storage.foldername(name))[1] = my_gym_id()::text and phone_unlocked());
create policy "gym phone photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = my_gym_id()::text and phone_unlocked());

revoke all on function public.jwt_session(), public.on_phone(), public.phone_id(), public.phone_pin_hash(text, text), public.phone_desk_open(uuid), public.phone_unlocked(),
  public.phone_pin_set(uuid, text), public.phone_pin_info(uuid), public.phone_people(), public.phone_unlock(uuid, text), public.phone_touch(), public.phone_lock() from public, anon;
grant execute on function public.jwt_session(), public.on_phone(), public.phone_id(), public.phone_unlocked(),
  public.phone_pin_set(uuid, text), public.phone_pin_info(uuid), public.phone_people(), public.phone_unlock(uuid, text), public.phone_touch(), public.phone_lock() to authenticated;
revoke all on function public.phone_pin_hash(text, text), public.phone_desk_open(uuid) from authenticated;
grant execute on function public.on_phone() to public;         -- triggers ask this for everybody

-- ---------- What stays off on the phone ----------
create or replace function public.phone_off() returns trigger
language plpgsql set search_path = public as $$
declare d numeric; o jsonb; n jsonb; k text;
begin
  if not on_phone() then return coalesce(new, old); end if;
  if tg_table_name in ('subscriptions', 'sales') and tg_op = 'INSERT' then
    d := coalesce(new.discount, 0);
    if d not in (0, 100, 200, 300) then raise exception 'On the gym phone a discount can only be Rs 100, 200 or 300. For another amount, use your own login.'; end if;
    return new;
  end if;
  if tg_table_name in ('subscriptions', 'sales', 'payments') and tg_op = 'UPDATE' then
    o := to_jsonb(old); n := to_jsonb(new);
    foreach k in array array['amount', 'price', 'admission_fee', 'discount', 'method', 'paid_at', 'sold_at', 'start_date', 'end_date', 'cancelled', 'received_by'] loop
      if o->k is distinct from n->k then raise exception 'Fees and receipts can''t be changed on the gym phone. Use your own login.'; end if;
    end loop;
    return new;
  end if;
  raise exception '%', case tg_table_name when 'expenses' then 'Expenses can''t be added on the gym phone. Use your own login.' when 'shift_closings' then 'Close your day from your own login.'
    when 'fee_due_hidden' then 'Fees Due can''t be changed on the gym phone. Use your own login.'
    when 'fee_edits' then 'Fees and receipts can''t be changed on the gym phone. Use your own login.' when 'payment_cancels' then 'Payments can''t be cancelled on the gym phone. Use your own login.'
    else 'This can''t be done on the gym phone. Use your own login.' end;
end $$;
do $$
declare r record;
begin
  for r in select * from (values ('subscriptions', 'insert or update or delete'), ('sales', 'insert or update or delete'), ('payments', 'update or delete'), ('expenses', 'insert or update or delete'),
      ('shift_closings', 'insert or update'), ('fee_edits', 'insert'), ('payment_cancels', 'insert or update'), ('fee_due_hidden', 'insert or delete'), ('staff_leave', 'insert or update or delete'), ('staff_attendance', 'insert or update or delete')) v(t, ops) loop
    execute format('drop trigger if exists zz_phone_off on public.%I', r.t);
    execute format('create trigger zz_phone_off before %s on public.%I for each row execute function public.phone_off()', r.ops, r.t);
  end loop;
end $$;

create or replace function pg_temp.swap(p_fn text, p_old text, p_new text, p_done text) returns void language plpgsql as $$
declare d text; o oid;
begin
  select oid into o from pg_proc where proname = p_fn and pronamespace = 'public'::regnamespace;
  if o is null then raise exception '% is missing: run the earlier files first', p_fn; end if;
  d := pg_get_functiondef(o);
  if position(p_done in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '% is not the version this file expects', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$ begin
  perform pg_temp.swap('shop_sell', '    if pr <> op then changed', '    if pr <> op and on_phone() then raise exception ''Shop prices can''''t be changed on the gym phone. Use your own login.''; end if;
    if pr <> op then changed', 'on_phone()');
  perform pg_temp.swap('locker_take_rent2', '  select * into recv from staff', '  if on_phone() and list > 0 and p_amount <> list then raise exception ''The locker fee can''''t be changed on the gym phone. Use your own login.''; end if;
  select * into recv from staff', 'on_phone()');
  -- private one-to-one chats stay private; All staff still works
  perform pg_temp.swap('staff_room_ok', '  if p_room !~', '  if on_phone() then return false; end if;
  if p_room !~', 'on_phone()');
  perform pg_temp.swap('staff_rooms', 'and s.active and s.id <> me)', 'and s.active and s.id <> me and not on_phone())', 'on_phone()');
  -- the phone keeps its own notifications
  perform pg_temp.swap('push_subscribe', '  if auth.uid() is null', '  if on_phone() then return; end if;
  if auth.uid() is null', 'on_phone()');
  -- the phone's own screen keeps working while it is in use
  perform pg_temp.swap('phone_sees', 'select is_gym_phone() and', 'select (is_gym_phone() or on_phone()) and', 'on_phone()');
  perform pg_temp.swap('phone_home', 'if not is_gym_phone()', 'if phone_id() is null', 'phone_id()');
  perform pg_temp.swap('phone_find', 'if not is_gym_phone()', 'if phone_id() is null', 'phone_id()');
end $$;

-- Switch it on
alter role authenticator set pgrst.db_pre_request = 'public.gg_pre_request';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
select 'Done. Next: Staff > Logins > a receptionist > Manage > Gym phone PIN.' as result;


-- ===== 106_sync_now_phone.sql =====
-- =====================================================================
-- 106: "Sync now" goes to the gym phone when the laptop is off.
--   Laptop on: as before. Laptop off: the phone reads the machine at once, sends the punches, then goes back to waiting.
--   Laptop went off a moment ago: the app waits a minute for it, then asks the phone.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (104 first.) Safe to run again.
-- =====================================================================
do $$ begin
  if to_regprocedure('public.bio_backup_go(uuid)') is null then raise exception 'Run 104_gym_phone.sql first'; end if;
end $$;

-- p_late: asked again after a minute, because the laptop didn't answer
create or replace function public.bio_sync_ask(p_late boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); lap timestamptz; ph timestamptz; dest text; asked timestamptz;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  select max(last_poll) filter (where not is_backup), max(last_poll) filter (where is_backup), max(sync_req) filter (where not is_backup)
    into lap, ph, asked from bio_devices where gym_id = g;
  -- both programs check in all the time (laptop every 15 seconds, phone every 30); a sync in progress can take a minute
  dest := case when lap > now() - interval '90 seconds' and not (coalesce(p_late, false) and lap < asked) then 'laptop'
               when ph > now() - interval '3 minutes' then 'phone' else 'none' end;
  update bio_devices set sync_req = now(), sync_req_by = auth.uid()
   where gym_id = g and is_backup = (dest = 'phone') and not (coalesce(p_late, false) and dest <> 'phone');
  return jsonb_build_object('to', dest, 'at', now(), 'laptop', lap, 'phone', ph);
end $$;
revoke all on function public.bio_sync_ask(boolean) from public, anon;
grant execute on function public.bio_sync_ask(boolean) to authenticated;

create or replace function public.bio_poll(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices; go boolean; want boolean;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not connected (Settings > Biometric)'; end if;
  update bio_devices set last_poll = now() where id = dev.id;
  want := dev.sync_req is not null and (dev.sync_done is null or dev.sync_req > dev.sync_done);
  if dev.is_backup then want := want and dev.sync_req > now() - interval '5 minutes'; end if;      -- an old request is not acted on later
  go := not dev.is_backup or want or bio_backup_go(dev.gym_id);
  return jsonb_build_object('sync', want, 'backup', dev.is_backup, 'go', go);
end $$;
revoke all on function public.bio_poll(text) from public;
grant execute on function public.bio_poll(text) to anon, authenticated;

notify pgrst, 'reload schema';
select 'Done. Sync now uses the gym phone when the laptop is off.' as result;


-- ===== 107_sync_alerts_phone.sql =====
-- =====================================================================
-- 107: The attendance alerts now say what the gym phone is doing.
--   • Laptop off, phone syncing      -> "Laptop is off. Gym phone is syncing"
--   • Laptop off, phone off too      -> "Laptop and gym phone are both off"
--   • Phone on but no machine        -> "Fingerprint machine is not connecting"
--   • The phone takes over or stops while the laptop is off -> a new alert (at most one every 20 minutes)
--   • Laptop back                    -> "Laptop is syncing again"
--   As before: checked every 5 minutes on the server, only in the gym's timings, first alert after about 15 minutes,
--   a reminder every 3 hours. Without a gym phone set up, the alerts are the same as in 100.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (104 first.) Safe to run again.
-- =====================================================================
do $$ begin
  if to_regprocedure('public.bio_backup_watch(uuid)') is null then raise exception 'Run 104_gym_phone.sql first'; end if;
end $$;
alter table public.bio_devices add column if not exists fault_cover text;      -- what the phone was doing when people were last told

create or replace function public.bio_time(p_gym uuid, p_at timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select case when p_at is null then 'never' when (p_at at time zone z)::date = (now() at time zone z)::date then to_char(p_at at time zone z, 'FMHH12:MI AM') else to_char(p_at at time zone z, 'FMDD Mon, FMHH12:MI AM') end
    from (select coalesce((select timezone from gyms where id = p_gym), 'Asia/Karachi') z) t
$$;
revoke all on function public.bio_time(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.bio_watch(p_gym uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d bio_devices; b bio_devices; gents boolean; ladies boolean; sec text; f text; cov text; ttl text; msg text; since text; n int := 0;
begin
  for d in select * from bio_devices where (p_gym is null or gym_id = p_gym) and last_seen is not null and not is_backup order by created_at for update skip locked loop
    -- an old key nobody uses any more, while another laptop is working
    if d.last_seen < now() - interval '2 days'
       and exists (select 1 from bio_devices o where o.gym_id = d.gym_id and o.id <> d.id and not o.is_backup and o.last_seen > d.last_seen) then continue; end if;

    gents := section_open_since(d.gym_id, 'gents', 10); ladies := section_open_since(d.gym_id, 'ladies', 10);
    if not gents and not ladies then          -- closed: the laptop may be switched off; start fresh next time
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null, fault_cover = null where id = d.id;
      end if;
      continue;
    end if;
    sec := case when gents and ladies then null when gents then 'gents' else 'ladies' end;

    if d.last_seen > now() - interval '12 minutes' then
      if d.fault_told is not null then
        perform notify(d.gym_id, 'bio_down', 'Laptop is syncing again', 'Attendance is coming in through the laptop. Punches made in between have been collected from the machine.',
          'biometric', 'bioup:' || d.id || ':' || extract(epoch from d.fault_told)::bigint, null, sec, true);
        n := n + 1;
      end if;
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null, fault_cover = null where id = d.id;
      end if;
      continue;
    end if;

    f := case when d.last_poll > now() - interval '5 minutes' then 'machine' else 'laptop' end;
    if d.fault is distinct from f then          -- just noticed, or the cause changed: wait for the next check
      update bio_devices set fault = f, fault_since = now() where id = d.id;
      continue;
    end if;
    if d.fault_since > now() - interval '4 minutes' then continue; end if;
    if d.fault_told > now() - interval '20 minutes' then continue; end if;          -- never more often than this

    -- the gym phone: 'phone' it is syncing, 'stuck' it is on but can't reach the machine, 'off' not answering, 'no' not set up
    b := null;
    select * into b from bio_devices where gym_id = d.gym_id and is_backup order by created_at desc limit 1;
    cov := case when b.id is null then 'no'
                when b.last_seen > now() - (case when d.fault_cover = 'phone' then interval '20 minutes' else interval '12 minutes' end) then 'phone'
                when b.last_poll > now() - interval '6 minutes' then 'stuck' else 'off' end;

    -- same trouble, same section on duty: remind every 3 hours. When the other section starts, its receptionist is told too.
    if d.fault_told >= d.fault_since and d.fault_told > now() - interval '3 hours' and d.fault_sec is not distinct from coalesce(sec, 'both')
       and coalesce(d.fault_cover, cov) = cov then continue; end if;

    since := bio_time(d.gym_id, greatest(d.last_seen, b.last_seen));
    if cov = 'phone' then
      ttl := case f when 'machine' then 'Laptop can’t reach the machine. Gym phone is syncing' else 'Laptop is off. Gym phone is syncing' end;
      msg := format('Attendance is still coming in through the gym phone. Last sync: %s. %s Expired members are switched off only when the laptop is back.', since,
                    case f when 'machine' then 'Check the laptop’s Wi-Fi.' else 'The laptop is off, asleep or has no internet.' end);
    elsif cov = 'off' and f = 'laptop' then
      ttl := 'Laptop and gym phone are both off';
      msg := format('No attendance is coming in. Last sync: %s. Turn on the laptop, or open Termux on the gym phone. Punches stay on the machine and arrive later.', since);
    elsif cov = 'off' then
      ttl := 'Fingerprint machine is not connecting';
      msg := format('The laptop is on but can’t reach the machine, and the gym phone is off. Last sync: %s. Check the machine’s power and network. If it is off, check members in by hand.', since);
    elsif cov = 'stuck' then
      ttl := 'Fingerprint machine is not connecting';
      msg := format('%s Last sync: %s. Check the machine’s power and network, and that the phone is on the gym Wi-Fi. If the machine is off, check members in by hand.',
                    case f when 'machine' then 'The laptop and the gym phone are on, but neither can reach the machine.' else 'The laptop is off, and the gym phone is on but can’t reach the machine.' end, since);
    elsif f = 'machine' then
      ttl := 'Fingerprint machine is not connecting';
      msg := format('The laptop is on but can’t reach the machine. Last sync: %s. Check the machine’s power and network. If it is off, check members in by hand.', since);
    else
      ttl := 'Gym laptop is not sending attendance';
      msg := format('Last sync: %s. Check that the laptop is on, awake and has internet. Punches stay on the machine and arrive when it is back.', since);
    end if;
    perform notify(d.gym_id, 'bio_down', ttl, msg, 'biometric', 'biodown:' || d.id || ':' || extract(epoch from now())::bigint, null, sec, true);
    update bio_devices set fault_told = now(), fault_sec = coalesce(sec, 'both'), fault_cover = cov where id = d.id;
    n := n + 1;
  end loop;
  n := n + bio_backup_watch(p_gym);
  return n;
end $$;
revoke all on function public.bio_watch(uuid) from public, anon, authenticated;

-- The phone alone has stopped (the laptop is working): once a day. With the laptop off too, the alert above says it.
create or replace function public.bio_backup_watch(p_gym uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d bio_devices; n int := 0;
begin
  for d in select * from bio_devices where is_backup and (p_gym is null or gym_id = p_gym) for update skip locked loop
    if d.last_poll > now() - interval '1 hour' then
      if d.fault_told is not null then update bio_devices set fault_told = null where id = d.id; end if;
      continue;
    end if;
    if d.fault_told > now() - interval '1 day' or bio_backup_go(d.gym_id)
       or not (section_open_since(d.gym_id, 'gents', 10) or section_open_since(d.gym_id, 'ladies', 10)) then continue; end if;
    perform notify(d.gym_id, 'bio_down', 'Gym phone is off (backup sync)', format('The laptop is working, so attendance is fine. Last heard from the phone: %s. Check it is on and has internet, then open Termux on it once.', bio_time(d.gym_id, d.last_poll)),
      'biometric', 'biobackup:' || d.id || ':' || extract(epoch from now())::bigint, null, null, true);
    update bio_devices set fault_told = now() where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_backup_watch(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
select 'Done. The alerts now include the gym phone.' as result;


-- ===== 108_staff_in_alert.sql =====
-- =====================================================================
-- 108: A notification when a staff member checks in (fingerprint, QR or by hand).
--   • On time, early, or not on the roster today -> "Ahmed Ali checked in". Late -> "Staff arrived late", as before. Never both.
--   • The administrator gets it. Settings -> Notifications -> Staff checked in: choose others, or switch it off.
--   • Punches that reach the app more than 3 hours later (laptop and phone were off) give no alert.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================
insert into public.notification_kinds (kind, default_roles, personal) values ('staff_in', '{owner}', false) on conflict (kind) do nothing;

create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; sh record; grace int; start_at timestamptz; who text; how text;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  if new.check_in < now() - interval '3 hours' then return new; end if;     -- old punches arriving late: no alert
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  who := (select full_name from staff where id = new.staff_id);
  select * into sh from staff_shift_on(new.staff_id, new.work_date);
  if sh.start_time is not null then
    grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
    start_at := (new.work_date + sh.start_time) at time zone tz;
    if new.check_in > start_at + make_interval(mins => grace) then
      perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
        format('%s · in at %s (shift %s)', who, to_char(new.check_in at time zone tz, 'HH12:MI am'), to_char(sh.start_time, 'HH12:MI am')),
        'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
      return new;
    end if;
  end if;
  how := case new.source::text when 'device' then ' by fingerprint' when 'qr' then ' with the QR code' else '' end;
  perform notify(new.gym_id, 'staff_in', who || ' checked in',
    format('In at %s%s. %s', to_char(new.check_in at time zone tz, 'FMHH12:MI AM'), how,
           case when sh.start_time is null then 'No shift on the roster today.' else 'Shift starts at ' || to_char(sh.start_time, 'FMHH12:MI AM') || '.' end),
    'staff', 'in:' || new.staff_id || ':' || new.work_date, null, null, true);
  return new;
end $$;

notify pgrst, 'reload schema';
select 'Done. You now get a notification when staff check in.' as result;


-- ===== 109_plus_three_months.sql =====
-- =====================================================================
-- 109: Giants Plus: a lower price for 3 months
-- Settings > Giants Plus gets "Price for 3 months". It is used in the members app, in the request
-- and when reception adds Giants Plus. 6 and 12 months count as 2 and 4 times the 3-month price.
-- Empty = 3 months cost 3 times the monthly price, as before.
-- The first run sets Rs 3,999 where the monthly price is Rs 1,500; after that, change it in Settings.
-- (Run 095 first; safe to run again. If you ever run 048, 095 or 101 again, run this one after.)
-- =====================================================================

-- what a number of months costs
create or replace function public.plus_cost(p_price numeric, p_price3 numeric, p_months integer) returns numeric
language sql immutable set search_path = public as $$
  select case when coalesce(p_price3, 0) > 0 and p_months >= 3 then (p_months / 3) * p_price3 + (p_months % 3) * p_price else p_price * p_months end
$$;
revoke all on function public.plus_cost(numeric, numeric, integer) from public, anon, authenticated;

do $$
declare d text; f text; n int := 0;
begin
  -- 1. the status shows the price (this part is called plus_state_gym once 101 has been run)
  foreach f in array array['plus_state_gym', 'plus_state'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = f and p.pronamespace = 'public'::regnamespace;
    if d is null then continue; end if;
    if d like '%''price_3''%' then n := 1; exit; end if;
    if d like '%''price'', coalesce((cfg.c->>''price'')::numeric, 0),%' then
      execute replace(d, '''price'', coalesce((cfg.c->>''price'')::numeric, 0),',
        '''price'', coalesce((cfg.c->>''price'')::numeric, 0), ''price_3'', nullif((cfg.c->>''price_3'')::numeric, 0),');
      n := 1; exit;
    end if;
  end loop;
  if n = 0 then raise exception 'Run 095_launch_and_app_usage.sql first'; end if;

  -- 2. saving the settings (a page opened before the update keeps the saved price)
  d := pg_get_functiondef('public.plus_settings(jsonb)'::regprocedure);
  if d not like '%price_3%' then
    if d not like '%  perform ug::date, ul::date;%' then raise exception 'Run 095_launch_and_app_usage.sql first'; end if;
    execute replace(d, '  perform ug::date, ul::date;', '  perform ug::date, ul::date;
  v := v || jsonb_build_object(''price_3'', nullif(round(case when p ? ''price_3'' then nullif(p->>''price_3'', '''')::numeric else (select (plus->>''price_3'')::numeric from gyms where id = g) end), 0));
  if (v->>''price_3'')::numeric < 0 then raise exception ''The price can''''t be below zero''; end if;
  if p ? ''price_3'' and (v->>''price_3'')::numeric > 3 * (v->>''price'')::numeric then raise exception ''The 3-month price is more than 3 single months''; end if;');
  end if;

  -- 3. the amount on a member's request
  d := pg_get_functiondef('public.member_request(text,uuid,text,text,text,text,integer)'::regprocedure);
  if d not like '%plus_cost(%' then
    if d not like '%(s->>''price'')::numeric * p_months%' then raise exception 'Run 048_member_plus.sql first'; end if;
    execute replace(d, '(s->>''price'')::numeric * p_months', 'plus_cost((s->>''price'')::numeric, (s->>''price_3'')::numeric, p_months)');
  end if;
end $$;

-- first run only: Rs 3,999
update public.gyms set plus = plus || '{"price_3": 3999}'::jsonb
 where plus is not null and not (plus ? 'price_3') and (plus->>'price')::numeric = 1500;

notify pgrst, 'reload schema';
select case when exists (select 1 from public.gyms where (plus->>'price_3')::numeric > 0)
  then 'Done. 3 months of Giants Plus now cost Rs ' || (select max((plus->>'price_3')::numeric) from public.gyms) || '.'
  else 'Done. Set the 3-month price in Settings > Giants Plus.' end as result;


-- ===== 110_plus_trial_and_accounts.sql =====
-- =====================================================================
-- 110: Giants Plus: 7-day free trial of the workout log, and its own payment accounts
-- A gym member without Giants Plus can try the workout log and best lifts free for 7 days, once.
--   • The member starts it in the app; there is no payment and it stops by itself. What they logged stays saved.
--   • Only the workout log is free. Everything else in Giants Plus stays as it is.
--   • One reminder the day before it ends.
--   • The administrator turns it on or off for gents and ladies, and sees the totals (no names), in Settings > Giants Plus.
-- It does nothing for a section while the launch offer is free for it, for online clients, or for anyone who has paid before.
-- The first run turns it on for gents and ladies where Giants Plus has a price.
-- Payments: Giants Plus has its own JazzCash, Easypaisa and bank account. Only the administrator can change them
-- (Settings > Giants Plus); members see them when they pay, and staff see them when they add Giants Plus.
-- (Run 102 first; safe to run again. If you ever run 101 or 102 again, run this one after.)
-- =====================================================================

create table if not exists public.plus_trials (
  member_id  uuid primary key references public.members(id) on delete cascade,    -- one per member, ever
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  started    date not null,
  ends       date not null,
  created_at timestamptz not null default now()
);
create index if not exists plus_trials_gym_idx on public.plus_trials (gym_id, ends);
alter table public.plus_trials enable row level security;          -- no policies: only the functions below
revoke all on public.plus_trials from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'gyms' and column_name = 'plus_trial') then
    alter table public.gyms add column plus_trial jsonb not null default '{}'::jsonb;
    update public.gyms set plus_trial = '{"gents": true, "ladies": true}'::jsonb where coalesce((plus->>'price')::numeric, 0) > 0;
  end if;
end $$;

-- ---------- where a member stands: {can} or {on, start, ends, left} or {ended, start, ends}; null = nothing to show ----------
create or replace function public.plus_trial_info(p_member uuid, s jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; t plus_trials; d date;
begin
  if s is null or s->>'blocked' is not null or not coalesce((s->>'lifts')::boolean, false)
     or coalesce((s->>'on')::boolean, false) or coalesce((s->>'off')::boolean, false) then return null; end if;
  select * into m from members where id = p_member;
  if not found or coalesce(m.is_online, false) or coalesce(m.is_self, false) then return null; end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  select * into t from plus_trials where member_id = m.id;
  if found then
    return jsonb_build_object('start', t.started, 'ends', t.ends, 'on', d <= t.ends, 'ended', d > t.ends, 'left', greatest(0, t.ends - d));
  end if;
  if exists (select 1 from member_plus where member_id = m.id)
     or not coalesce((select (plus_trial->>(m.section::text))::boolean from gyms where id = m.gym_id), false) then return null; end if;
  return jsonb_build_object('can', true);
end $$;
revoke all on function public.plus_trial_info(uuid, jsonb) from public, anon, authenticated;

-- the status now carries the trial (the rest is as in 102)
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select x.s || jsonb_build_object('home', exists (select 1 from members m join home_programs h on h.gym_id = m.gym_id where m.id = p_member and h.approved and (h.audience = 'all' or m.section = 'ladies')),
                                   'trial', plus_trial_info(p_member, x.s))
  from (select coalesce(online_state(p_member), plus_state_gym(p_member)) s) x where x.s is not null
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

-- the trial opens the workout log and nothing else
create or replace function public.plus_allows(p_member uuid, p_benefit text) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce(s->'no' ? p_benefit, false)
     and (not coalesce((s->>p_benefit)::boolean, false) or (s->>'on')::boolean or (p_benefit = 'lifts' and coalesce((s->'trial'->>'on')::boolean, false)))
  from (select plus_state(p_member) s) x
$$;
revoke all on function public.plus_allows(uuid, text) from public, anon, authenticated;

-- ---------- members app ----------
create or replace function public.member_trial_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; d date;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not coalesce((plus_state(m.id)->'trial'->>'can')::boolean, false) then raise exception 'The free trial is not available on your account'; end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  insert into plus_trials (member_id, gym_id, started, ends) values (m.id, m.gym_id, d, d + 7) on conflict (member_id) do nothing;
  return plus_state(m.id)->'trial';
end $$;
revoke all on function public.member_trial_start() from public, anon;
grant execute on function public.member_trial_start() to authenticated;

-- what the member did in the trial (their own numbers only)
create or replace function public.member_trial_recap() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; t plus_trials;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  select * into t from plus_trials where member_id = m.id;
  if not found then return null; end if;
  return (
    with l as (select w.*, e.name, coalesce(n.load_type, e.load_type, ex_default_load(e.equipment, e.category)) as load
                 from workout_logs w join exercises e on e.id = w.exercise_id left join exercise_notes n on n.exercise_id = e.id and n.gym_id = m.gym_id
                where w.member_id = m.id and w.logged_on between t.started - 7 and t.ends),
         d as (select exercise_id, name, load, logged_on, max(case load when 'plate' then plate when 'kg' then weight_kg when 'time' then minutes else reps end) as top
                 from l group by 1, 2, 3, 4),
         p as (select *, max(top) over (partition by exercise_id order by logged_on rows between unbounded preceding and 1 preceding) as prev from d where top is not null),
         x as (select exercise_id, name, load, count(*) as n, max(top) as best, (array_agg(top order by logged_on))[1] as first,
                      to_jsonb((array_agg(top order by logged_on desc))[1:5]) as tops from p group by 1, 2, 3)
    select jsonb_build_object('workouts', (select count(distinct logged_on) from l), 'sets', (select count(*) from l),
      'bests', (select count(*) from p where top > prev),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'load', load, 'first', first, 'best', best, 'tops', tops)), '[]'::jsonb)
                 from (select * from x order by best / nullif(first, 0) desc nulls last, n desc, name limit 3) y)));
end $$;
revoke all on function public.member_trial_recap() from public, anon;
grant execute on function public.member_trial_recap() to authenticated;

-- ---------- one reminder, the day before it ends ----------
create or replace function public.plus_trial_notify() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select t.member_id, (select count(*) from workout_logs w where w.member_id = t.member_id and w.logged_on >= t.started - 7) as sets
      from plus_trials t join members m on m.id = t.member_id join gyms g on g.id = t.gym_id
     where m.active and m.app_login and m.user_id is not null
       and t.ends - (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date = 1
       and extract(hour from now() at time zone coalesce(g.timezone, 'Asia/Karachi')) between 10 and 19
  loop
    if not coalesce((plus_state(r.member_id)->'trial'->>'on')::boolean, false) then continue; end if;      -- bought Giants Plus, or it was turned off
    perform member_notify(r.member_id, 'plus_trial', 'Your free trial ends tomorrow',
      case when r.sets > 0 then format('You logged %s set%s. See what you did, and keep going with %s.', r.sets, case when r.sets = 1 then '' else 's' end, coalesce(plus_state(r.member_id)->>'name', 'Giants Plus'))
           else 'You can still log your lifts today and tomorrow. Write down your first set in Training.' end, 'home', 'trial:' || r.member_id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.plus_trial_notify() from public, anon, authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-trial-due';
  perform cron.schedule('gg-trial-due', '17 * * * *', 'select public.plus_trial_notify()');
exception when others then
  raise notice 'The trial reminder could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

-- ---------- administrator only: the switch and the totals ----------
create or replace function public.plus_trial_set(p_gents boolean, p_ladies boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := jsonb_build_object('gents', coalesce(p_gents, false), 'ladies', coalesce(p_ladies, false));
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can change this' using errcode = '42501'; end if;
  update gyms set plus_trial = v where id = my_gym_id();
  return v;
end $$;
revoke all on function public.plus_trial_set(boolean, boolean) from public, anon;
grant execute on function public.plus_trial_set(boolean, boolean) to authenticated;

create or replace function public.plus_trial_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d date;
begin
  if g is null or not is_owner() then raise exception 'Only the administrator can see this' using errcode = '42501'; end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = g), 'Asia/Karachi'))::date;
  return jsonb_build_object('set', (select plus_trial from gyms where id = g),
    'rows', (select jsonb_object_agg(k, (
      select jsonb_build_object('started', count(*), 'running', count(*) filter (where t.ends >= d and not x.paid), 'logged', count(*) filter (where x.logged), 'paid', count(*) filter (where x.paid))
        from plus_trials t join members m on m.id = t.member_id
        cross join lateral (select exists (select 1 from workout_logs w where w.member_id = m.id and w.logged_on >= t.started - 7) as logged,
                                   exists (select 1 from member_plus p where p.member_id = m.id and p.amount > 0 and p.created_at >= t.created_at) as paid) x
       where t.gym_id = g and m.section::text = k and not coalesce(m.is_test, false) and not coalesce(m.is_self, false)))
      from unnest(array['gents', 'ladies']) k));
end $$;
revoke all on function public.plus_trial_stats() from public, anon;
grant execute on function public.plus_trial_stats() to authenticated;

-- ---------- where Giants Plus payments go ----------
-- {"jazzcash": {"title", "number"}, "easypaisa": {"title", "number"}, "bank_transfer": {"bank", "title", "number"}}
alter table public.gyms add column if not exists plus_pay jsonb not null default '{}'::jsonb;

-- the gym's members and staff read them
create or replace function public.plus_pay_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select g.plus_pay from gyms g
   where g.id = coalesce((select m.gym_id from members m where m.user_id = auth.uid() and m.active and m.app_login limit 1), my_gym_id())
$$;
revoke all on function public.plus_pay_info() from public, anon;
grant execute on function public.plus_pay_info() to authenticated;

create or replace function public.plus_pay_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := '{}'::jsonb; k text; n text; t text;
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can change the payment accounts' using errcode = '42501'; end if;
  foreach k in array array['jazzcash', 'easypaisa', 'bank_transfer'] loop
    n := upper(regexp_replace(coalesce(p->k->>'number', ''), '[^0-9A-Za-z]', '', 'g')); t := left(trim(coalesce(p->k->>'title', '')), 60);
    if n = '' and t = '' then continue; end if;
    if n = '' or t = '' then raise exception 'Write both the account name and the number, or leave both empty'; end if;
    if k <> 'bank_transfer' and n !~ '^03[0-9]{9}$' then raise exception 'The % number should be 11 digits, like 03001234567', case k when 'jazzcash' then 'JazzCash' else 'Easypaisa' end; end if;
    if k = 'bank_transfer' and (length(n) < 8 or length(n) > 30) then raise exception 'Check the bank account number or IBAN'; end if;
    v := v || jsonb_build_object(k, jsonb_build_object('title', t, 'number', n) || case when k = 'bank_transfer' then jsonb_build_object('bank', left(trim(coalesce(p->k->>'bank', '')), 60)) else '{}'::jsonb end);
  end loop;
  update gyms set plus_pay = v where id = my_gym_id();
  return v;
end $$;
revoke all on function public.plus_pay_set(jsonb) from public, anon;
grant execute on function public.plus_pay_set(jsonb) to authenticated;

notify pgrst, 'reload schema';
select 'Done. Members without Giants Plus can now try the workout log free for 7 days. Now add your Giants Plus accounts in Settings > Giants Plus.' as result;


-- ===== 111_space_used.sql =====
-- =====================================================================
-- 111: How much space the app uses (Settings > Space used, administrator only).
--   • Two sizes: the database (members, payments, attendance, logs) and the files (photos, videos, voice notes, scans).
--   • What takes the most room, and how fast it grows: one small line a day is kept in space_log.
--   • The administrator gets a notification when either one passes 80% and again at 95% of the plan's limit.
-- Limits are those of Supabase's plans: Free 500 MB database and 1 GB files, Pro 8 GB and 100 GB.
-- Only sizes are read, never anybody's data. Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================
create table if not exists public.space_log (day date primary key, db_bytes bigint not null, file_bytes bigint not null);
alter table public.space_log enable row level security;            -- no policies: only the functions below
revoke all on public.space_log from public, anon, authenticated;
alter table public.gyms add column if not exists space_plan text not null default 'free';
alter table public.gyms drop constraint if exists gyms_space_plan_chk;
alter table public.gyms add constraint gyms_space_plan_chk check (space_plan in ('free', 'pro'));

insert into public.notification_kinds (kind, default_roles, personal) values ('space_low', '{owner}', false) on conflict (kind) do nothing;

create or replace function public.space_files() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when o.metadata->>'size' ~ '^\d+$' then (o.metadata->>'size')::bigint end), 0)::bigint from storage.objects o
$$;
revoke all on function public.space_files() from public, anon, authenticated;

-- once a day: keep the sizes, and warn in good time
create or replace function public.space_check() returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Karachi')::date; db bigint := pg_database_size(current_database()); fl bigint := space_files(); g record; x record; lim bigint; pc int;
begin
  insert into space_log values (d, db, fl) on conflict (day) do update set db_bytes = excluded.db_bytes, file_bytes = excluded.file_bytes;
  for g in select id, space_plan from gyms loop
    for x in select * from (values ('db', 'Database', db), ('files', 'Photos, videos and files', fl)) v(k, label, bytes) loop
      lim := case when x.k = 'db' then case g.space_plan when 'pro' then 8192 else 500 end else case g.space_plan when 'pro' then 102400 else 1024 end end * 1048576::bigint;
      pc := floor(x.bytes * 100.0 / lim);
      continue when pc < 80;
      perform notify(g.id, 'space_low', case when pc >= 100 then 'Space is full: ' else 'Space is almost full: ' end || lower(x.label),
        format('%s%% of the space is used. Open Settings > Space used to see what takes the most.', pc),
        'settings', 'space:' || x.k || ':' || case when pc >= 95 then 95 else 80 end || ':' || to_char(d, 'YYYY-MM'), null, null, true);
    end loop;
  end loop;
end $$;
revoke all on function public.space_check() from public, anon, authenticated;

create or replace function public.space_usage() returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); d date := (now() at time zone 'Asia/Karachi')::date; db bigint; fl bigint;
begin
  if g is null or not is_owner() then raise exception 'Only the administrator can see this' using errcode = '42501'; end if;
  db := pg_database_size(current_database()); fl := space_files();
  insert into space_log values (d, db, fl) on conflict (day) do update set db_bytes = excluded.db_bytes, file_bytes = excluded.file_bytes;
  return jsonb_build_object('db', db, 'files', fl, 'plan', (select space_plan from gyms where id = g),
    'tables', (select jsonb_agg(jsonb_build_object('t', t, 'b', b) order by b desc) from (
      select c.relname::text as t, pg_total_relation_size(c.oid) as b from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p', 'm')) q),
    'buckets', (select coalesce(jsonb_agg(jsonb_build_object('k', k, 'n', n, 'b', b) order by b desc), '[]'::jsonb) from (
      select o.bucket_id as k, count(*) as n, coalesce(sum(case when o.metadata->>'size' ~ '^\d+$' then (o.metadata->>'size')::bigint end), 0)::bigint as b from storage.objects o group by 1) q),
    'log', (select jsonb_agg(jsonb_build_object('d', day, 'db', db_bytes, 'f', file_bytes) order by day) from space_log where day >= d - 90));
end $$;
revoke all on function public.space_usage() from public, anon;
grant execute on function public.space_usage() to authenticated;

create or replace function public.space_plan_set(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can change this' using errcode = '42501'; end if;
  if p_plan is null or p_plan not in ('free', 'pro') then raise exception 'Choose Free or Pro'; end if;
  update gyms set space_plan = p_plan where id = my_gym_id();
end $$;
revoke all on function public.space_plan_set(text) from public, anon;
grant execute on function public.space_plan_set(text) to authenticated;

do $cron$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-space';
  perform cron.schedule('gg-space', '23 4 * * *', 'select public.space_check()');
exception when others then
  raise notice 'The daily check could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';
select 'Done. Open Settings > Space used.' as result;


-- ===== 112_train_with_me.sql =====
-- 112: Train with me
--   • Exercise videos get a kind: "Learn it first" (the full lesson) or "Train with me" (the member does the set along with it).
--   • After the first set of an exercise the member can say how it was and where they felt it. The app gives a tip for the
--     next set. Only the member, their trainer, the managers and the administrator can see the answers. Reception can't.
--   • Form check: a member can send a short video of one set in the chat with their trainer (no sound, up to 40 seconds).
--     The same people who can open that chat can see it. The member's app removes these videos after 30 days to save space.
-- Run after 111. Safe to run more than once.

-- ---------- videos ----------
alter table public.member_videos add column if not exists kind text not null default 'lesson';
do $$ begin
  alter table public.member_videos add constraint member_videos_kind_chk check (kind in ('lesson', 'train'));
exception when duplicate_object then null; end $$;
do $$ declare d text; begin
  select pg_get_functiondef('public.member_videos_list()'::regprocedure) into d;
  if position('v.kind' in d) = 0 then
    if position('''language'', v.language' in d) = 0 then raise exception 'Run 042 and 048 first, then this file.'; end if;
    execute replace(d, '''language'', v.language', '''language'', v.language, ''kind'', v.kind');
  end if;
end $$;

-- ---------- how was that set? ----------
create table if not exists public.workout_feel (
  member_id   uuid not null references public.members(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  logged_on   date not null,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  feel        text not null check (feel in ('easy', 'right', 'hard')),
  felt        text check (felt is null or felt in ('target', 'other', 'unsure', 'pain')),
  place       text check (place is null or length(place) <= 60),
  created_at  timestamptz not null default now(),
  primary key (member_id, exercise_id, logged_on)
);
create index if not exists workout_feel_gym on public.workout_feel (gym_id, logged_on desc);
alter table public.workout_feel enable row level security;
revoke all on public.workout_feel from anon, authenticated;
grant select on public.workout_feel to authenticated;
grant all on public.workout_feel to service_role;
drop policy if exists wfeel_read on public.workout_feel;
create policy wfeel_read on public.workout_feel for select to authenticated
  using (gym_id = public.my_gym_id() and public.is_coach() and public.can_coach(member_id)
         -- only members this person can open, so the administrator's own private workout profile stays private
         and exists (select 1 from public.members m where m.id = member_id));

create or replace function public.member_feel_save(p_exercise uuid, p_day date, p_feel text, p_felt text default null, p_place text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; t date;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'lifts') then raise exception 'The workout log is part of Giants Plus' using errcode = '42501'; end if;
  t := (select (now() at time zone timezone)::date from gyms where id = m.gym_id);
  if p_day is null or p_day > t or p_day < t - 7 then raise exception 'You can log today or the last 7 days'; end if;
  if not exists (select 1 from exercises where id = p_exercise and (gym_id is null or gym_id = m.gym_id)) then raise exception 'Exercise not found'; end if;
  insert into workout_feel (member_id, exercise_id, logged_on, gym_id, feel, felt, place)
  values (m.id, p_exercise, p_day, m.gym_id, p_feel, p_felt, case when p_felt = 'other' then left(nullif(trim(p_place), ''), 60) end)
  on conflict (member_id, exercise_id, logged_on) do update set feel = excluded.feel, felt = excluded.felt, place = excluded.place, created_at = now();
end $$;
-- the member's own answers of the last 60 days
create or replace function public.member_feels() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('e', f.exercise_id, 'd', f.logged_on, 'feel', f.feel, 'felt', f.felt, 'place', f.place) order by f.logged_on desc), '[]'::jsonb)
    from workout_feel f join members m on m.id = f.member_id
   where m.user_id = auth.uid() and m.active and m.app_login and f.logged_on >= current_date - 60
$$;
revoke all on function public.member_feel_save(uuid, date, text, text, text), public.member_feels() from public, anon;
grant execute on function public.member_feel_save(uuid, date, text, text, text), public.member_feels() to authenticated;

-- ---------- form check: a short video in the chat with the trainer ----------
-- the same private place as the photos. The file's name ends in _023v.mp4: 23 seconds.
update storage.buckets set file_size_limit = greatest(coalesce(file_size_limit, 0), 15728640),
  allowed_mime_types = (select array_agg(distinct x) from unnest(allowed_mime_types || array['video/mp4', 'video/webm']) x) where id = 'chat-photos' and allowed_mime_types is not null;
do $$ declare d text; begin
  select pg_get_functiondef('public.chat_photo_see(text)'::regprocedure) into d;
  if position('v\.(mp4' in d) = 0 then
    if position('(\.jpg|' in d) = 0 then raise exception 'Run 103_chat_tools.sql first, then this file.'; end if;
    execute replace(d, '(\.jpg|', '(\.jpg|_[0-9]{3}v\.(mp4|webm)|');
  end if;
  select pg_get_functiondef('public.chat_words(text, text)'::regprocedure) into d;
  if position('🎥' in d) = 0 then
    if position('when p_photo ~ ''\.pdf$''' in d) = 0 then raise exception 'Run 103_chat_tools.sql first, then this file.'; end if;
    execute replace(d, 'when p_photo ~ ''\.pdf$''', 'when p_photo ~ ''v\.(mp4|webm)$'' then ''🎥 '' || coalesce(nullif(trim(p_body), ''''), ''Video'')
    when p_photo ~ ''\.pdf$''');
  end if;
end $$;
-- the app shows "Send to my trainer" only when this answers yes: this member has a trainer chat
create or replace function public.form_check_on() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', coalesce(my_chat_ok() and coach_has_plan(m.id), false), 'folder', m.gym_id::text || '/' || m.id::text)
    from members m where m.id = my_member_id()
$$;
revoke all on function public.form_check_on() from public, anon;
grant execute on function public.form_check_on() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".


-- ===== made-up plans, members, payments and shop items =====
do $$
declare g uuid; own uuid; pin text; r record; s uuid; p plans; wp uuid; ex record; d int; ali uuid;
begin
  select id into g from gyms limit 1;
  select id into own from staff where role = 'owner' limit 1;
  update push_config set function_url = '';
  update gyms set phone = null, whatsapp_community_url = null, address = 'TEST VERSION', admission_fee = 1000,
    gents_open = '06:00', gents_close = '23:00', ladies_open = '14:00', ladies_close = '18:00' where id = g;

  insert into staff (id, gym_id, full_name, role, section)
  values (pg_temp.make_login('desk@test.giantsgym.app', 'x'), g, 'Test Receptionist', 'front_desk', 'gents');
  pin := 'desk-' || encode(extensions.gen_random_bytes(5), 'hex');
  update auth.users set encrypted_password = extensions.crypt(pin, extensions.gen_salt('bf')) where email = 'desk@test.giantsgym.app';
  insert into test_logins values (2, 'Staff app: gents receptionist', 'desk@test.giantsgym.app', pin);

  insert into plans (gym_id, name, duration_days, duration_months, price, section, includes_pt)
  select g, x.n, x.m * 30, x.m, x.pr, sec.s::gym_section, false
    from (values ('Monthly', 1, 3000), ('3 Months', 3, 8000), ('6 Months', 6, 15000), ('12 Months', 12, 28000)) x(n, m, pr), (values ('gents'), ('ladies')) sec(s);

  -- name, section, phone, days since start, plan, share paid, has a login
  for r in select * from (values
      (1, 'Ali Test (active)',        'gents',  '03000000001',  10, '3 Months', 1.0, true),
      (2, 'Sara Test (ends soon)',    'ladies', '03000000002',  27, 'Monthly',  1.0, true),
      (3, 'Usman Test (expired)',     'gents',  '03000000003',  40, 'Monthly',  1.0, true),
      (4, 'Bilal Test (owes money)',  'gents',  '03000000004',   5, '6 Months', 0.5, false),
      (5, 'Hina Test',                'ladies', '03000000005',  12, '12 Months', 1.0, false),
      (6, 'Kamran Test',              'gents',  '03000000006',   2, 'Monthly',  1.0, false),
      (7, 'Zara Test (owes money)',   'ladies', '03000000007',   8, '3 Months', 0.25, false),
      (8, 'Hamza Test (expired)',     'gents',  '03000000008',  60, 'Monthly',  1.0, false)) v(i, n, sec, ph, ago, pl, paid, has_login)
  loop
    insert into members (gym_id, full_name, phone, section, gender, join_date, approved_at)
    values (g, r.n, r.ph, r.sec::gym_section, case r.sec when 'gents' then 'male' else 'female' end, current_date - r.ago - 60, now()) returning id into s;
    if r.i = 1 then ali := s; end if;
    if r.has_login then
      loop
        pin := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
        exit when pin !~ '^(\d)\1{5}$' and pin <> '123456' and pin >= '100000';
      end loop;
      update members set app_login = true, app_access = '{"workout": true, "diet": true, "health": true, "progress": true}', user_id = pg_temp.make_login('92' || substr(r.ph, 2) || '@member.giantsgym.app', 'gg#' || pin || '#member') where id = s;
      insert into test_logins values (2 + r.i, 'Member app: ' || r.n, r.ph, pin);
    end if;
    select * into p from plans where gym_id = g and section = r.sec::gym_section and name = r.pl;
    with sub as (
      insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, created_by)
      values (g, s, p.id, current_date - r.ago, (current_date - r.ago + make_interval(months => p.duration_months) - interval '1 day')::date, p.price, own) returning id)
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, paid_at)
    select g, s, sub.id, round(p.price * r.paid), 'cash', own, now() - make_interval(days => r.ago) from sub;
    insert into attendance (gym_id, member_id, checked_in_at, method)
    select g, s, now() - make_interval(days => k, hours => 2), 'manual' from generate_series(r.ago - least(r.ago, 25), r.ago, 2) k;
  end loop;

  -- Ali: an approved three-day plan with four weeks of sets, body measurements and some food
  insert into workout_plans (gym_id, member_id, name, status, active, goal, level, split, days_per_week, weeks, day_names, created_by, reviewed_by, reviewed_at)
  values (g, ali, 'Test muscle plan', 'approved', true, 'Muscle gain', 'Beginner', 'Push / Pull / Legs', 3, 8, '{Push,Pull,Legs}', own, own, now()) returning id into wp;
  for ex in select e.id, v.* from (values (1, 1, 'Barbell Bench Press', 40), (1, 2, 'Lateral Raise', 8), (1, 3, 'Triceps Pushdown', 20), (2, 1, 'Lat Pulldown', 45),
      (2, 2, 'Seated Cable Row', 40), (2, 3, 'Barbell Curl', 20), (3, 1, 'Leg Press', 80), (3, 2, 'Leg extension', 35), (3, 3, 'Standing calf raise', 40)) v(dn, so, nm, kg)
      join lateral (select id from exercises where name = v.nm order by gym_id nulls first limit 1) e on true
  loop
    insert into workout_plan_items (gym_id, plan_id, day_number, exercise_id, sets, reps, rest_seconds, sort_order) values (g, wp, ex.dn, ex.id, 3, '8-12', 90, ex.so);
    for d in 0..3 loop
      insert into workout_logs (gym_id, member_id, exercise_id, logged_on, set_number, reps, weight_kg)
      select g, ali, ex.id, current_date - 28 + d * 7 + ex.dn * 2 - 1, n, 11 - n, ex.kg + d * 2.5 from generate_series(1, 3) n;
    end loop;
  end loop;
  insert into measurements (gym_id, member_id, measured_on, weight_kg, height_cm, waist_cm)
  select g, ali, current_date - 28 + k * 7, 82 - k * 0.6, 175, 94 - k * 0.5 from generate_series(0, 4) k;
  insert into food_log (gym_id, member_id, day, meal, name, serving, qty, kcal, protein, carbs, fat)
  select g, ali, current_date - k, v.m, v.n, v.s, 1, v.kc, v.pr, v.cb, v.ft from generate_series(1, 5) k,
    (values ('breakfast', '2 eggs and roti', '1 plate', 340, 18, 32, 15), ('lunch', 'Chicken and rice', '1 plate', 560, 40, 62, 14), ('dinner', 'Daal and roti', '1 plate', 430, 19, 66, 9)) v(m, n, s, kc, pr, cb, ft);

  insert into shop_items (gym_id, name, category, price, stock, low_at, created_by) values
    (g, 'Test lifting belt', 'accessory', 3500, 6, 2, own), (g, 'Test gym gloves', 'accessory', 1200, 10, 3, own),
    (g, 'Test shaker bottle', 'accessory', 900, 1, 3, own), (g, 'Test protein bar', 'supplement', 450, 0, 5, own);
  insert into lockers (gym_id, section, number, rent)
  select g, 'gents'::gym_section, 'G' || n, 500 from generate_series(1, 6) n union all select g, 'ladies'::gym_section, 'L' || n, 500 from generate_series(1, 4) n;
end $$;
