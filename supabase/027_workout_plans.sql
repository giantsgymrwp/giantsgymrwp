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
