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
