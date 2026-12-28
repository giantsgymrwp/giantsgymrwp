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
