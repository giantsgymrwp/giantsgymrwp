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
