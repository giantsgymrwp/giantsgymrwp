-- =====================================================================
-- Giants Gym: plan lengths that match their names
--   Some plans named "3 Months", "6 Months", "12 Months" / "Yearly" were
--   saved with a length of 1 month, so picking them still gave 1 month.
--   This sets each such plan's length from its name, and moves the end
--   date of memberships that got the short 1-month length by mistake.
--   At the end it lists what it changed.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 077 first. Safe to run again: the second time it changes nothing.)
-- =====================================================================

-- the number of months a plan's name says, or null if it doesn't say
create or replace function public.plan_months_from_name(p_name text) returns int
language plpgsql immutable as $$
declare n text := lower(coalesce(p_name, '')); m text[];
begin
  if n ~ '\m(day|days|week|weeks|visit)\M' then return null; end if;
  m := regexp_match(n, '(\d+)\s*-?\s*(months?|mon|mnths?|mths?|m)\M');
  if m is not null then return least(36, m[1]::int); end if;
  m := regexp_match(n, '(\d+)\s*-?\s*(years?|yrs?)\M');
  if m is not null then return least(36, m[1]::int * 12); end if;
  if n ~ '\m(half[ -]?year(ly)?|six[ -]?months?|semi[ -]?annual)\M' then return 6; end if;
  if n ~ '\m(yearly|annual|annually|year)\M' then return 12; end if;
  if n ~ '\m(quarter|quarterly|three[ -]?months?)\M' then return 3; end if;
  return null;
end $$;

drop table if exists plan_fix;
create temp table plan_fix as
select p.id, p.name, coalesce(p.duration_months::text || ' month(s)', p.duration_days || ' days') as was,
       p.duration_months as old_months, p.duration_days as old_days, plan_months_from_name(p.name) as months
  from plans p
 where plan_months_from_name(p.name) is not null
   and coalesce(p.duration_months, 0) <> plan_months_from_name(p.name);

update plans p set duration_months = f.months, duration_days = f.months * 30
  from plan_fix f where p.id = f.id;

-- memberships on those plans that were given the old (wrong) length: give them the plan's real length
drop table if exists sub_fix;
create temp table sub_fix as
select s.id, m.full_name, m.member_code, f.name as plan, s.start_date, s.end_date as old_end,
       ((s.start_date + make_interval(months => f.months)) - interval '1 day')::date as new_end
  from subscriptions s join plan_fix f on f.id = s.plan_id join members m on m.id = s.member_id
 where not coalesce(s.cancelled, false)
   and (case when f.old_months is not null
             then s.end_date = ((s.start_date + make_interval(months => f.old_months)) - interval '1 day')::date
             else s.end_date = s.start_date + f.old_days - 1 end);

select set_config('gg.fee_edit', '1', false);
update subscriptions s set end_date = x.new_end from sub_fix x where s.id = x.id;
select set_config('gg.fee_edit', '', false);

-- what changed
select 'Plan' as what, name as "name", was || ' → ' || months || ' months' as change from plan_fix
union all
select 'Membership', full_name || coalesce(' (' || member_code || ')', '') || ' · ' || plan,
       'ends ' || to_char(old_end, 'DD Mon YYYY') || ' → ' || to_char(new_end, 'DD Mon YYYY') from sub_fix
order by 1 desc, 2;
-- No rows = nothing needed fixing.
