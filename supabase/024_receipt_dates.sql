-- =====================================================================
-- Giants Gym: old paper receipts typed in later keep their real date
--   A member registered today from an old paper receipt: the payment is
--   dated on the receipt date (no time), not today. Payments, day closing,
--   the dashboard and Analysis then count it on that day.
--
--   * payments.time_unknown: the date is right but the time isn't known
--     (the app shows the date only)
--   * set_receipt_date(member, date): moves the registration payment to
--     the receipt date. Called by the app when a receipt date is typed.
--   * Fixes the members already typed in (see the bottom).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.payments add column if not exists time_unknown boolean not null default false;
alter table public.members  add column if not exists paper_receipt_date date;

-- Noon on that day in the gym's time zone (so it never slips into the next/previous day)
create or replace function public.receipt_noon(p_day date, p_gym uuid) returns timestamptz
language sql stable set search_path = public as $$
  select (p_day + time '12:00') at time zone coalesce((select timezone from gyms where id = p_gym), 'Asia/Karachi')
$$;

-- Move the money taken when this member was registered to the receipt date.
-- Administrator: any time. Others: only right after they registered the member themselves.
create or replace function public.set_receipt_date(p_member uuid, p_date date) returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); m members; sub subscriptions; tz text; entered date; n integer := 0;
begin
  select * into m from members where id = p_member and gym_id = g;
  if m.id is null then raise exception 'Member not found'; end if;
  if p_date is null or p_date > gym_today() then raise exception 'Pick a date that is not in the future'; end if;
  select * into sub from subscriptions where member_id = m.id order by created_at limit 1;
  if sub.id is null then return 0; end if;
  if not is_owner() and not (sub.created_by = auth.uid() and sub.created_at > now() - interval '30 minutes') then
    raise exception 'Only the administrator can change the receipt date';
  end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  entered := (sub.created_at at time zone tz)::date;
  -- only the payment(s) taken the day the membership was typed in; later part payments keep their own day
  update payments p
     set paid_at = case when p_date < entered then receipt_noon(p_date, g) else sub.created_at end,
         time_unknown = p_date < entered
   where p.subscription_id = sub.id
     and (p.time_unknown or (p.paid_at at time zone tz)::date = entered);
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.set_receipt_date(uuid, date) to authenticated;

-- One-time fix for members already typed in from old receipts:
--   the gym receipt date if it was typed, otherwise the membership's start
--   date when that is before the day it was typed in. Only the first
--   (registration) membership; renewals are left alone.
with s as (
  select sub.id, sub.start_date, m.paper_receipt_date, coalesce(g.timezone, 'Asia/Karachi') as tz, g.id as gym,
         (sub.created_at at time zone coalesce(g.timezone, 'Asia/Karachi'))::date as entered,
         row_number() over (partition by sub.member_id order by sub.created_at) as rn
    from subscriptions sub join members m on m.id = sub.member_id join gyms g on g.id = m.gym_id
), t as (
  select id, tz, gym, entered, coalesce(paper_receipt_date, case when start_date < entered then start_date end) as rd
    from s where rn = 1
)
update payments p
   set paid_at = receipt_noon(t.rd, t.gym), time_unknown = true
  from t
 where p.subscription_id = t.id and t.rd is not null and t.rd < t.entered
   and not p.time_unknown
   and (p.paid_at at time zone t.tz)::date = t.entered;

-- Done. You should see "Success. No rows returned" (or "UPDATE n").
