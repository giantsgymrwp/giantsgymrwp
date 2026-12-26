-- =====================================================================
-- Giants Gym: "weeks in a row" on the member card (members app, Home)
--   Counts the weeks in a row (Monday to Sunday) with at least one visit, up to this week.
--   A week that has only just started doesn't break the streak.
--   Members see only their own number.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================
create or replace function public.member_visit_weeks() returns integer
language plpgsql stable security definer set search_path = public as $$
declare m members; tz text; wk date; n integer := 0;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  select coalesce(timezone, 'Asia/Karachi') into tz from gyms where id = m.gym_id;
  wk := date_trunc('week', now() at time zone tz)::date;
  if not exists (select 1 from attendance where member_id = m.id and (checked_in_at at time zone tz)::date >= wk) then wk := wk - 7; end if;
  while n < 520 and exists (select 1 from attendance where member_id = m.id
      and checked_in_at >= (wk::timestamp at time zone tz) and checked_in_at < ((wk + 7)::timestamp at time zone tz)) loop
    n := n + 1; wk := wk - 7;
  end loop;
  return n;
end $$;
revoke all on function public.member_visit_weeks() from public, anon;
grant execute on function public.member_visit_weeks() to authenticated;
notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
