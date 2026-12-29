-- =====================================================================
-- 100: Tell the administrator and the receptionist when the fingerprint machine stops sending.
--   • Laptop off, asleep, without internet, or its sync program stopped -> "Gym laptop is not sending attendance"
--   • Laptop fine but it can't reach the machine                       -> "Fingerprint machine is not connecting"
--   The server checks every 5 minutes, so it works even when nobody has the app open. The alert comes after about
--   15 minutes without a sync, only in the gym's timings (never at night or on a closed day), again every 3 hours
--   while it stays broken, and one message when it works again. Receptionists hear about their own section's hours.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (038, 044, 052, 059 and 080 first.) Safe to run again.
-- =====================================================================

alter table public.bio_devices add column if not exists fault       text;          -- 'laptop' | 'machine' while something is wrong
alter table public.bio_devices add column if not exists fault_since timestamptz;
alter table public.bio_devices add column if not exists fault_told  timestamptz;   -- when people were last told
alter table public.bio_devices add column if not exists fault_sec   text;          -- whose hours it was then

insert into public.notification_kinds (kind, default_roles, personal) values ('bio_down', '{owner,front_desk}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- Open for at least p_min minutes now, and not a holiday for this section
create or replace function public.section_open_since(p_gym uuid, p_sec public.gym_section, p_min integer) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare loc timestamp; t time; slots jsonb; h gym_holidays;
begin
  select now() at time zone coalesce(timezone, 'Asia/Karachi') into loc from gyms where id = p_gym;
  t := loc::time;
  for h in select * from gym_holidays where gym_id = p_gym and loc::date between from_date and to_date loop
    if h.closed in ('full', p_sec::text) then return false; end if;
    if h.closed = 'half' and h.part = (case when t < time '14:00' then 'morning' else 'evening' end) then return false; end if;
  end loop;
  if not section_open(p_gym, p_sec) then return false; end if;
  slots := coalesce(section_slots(p_gym, p_sec), '[]'::jsonb);
  if jsonb_array_length(slots) = 0 then return true; end if;
  return exists (
    select 1 from jsonb_array_elements(slots) e,
         lateral (select (e ->> 0)::time as o, (e ->> 1)::time as c) x
     where (case when x.o < x.c then t >= x.o and t < x.c else t >= x.o or t < x.c end)
       and mod((extract(epoch from (t - x.o)) / 60 + 1440)::numeric, 1440) >= p_min);
end $$;
revoke all on function public.section_open_since(uuid, public.gym_section, integer) from public, anon, authenticated;

create or replace function public.bio_watch(p_gym uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d bio_devices; gents boolean; ladies boolean; sec text; f text; since text; tz text; n int := 0;
begin
  for d in select * from bio_devices where (p_gym is null or gym_id = p_gym) and last_seen is not null order by created_at for update skip locked loop
    -- an old key nobody uses any more, while another laptop is working
    if d.last_seen < now() - interval '2 days'
       and exists (select 1 from bio_devices o where o.gym_id = d.gym_id and o.id <> d.id and o.last_seen > d.last_seen) then continue; end if;

    gents := section_open_since(d.gym_id, 'gents', 10); ladies := section_open_since(d.gym_id, 'ladies', 10);
    if not gents and not ladies then          -- closed: the laptop may be switched off; start fresh next time
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null where id = d.id;
      end if;
      continue;
    end if;
    sec := case when gents and ladies then null when gents then 'gents' else 'ladies' end;

    if d.last_seen > now() - interval '12 minutes' then
      if d.fault_told is not null then
        perform notify(d.gym_id, 'bio_down', 'Fingerprint machine is working again', 'Attendance is coming in. Punches made in between have been collected from the machine.',
          'biometric', 'bioup:' || d.id || ':' || extract(epoch from d.fault_told)::bigint, null, sec, true);
        n := n + 1;
      end if;
      if d.fault is not null or d.fault_told is not null then
        update bio_devices set fault = null, fault_since = null, fault_told = null where id = d.id;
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
    -- same trouble, same section on duty: remind every 3 hours. When the other section starts, its receptionist is told too.
    if d.fault_told >= d.fault_since and d.fault_told > now() - interval '3 hours' and d.fault_sec is not distinct from coalesce(sec, 'both') then continue; end if;

    tz := coalesce((select timezone from gyms where id = d.gym_id), 'Asia/Karachi');
    since := case when (d.last_seen at time zone tz)::date = (now() at time zone tz)::date then to_char(d.last_seen at time zone tz, 'FMHH12:MI AM')
                  else to_char(d.last_seen at time zone tz, 'FMDD Mon, FMHH12:MI AM') end;
    if f = 'machine' then
      perform notify(d.gym_id, 'bio_down', 'Fingerprint machine is not connecting',
        format('The laptop is on but can’t reach the machine. Last sync: %s. Check the machine’s power and network. If it is off, check members in by hand.', since),
        'biometric', 'biodown:' || d.id || ':' || extract(epoch from now())::bigint, null, sec, true);
    else
      perform notify(d.gym_id, 'bio_down', 'Gym laptop is not sending attendance',
        format('Last sync: %s. Check that the laptop is on, awake and has internet. Punches stay on the machine and arrive when it is back.', since),
        'biometric', 'biodown:' || d.id || ':' || extract(epoch from now())::bigint, null, sec, true);
    end if;
    update bio_devices set fault_told = now(), fault_sec = coalesce(sec, 'both') where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_watch(uuid) from public, anon, authenticated;

-- The app asks too while it is open (in case the server's timer is not switched on)
create or replace function public.bio_watch_mine() returns void
language plpgsql security definer set search_path = public as $$
begin
  if is_staff() and my_gym_id() is not null then perform bio_watch(my_gym_id()); end if;
end $$;
revoke all on function public.bio_watch_mine() from public, anon;
grant execute on function public.bio_watch_mine() to authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-bio-watch';
  perform cron.schedule('gg-bio-watch', '*/5 * * * *', 'select public.bio_watch()');
  perform set_config('gg.bio_watch', 'on', false);
exception when others then
  perform set_config('gg.bio_watch', 'off', false);
  raise notice 'The 5-minute check could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';

select case current_setting('gg.bio_watch', true) when 'on' then 'Done. The machine is checked every 5 minutes.'
  else 'Almost done: turn on pg_cron in Database > Extensions, then run this file again. Until then it is checked only while someone has the app open.' end as result;
