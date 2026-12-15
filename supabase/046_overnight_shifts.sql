-- 046: Overnight shifts (e.g. 11 pm to 8 am)
--   • A shift whose end time is earlier than its start time ends the NEXT morning.
--   • The duty belongs to the day it starts: punching out at 8 am closes last night's duty
--     (fingerprint machine and attendance QR), instead of starting a new day.
--   • Late alerts, "not checked in yet" alerts and "On duty" work across midnight.
-- Run after 038 (and 012). Safe to run more than once.

-- Shift for one person on one date (roster change for that date wins over the weekly roster)
create or replace function public.staff_shift_on(p_staff uuid, p_day date, out start_time time, out end_time time)
language sql stable security definer set search_path = public as $$
  select case when c.staff_id is not null then (case when c.off then null else c.start_time end) else s.start_time end,
         case when c.staff_id is not null then (case when c.off then null else c.end_time end) else s.end_time end
  from (select 1) one
  left join staff_shifts s on s.staff_id = p_staff and s.weekday = extract(dow from p_day)::int
  left join staff_roster_changes c on c.staff_id = p_staff and c.on_date = p_day
$$;
revoke all on function public.staff_shift_on(uuid, date) from public, anon, authenticated;

-- Which day's duty a punch belongs to
create or replace function public.staff_work_date(p_staff uuid, p_at timestamptz) returns date
language plpgsql stable security definer set search_path = public as $$
declare tz text; d date; t time; y record; a staff_attendance;
begin
  tz := coalesce((select g.timezone from gyms g join staff s on s.gym_id = g.id where s.id = p_staff), 'Asia/Karachi');
  d := (p_at at time zone tz)::date; t := (p_at at time zone tz)::time;
  select * into y from staff_shift_on(p_staff, d - 1);
  if y.start_time is not null and y.end_time <= y.start_time            -- yesterday's shift runs overnight
     and t <= y.end_time + interval '4 hours' and t < y.start_time then  -- ...and this punch is in its morning part
    select * into a from staff_attendance where staff_id = p_staff and work_date = d - 1;
    -- they came in last night (or after midnight, still for last night's duty): this punch is theirs
    if found and a.check_in is not null and (a.check_out is null or p_at > a.check_out)
       and p_at - a.check_in < interval '20 hours' then
      return d - 1;
    end if;
    -- no punch yet and it's before the shift ends: a late arrival for last night's duty
    if not found and t < y.end_time then
      return d - 1;
    end if;
  end if;
  return d;
end $$;
revoke all on function public.staff_work_date(uuid, timestamptz) from public, anon, authenticated;

-- Fingerprint punches (replaces 038's)
create or replace function public.bio_apply(p_staff uuid, p_gym uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare d date; a staff_attendance;
begin
  d := staff_work_date(p_staff, p_at);
  select * into a from staff_attendance where staff_id = p_staff and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, gym_id, work_date, check_in, source) values (p_staff, p_gym, d, p_at, 'device');
  elsif a.check_in is null or p_at < a.check_in then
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

-- Attendance QR (replaces 006's)
create or replace function public.staff_punch(p_code text)
returns table (action text, at timestamptz, checked_in timestamptz)
language plpgsql security definer set search_path = public as $$
declare me staff; d date; a staff_attendance;
begin
  select * into me from staff where id = auth.uid() and active;
  if not found then raise exception 'Sign in with your staff login first'; end if;
  if p_code is distinct from (select q.code from staff_qr q where q.gym_id = me.gym_id) then
    raise exception 'This isn''t the gym''s current attendance QR code. It may be an old print; ask the administrator or manager for the new one.';
  end if;
  d := staff_work_date(me.id, now());
  select * into a from staff_attendance where staff_id = me.id and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, work_date, check_in, source) values (me.id, d, now(), 'qr') returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_in is null then
    update staff_attendance set check_in = now(), source = 'qr' where id = a.id returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_out is null then
    if now() - a.check_in < interval '2 minutes' then
      return query select 'already_in'::text, a.check_in, a.check_in; return;
    end if;
    update staff_attendance set check_out = now() where id = a.id returning * into a;
    return query select 'out'::text, a.check_out, a.check_in; return;
  end if;
  return query select 'done'::text, a.check_out, a.check_in;
end $$;
revoke all on function public.staff_punch(text) from public, anon;
grant execute on function public.staff_punch(text) to authenticated;

-- Late alert: compare with the real start moment (works after midnight too)
create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; sh record; grace int; start_at timestamptz;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  if new.check_in < now() - interval '3 hours' then return new; end if;     -- old punches arriving late: no alert
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  select * into sh from staff_shift_on(new.staff_id, new.work_date);
  if sh.start_time is null then return new; end if;
  grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
  start_at := (new.work_date + sh.start_time) at time zone tz;
  if new.check_in > start_at + make_interval(mins => grace) then
    perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
      format('%s · in at %s (shift %s)', (select full_name from staff where id = new.staff_id),
             to_char(new.check_in at time zone tz, 'HH12:MI am'), to_char(sh.start_time, 'HH12:MI am')),
      'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
  end if;
  return new;
end $$;

-- Time-based alerts (replaces 012's): "not checked in yet" works for shifts that cross midnight
create or replace function public.notify_due() returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); tz text; d date; nowt time; r record; start_at timestamptz;
begin
  if g is null or not is_staff() then return; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  d := (now() at time zone tz)::date; nowt := (now() at time zone tz)::time;

  -- staff not in 30 minutes after their shift started (today's shift, or last night's overnight one)
  for r in
    select p.id, p.full_name, x.day, sh.start_time as st
    from staff p
    cross join (values (d), (d - 1)) x(day)
    cross join lateral staff_shift_on(p.id, x.day) sh
    where p.gym_id = g and p.active and sh.start_time is not null
      and not exists (select 1 from staff_leave l where l.staff_id = p.id and l.status = 'approved' and x.day between l.from_date and l.to_date)
      and not exists (select 1 from staff_attendance a where a.staff_id = p.id and a.work_date = x.day and a.check_in is not null)
  loop
    start_at := (r.day + r.st) at time zone tz;
    if now() > start_at + interval '30 minutes' and now() < start_at + interval '6 hours' then
      perform notify(g, 'staff_not_in', 'Not checked in yet', format('%s · shift started %s', r.full_name, to_char(r.st, 'HH12:MI am')),
        'staff', 'notin:' || r.id || ':' || r.day, null, null, true);
    end if;
  end loop;

  -- once a day from 9 am: memberships ending in the next 3 days, per section
  if nowt >= time '09:00' then
    for r in
      select to_jsonb(m)->>'section' as sec, count(*) as n
      from members m
      join lateral (select max(x.end_date) as end_date from subscriptions x where x.member_id = m.id and not x.cancelled) s on true
      where m.gym_id = g and m.active and s.end_date between d and d + 3
      group by 1
    loop
      perform notify(g, 'renewals_due', 'Renewals due',
        format('%s %s member%s end%s in the next 3 days', r.n, coalesce(initcap(r.sec), ''), case when r.n = 1 then '' else 's' end, case when r.n = 1 then 's' else '' end),
        'members:due', 'due:' || coalesce(r.sec, '') || ':' || d, null, r.sec, true);
    end loop;
  end if;
end $$;
revoke all on function public.notify_due() from public, anon;
grant execute on function public.notify_due() to authenticated;

-- Who is on duty now: today's shifts, plus last night's overnight shift until it ends
create or replace function public.staff_on_duty()
returns table (staff_id uuid, full_name text, role text, start_time time, end_time time, on_leave boolean, checked_in boolean)
language sql stable security definer set search_path = public as $$
  with d as (select gym_today() as day, (now() at time zone coalesce((select timezone from gyms where id = my_gym_id()), 'Asia/Karachi'))::time as t),
  rows as (
    select distinct on (p.id) p.id, p.full_name, p.role::text as role, sh.start_time, sh.end_time,
           exists (select 1 from staff_leave l where l.staff_id = p.id and l.status = 'approved' and x.day between l.from_date and l.to_date) as on_leave,
           exists (select 1 from staff_attendance a where a.staff_id = p.id and a.work_date = x.day and a.check_in is not null) as checked_in
    from staff p cross join d
    cross join lateral (values (d.day), (d.day - 1)) x(day)
    cross join lateral staff_shift_on(p.id, x.day) sh
    where p.active and p.gym_id = my_gym_id() and is_staff() and sh.start_time is not null
      and (x.day = d.day or (sh.end_time <= sh.start_time and d.t < sh.end_time))
    order by p.id, x.day                       -- last night's shift that is still running comes first
  )
  select * from rows order by start_time, full_name
$$;
revoke all on function public.staff_on_duty() from public, anon;
grant execute on function public.staff_on_duty() to authenticated;

notify pgrst, 'reload schema';
