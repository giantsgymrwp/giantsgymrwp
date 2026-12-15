-- 038: Biometric machine (ZKTeco K50) → staff attendance
-- The gym laptop runs "Giants Gym Attendance Sync". Every couple of minutes it reads new punches from the
-- machine and sends them here with a secret sync key. Each punch becomes a check-in / check-out in Staff.
-- Safe to run more than once.

-- ---------- Machine ID on each staff member (the User ID enrolled on the machine) ----------
alter table public.staff add column if not exists bio_id integer check (bio_id is null or bio_id between 1 and 999999999);
create unique index if not exists staff_bio_id_uniq on public.staff (gym_id, bio_id) where bio_id is not null;

-- ---------- Connected machines (one sync key each; only its hash is stored) ----------
create table if not exists public.bio_devices (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  name        text not null default 'Reception machine' check (length(name) between 1 and 60),
  key_hash    text not null unique,
  key_hint    text,                                   -- last 4 characters, to tell keys apart
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  last_seen   timestamptz,
  last_info   jsonb,                                  -- serial number, firmware, records on machine, laptop clock
  punches_total integer not null default 0
);

-- ---------- Every punch received (kept even when the ID is not linked to anyone yet) ----------
create table if not exists public.bio_punches (
  id          bigint generated always as identity primary key,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  device_id   uuid references public.bio_devices(id) on delete set null,
  bio_id      integer not null,
  punched_at  timestamptz not null,
  state       smallint,
  staff_id    uuid references public.staff(id) on delete set null,
  received_at timestamptz not null default now(),
  unique (gym_id, bio_id, punched_at)
);
create index if not exists bio_punches_gym_time on public.bio_punches (gym_id, punched_at desc);

alter table public.bio_devices enable row level security;
alter table public.bio_punches enable row level security;
drop policy if exists bio_devices_boss on public.bio_devices;
drop policy if exists bio_devices_del  on public.bio_devices;
drop policy if exists bio_punches_boss on public.bio_punches;
create policy bio_devices_boss on public.bio_devices for select to authenticated using (gym_id = public.my_gym_id() and public.is_boss());
create policy bio_devices_del  on public.bio_devices for delete to authenticated using (gym_id = public.my_gym_id() and public.is_boss());
create policy bio_punches_boss on public.bio_punches for select to authenticated using (gym_id = public.my_gym_id() and public.is_boss());
grant select, delete on public.bio_devices to authenticated;
grant select on public.bio_punches to authenticated;
grant all on public.bio_devices, public.bio_punches to service_role;

-- ---------- Make a sync key (shown once) ----------
create or replace function public.bio_new_key(p_name text default 'Reception machine') returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can connect a machine'; end if;
  k := 'gg_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into bio_devices (gym_id, name, key_hash, key_hint)
  values (my_gym_id(), coalesce(nullif(trim(p_name), ''), 'Reception machine'), encode(sha256(convert_to(k, 'UTF8')), 'hex'), right(k, 4));
  return k;
end $$;
revoke all on function public.bio_new_key(text) from public, anon;
grant execute on function public.bio_new_key(text) to authenticated;

-- ---------- Turn one punch into a check-in / check-out ----------
create or replace function public.bio_apply(p_staff uuid, p_gym uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare tz text; d date; a staff_attendance;
begin
  tz := coalesce((select timezone from gyms where id = p_gym), 'Asia/Karachi');
  d := (p_at at time zone tz)::date;
  select * into a from staff_attendance where staff_id = p_staff and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, gym_id, work_date, check_in, source) values (p_staff, p_gym, d, p_at, 'device');
  elsif a.check_in is null or p_at < a.check_in then
    -- an earlier punch than we have: it becomes the check-in, the old check-in may become the check-out
    update staff_attendance
       set check_in = p_at, source = 'device',
           check_out = case when a.check_in is not null and a.check_in - p_at >= interval '2 minutes'
                            then greatest(coalesce(a.check_out, a.check_in), a.check_in) else a.check_out end
     where id = a.id;
  elsif p_at - a.check_in >= interval '2 minutes' and (a.check_out is null or p_at > a.check_out) then
    update staff_attendance set check_out = p_at where id = a.id;
  end if;
end $$;
revoke all on function public.bio_apply(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------- The laptop calls this ----------
create or replace function public.bio_upload(p_key text, p_punches jsonb, p_info jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices; p jsonb; v_id int; v_at timestamptz; v_staff uuid; n_new int := 0; n_match int := 0;
        unknown int[] := '{}'; newid bigint; today date;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  if jsonb_typeof(coalesce(p_punches, '[]')) <> 'array' or jsonb_array_length(coalesce(p_punches, '[]')) > 2000 then
    raise exception 'Send at most 2000 punches at a time';
  end if;
  today := (now() at time zone coalesce((select timezone from gyms where id = dev.gym_id), 'Asia/Karachi'))::date;
  for p in select * from jsonb_array_elements(coalesce(p_punches, '[]')) loop
    begin
      v_id := (p->>'id')::int;
      v_at := (p->>'t')::timestamptz;
    exception when others then continue;   -- skip a malformed record, keep the rest
    end;
    if v_id is null or v_at is null or v_at > now() + interval '1 day' or v_at < now() - interval '400 days' then continue; end if;
    select id into v_staff from staff where gym_id = dev.gym_id and bio_id = v_id;
    insert into bio_punches (gym_id, device_id, bio_id, punched_at, state, staff_id)
    values (dev.gym_id, dev.id, v_id, v_at, nullif(p->>'s', '')::smallint, v_staff)
    on conflict (gym_id, bio_id, punched_at) do nothing
    returning id into newid;
    if newid is null then continue; end if;
    n_new := n_new + 1; newid := null;
    if v_staff is not null then
      n_match := n_match + 1;
      perform bio_apply(v_staff, dev.gym_id, v_at);
    elsif not v_id = any (unknown) then
      unknown := unknown || v_id;
    end if;
  end loop;
  update bio_devices set last_seen = now(), last_info = coalesce(p_info, last_info), punches_total = punches_total + n_new where id = dev.id;
  return jsonb_build_object('ok', true, 'received', jsonb_array_length(coalesce(p_punches, '[]')), 'new', n_new,
                            'matched', n_match, 'unknown_ids', to_jsonb(unknown), 'machine', dev.name);
end $$;
revoke all on function public.bio_upload(text, jsonb, jsonb) from public;
grant execute on function public.bio_upload(text, jsonb, jsonb) to anon, authenticated;

-- ---------- Linking an unknown ID later fills in that person's attendance from the stored punches ----------
create or replace function public.bio_link(p_staff uuid, p_bio integer) returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid; r record; n int := 0;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change machine IDs'; end if;
  select gym_id into g from staff where id = p_staff;
  if g is distinct from my_gym_id() then raise exception 'Staff member not found'; end if;
  if p_bio is not null and exists (select 1 from staff where gym_id = g and bio_id = p_bio and id <> p_staff) then
    raise exception 'Machine ID % is already given to %', p_bio, (select full_name from staff where gym_id = g and bio_id = p_bio and id <> p_staff);
  end if;
  update staff set bio_id = p_bio where id = p_staff;
  update bio_punches set staff_id = null where gym_id = g and staff_id = p_staff and bio_id is distinct from p_bio;
  if p_bio is null then return 0; end if;
  for r in select id, punched_at from bio_punches where gym_id = g and bio_id = p_bio and staff_id is null
             and punched_at > now() - interval '62 days' order by punched_at loop
    update bio_punches set staff_id = p_staff where id = r.id;
    perform bio_apply(p_staff, g, r.punched_at); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_link(uuid, integer) from public, anon;
grant execute on function public.bio_link(uuid, integer) to authenticated;

-- ---------- Late alerts only for today's punches (not for a backlog the laptop sends after being off) ----------
create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; st time; grace int; local_in time;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  if new.work_date < (now() at time zone tz)::date then return new; end if;
  select case when c.staff_id is not null then (case when c.off then null else c.start_time end) else s.start_time end into st
  from staff p
  left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from new.work_date)::int
  left join staff_roster_changes c on c.staff_id = p.id and c.on_date = new.work_date
  where p.id = new.staff_id;
  if st is null then return new; end if;
  grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
  local_in := (new.check_in at time zone tz)::time;
  if local_in > st + make_interval(mins => grace) then
    perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
      format('%s · in at %s (shift %s)', (select full_name from staff where id = new.staff_id), to_char(local_in, 'HH12:MI am'), to_char(st, 'HH12:MI am')),
      'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
  end if;
  return new;
end $$;

-- Done. You should see "Success. No rows returned".
