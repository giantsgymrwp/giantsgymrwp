-- =====================================================================
-- 108: A notification when a staff member checks in (fingerprint, QR or by hand).
--   • On time, early, or not on the roster today -> "Ahmed Ali checked in". Late -> "Staff arrived late", as before. Never both.
--   • The administrator gets it. Settings -> Notifications -> Staff checked in: choose others, or switch it off.
--   • Punches that reach the app more than 3 hours later (laptop and phone were off) give no alert.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================
insert into public.notification_kinds (kind, default_roles, personal) values ('staff_in', '{owner}', false) on conflict (kind) do nothing;

create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; sh record; grace int; start_at timestamptz; who text; how text;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  if new.check_in < now() - interval '3 hours' then return new; end if;     -- old punches arriving late: no alert
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  who := (select full_name from staff where id = new.staff_id);
  select * into sh from staff_shift_on(new.staff_id, new.work_date);
  if sh.start_time is not null then
    grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
    start_at := (new.work_date + sh.start_time) at time zone tz;
    if new.check_in > start_at + make_interval(mins => grace) then
      perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
        format('%s · in at %s (shift %s)', who, to_char(new.check_in at time zone tz, 'HH12:MI am'), to_char(sh.start_time, 'HH12:MI am')),
        'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
      return new;
    end if;
  end if;
  how := case new.source::text when 'device' then ' by fingerprint' when 'qr' then ' with the QR code' else '' end;
  perform notify(new.gym_id, 'staff_in', who || ' checked in',
    format('In at %s%s. %s', to_char(new.check_in at time zone tz, 'FMHH12:MI AM'), how,
           case when sh.start_time is null then 'No shift on the roster today.' else 'Shift starts at ' || to_char(sh.start_time, 'FMHH12:MI AM') || '.' end),
    'staff', 'in:' || new.staff_id || ':' || new.work_date, null, null, true);
  return new;
end $$;

notify pgrst, 'reload schema';
select 'Done. You now get a notification when staff check in.' as result;
