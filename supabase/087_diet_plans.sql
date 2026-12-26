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
