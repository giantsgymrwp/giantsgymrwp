-- =====================================================================
-- 107: The attendance alerts now say what the gym phone is doing.
--   • Laptop off, phone syncing      -> "Laptop is off. Gym phone is syncing"
--   • Laptop off, phone off too      -> "Laptop and gym phone are both off"
--   • Phone on but no machine        -> "Fingerprint machine is not connecting"
--   • The phone takes over or stops while the laptop is off -> a new alert (at most one every 20 minutes)
--   • Laptop back                    -> "Laptop is syncing again"
--   As before: checked every 5 minutes on the server, only in the gym's timings, first alert after about 15 minutes,
--   a reminder every 3 hours. Without a gym phone set up, the alerts are the same as in 100.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (104 first.) Safe to run again.
-- =====================================================================
do $$ begin
  if to_regprocedure('public.bio_backup_watch(uuid)') is null then raise exception 'Run 104_gym_phone.sql first'; end if;
end $$;
alter table public.bio_devices add column if not exists fault_cover text;      -- what the phone was doing when people were last told

create or replace function public.bio_time(p_gym uuid, p_at timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select case when p_at is null then 'never' when (p_at at time zone z)::date = (now() at time zone z)::date then to_char(p_at at time zone z, 'FMHH12:MI AM') else to_char(p_at at time zone z, 'FMDD Mon, FMHH12:MI AM') end
    from (select coalesce((select timezone from gyms where id = p_gym), 'Asia/Karachi') z) t
$$;
revoke all on function public.bio_time(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.bio_watch(p_gym uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d bio_devices; b bio_devices; gents boolean; ladies boolean; sec text; f text; cov text; ttl text; msg text; since text; n int := 0;
begin
  for d in select * from bio_devices where (p_gym is null or gym_id = p_gym) and last_seen is not null and not is_backup order by created_at for update skip locked loop
    -- an old key nobody uses any more, while another laptop is working
    if d.last_seen < now() - interval '2 days'
       and exists (select 1 from bio_devices o where o.gym_id = d.gym_id and o.id <> d.id and not o.is_backup and o.last_seen > d.last_seen) then continue; end if;

    gents := section_open_since(d.gym_id, 'gents', 10); ladies := section_open_since(d.gym_id, 'ladies', 10);
    if not gents and not ladies then          -- closed: the laptop may be switched off; start fresh next time
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null, fault_cover = null where id = d.id;
      end if;
      continue;
    end if;
    sec := case when gents and ladies then null when gents then 'gents' else 'ladies' end;

    if d.last_seen > now() - interval '12 minutes' then
      if d.fault_told is not null then
        perform notify(d.gym_id, 'bio_down', 'Laptop is syncing again', 'Attendance is coming in through the laptop. Punches made in between have been collected from the machine.',
          'biometric', 'bioup:' || d.id || ':' || extract(epoch from d.fault_told)::bigint, null, sec, true);
        n := n + 1;
      end if;
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null, fault_cover = null where id = d.id;
      end if;
      continue;
    end if;

    f := case when d.last_poll > now() - interval '5 minutes' then 'machine' else 'laptop' end;
    if d.fault is distinct from f then          -- just noticed, or the cause changed: wait for the next check
      update bio_devices set fault = f, fault_since = now() where id = d.id;
      continue;
    end if;
    if d.fault_since > now() - interval '4 minutes' then continue; end if;
    if d.fault_told > now() - interval '20 minutes' then continue; end if;          -- never more often than this

    -- the gym phone: 'phone' it is syncing, 'stuck' it is on but can't reach the machine, 'off' not answering, 'no' not set up
    b := null;
    select * into b from bio_devices where gym_id = d.gym_id and is_backup order by created_at desc limit 1;
    cov := case when b.id is null then 'no'
                when b.last_seen > now() - (case when d.fault_cover = 'phone' then interval '20 minutes' else interval '12 minutes' end) then 'phone'
                when b.last_poll > now() - interval '6 minutes' then 'stuck' else 'off' end;

    -- same trouble, same section on duty: remind every 3 hours. When the other section starts, its receptionist is told too.
    if d.fault_told >= d.fault_since and d.fault_told > now() - interval '3 hours' and d.fault_sec is not distinct from coalesce(sec, 'both')
       and coalesce(d.fault_cover, cov) = cov then continue; end if;

    since := bio_time(d.gym_id, greatest(d.last_seen, b.last_seen));
    if cov = 'phone' then
      ttl := case f when 'machine' then 'Laptop can’t reach the machine. Gym phone is syncing' else 'Laptop is off. Gym phone is syncing' end;
      msg := format('Attendance is still coming in through the gym phone. Last sync: %s. %s Expired members are switched off only when the laptop is back.', since,
                    case f when 'machine' then 'Check the laptop’s Wi-Fi.' else 'The laptop is off, asleep or has no internet.' end);
    elsif cov = 'off' and f = 'laptop' then
      ttl := 'Laptop and gym phone are both off';
      msg := format('No attendance is coming in. Last sync: %s. Turn on the laptop, or open Termux on the gym phone. Punches stay on the machine and arrive later.', since);
    elsif cov = 'off' then
      ttl := 'Fingerprint machine is not connecting';
      msg := format('The laptop is on but can’t reach the machine, and the gym phone is off. Last sync: %s. Check the machine’s power and network. If it is off, check members in by hand.', since);
    elsif cov = 'stuck' then
      ttl := 'Fingerprint machine is not connecting';
      msg := format('%s Last sync: %s. Check the machine’s power and network, and that the phone is on the gym Wi-Fi. If the machine is off, check members in by hand.',
                    case f when 'machine' then 'The laptop and the gym phone are on, but neither can reach the machine.' else 'The laptop is off, and the gym phone is on but can’t reach the machine.' end, since);
    elsif f = 'machine' then
      ttl := 'Fingerprint machine is not connecting';
      msg := format('The laptop is on but can’t reach the machine. Last sync: %s. Check the machine’s power and network. If it is off, check members in by hand.', since);
    else
      ttl := 'Gym laptop is not sending attendance';
      msg := format('Last sync: %s. Check that the laptop is on, awake and has internet. Punches stay on the machine and arrive when it is back.', since);
    end if;
    perform notify(d.gym_id, 'bio_down', ttl, msg, 'biometric', 'biodown:' || d.id || ':' || extract(epoch from now())::bigint, null, sec, true);
    update bio_devices set fault_told = now(), fault_sec = coalesce(sec, 'both'), fault_cover = cov where id = d.id;
    n := n + 1;
  end loop;
  n := n + bio_backup_watch(p_gym);
  return n;
end $$;
revoke all on function public.bio_watch(uuid) from public, anon, authenticated;

-- The phone alone has stopped (the laptop is working): once a day. With the laptop off too, the alert above says it.
create or replace function public.bio_backup_watch(p_gym uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d bio_devices; n int := 0;
begin
  for d in select * from bio_devices where is_backup and (p_gym is null or gym_id = p_gym) for update skip locked loop
    if d.last_poll > now() - interval '1 hour' then
      if d.fault_told is not null then update bio_devices set fault_told = null where id = d.id; end if;
      continue;
    end if;
    if d.fault_told > now() - interval '1 day' or bio_backup_go(d.gym_id)
       or not (section_open_since(d.gym_id, 'gents', 10) or section_open_since(d.gym_id, 'ladies', 10)) then continue; end if;
    perform notify(d.gym_id, 'bio_down', 'Gym phone is off (backup sync)', format('The laptop is working, so attendance is fine. Last heard from the phone: %s. Check it is on and has internet, then open Termux on it once.', bio_time(d.gym_id, d.last_poll)),
      'biometric', 'biobackup:' || d.id || ':' || extract(epoch from now())::bigint, null, null, true);
    update bio_devices set fault_told = now() where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_backup_watch(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
select 'Done. The alerts now include the gym phone.' as result;
