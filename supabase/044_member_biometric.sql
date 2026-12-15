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
