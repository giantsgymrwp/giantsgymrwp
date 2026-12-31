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
