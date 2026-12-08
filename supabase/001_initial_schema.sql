-- =====================================================================
-- Giants Gym app: initial database setup (Phase 1 + tables for later)
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run
--
-- Multi-gym ready: every row carries gym_id, and row-level security
-- makes sure each user only ever sees data from their own gym.
-- =====================================================================

-- ---------- Types ----------------------------------------------------
create type public.staff_role     as enum ('owner', 'front_desk', 'trainer');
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
