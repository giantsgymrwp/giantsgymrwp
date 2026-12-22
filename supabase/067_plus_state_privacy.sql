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
