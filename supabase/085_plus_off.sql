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
