-- =====================================================================
-- Giants Gym: two (or more) timings per section, summer and winter
--   • Each section can have up to 3 timings a day, e.g. Gents
--     6 am – 11 am and 4 pm – 11 pm.
--   • Separate summer and winter timings. The app switches by date
--     (you choose when summer and winter start), or you pick one.
--   • Receptionists can use the app during any of their section's timings.
--   • The public page shows the timings in use.
--   Set them in Settings → Section timings.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 032 first. Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists section_hours jsonb not null default '{}'::jsonb;
-- section_hours = { "mode": "auto" | "summer" | "winter", "summer_from": "04-01", "winter_from": "10-15",
--                   "summer": { "gents": [["06:00","11:00"],["16:00","23:00"]], "ladies": [["10:00","16:00"]] },
--                   "winter": { ... } }

-- Which season's timings are in use today
create or replace function public.gym_season(p_gym uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(h ->> 'mode', 'auto') in ('summer', 'winter') then h ->> 'mode'
    when d >= coalesce(h ->> 'summer_from', '04-01') and d < coalesce(h ->> 'winter_from', '10-15') then 'summer'
    when coalesce(h ->> 'summer_from', '04-01') > coalesce(h ->> 'winter_from', '10-15')       -- summer that runs over new year (southern hemisphere)
         and (d >= coalesce(h ->> 'summer_from', '04-01') or d < coalesce(h ->> 'winter_from', '10-15')) then 'summer'
    else 'winter' end
  from (select g.section_hours as h, to_char(now() at time zone g.timezone, 'MM-DD') as d from gyms g where g.id = p_gym) x
$$;

-- Today's timings for a section: [["06:00","11:00"], …]. Falls back to the single opening/closing time.
create or replace function public.section_slots(p_gym uuid, p_sec public.gym_section) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(g.section_hours -> gym_season(g.id) -> p_sec::text, '[]'::jsonb),
    case when (case p_sec when 'gents' then g.gents_open else g.ladies_open end) is not null
          and (case p_sec when 'gents' then g.gents_close else g.ladies_close end) is not null
         then jsonb_build_array(jsonb_build_array(
                to_char(case p_sec when 'gents' then g.gents_open else g.ladies_open end, 'HH24:MI'),
                to_char(case p_sec when 'gents' then g.gents_close else g.ladies_close end, 'HH24:MI')))
         else '[]'::jsonb end)
  from gyms g where g.id = p_gym
$$;

-- Is this section open right now? Open during any of its timings. No timings = always open.
create or replace function public.section_open(p_gym uuid, p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  with s as (select section_slots(p_gym, p_sec) as slots,
                    (select (now() at time zone timezone)::time from gyms where id = p_gym) as t)
  select case when jsonb_array_length(coalesce(slots, '[]'::jsonb)) = 0 then true
    else exists (select 1 from jsonb_array_elements(slots) e,
                   lateral (select (e ->> 0)::time as o, (e ->> 1)::time as c) x
                  where case when o < c then t >= o and t < c else t >= o or t < c end) end
  from s
$$;

-- What the app needs to know about the signed-in staff member (now with all of today's timings)
create or replace function public.desk_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', s.role, 'section', s.section, 'active', s.active,
    'open', case when s.role = 'front_desk' and s.section is not null then section_open(s.gym_id, s.section) else true end,
    'opens',  case when s.section is not null then section_slots(s.gym_id, s.section) -> 0 ->> 0 end,
    'closes', case when s.section is not null then section_slots(s.gym_id, s.section) -> -1 ->> 1 end,
    'slots',  case when s.section is not null then section_slots(s.gym_id, s.section) end,
    'season', gym_season(s.gym_id))
  from staff s join gyms g on g.id = s.gym_id
  where s.id = auth.uid()
$$;

-- Managers may change timings too (like before)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'section_hours', 'admission_fee', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;

grant execute on function public.gym_season(uuid), public.section_slots(uuid, public.gym_section) to authenticated;

-- The public page: today's timings for both sections, and both seasons
drop function if exists public.public_gym_info();
create or replace function public.public_gym_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', g.name, 'address', g.address, 'phone', g.phone,
    'gents_open', to_char(g.gents_open, 'HH24:MI'), 'gents_close', to_char(g.gents_close, 'HH24:MI'),
    'ladies_open', to_char(g.ladies_open, 'HH24:MI'), 'ladies_close', to_char(g.ladies_close, 'HH24:MI'),
    'season', gym_season(g.id),
    'slots', jsonb_build_object('gents', section_slots(g.id, 'gents'), 'ladies', section_slots(g.id, 'ladies')),
    'seasons', g.section_hours - 'mode',
    'timezone', g.timezone,
    'info', g.public_info - 'show_prices',
    'supervisor', jsonb_build_object('name', g.supervisor ->> 'name', 'title', g.supervisor ->> 'title', 'credentials', g.supervisor ->> 'credentials'),
    'admission_fee', case when (g.public_info ->> 'show_prices')::boolean then g.admission_fee end,
    'day_pass', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.day_pass_price, 'ladies', coalesce(g.day_pass_price_ladies, g.day_pass_price)) end,
    'plans', case when (g.public_info ->> 'show_prices')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'days', p.duration_days, 'months', p.duration_months,
                                                    'section', p.section, 'pt', p.includes_pt) order by p.section nulls first, p.price), '[]'::jsonb)
         from plans p where p.gym_id = g.id and p.active) end)
  from gyms g order by g.created_at limit 1
$$;
revoke all on function public.public_gym_info() from public;
grant execute on function public.public_gym_info() to anon, authenticated;

-- Done. You should see "Success. No rows returned".
