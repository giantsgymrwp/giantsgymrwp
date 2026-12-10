-- =====================================================================
-- Giants Gym: the public page (gym.html)
--   A page anyone can open (no login): timings, WhatsApp, call,
--   directions, about, services, optional prices, and the clinic.
--   It can only READ what public_gym_info() lists below. Nothing else
--   in the database is visible to it.
--   Fill it in from Settings → Public page.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists public_info jsonb not null default '{}'::jsonb;
-- public_info: about, services, whatsapp, map, instagram, facebook, days, show_prices, show_clinic

drop function if exists public.public_gym_info();
create or replace function public.public_gym_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', g.name, 'address', g.address, 'phone', g.phone,
    'gents_open', to_char(g.gents_open, 'HH24:MI'), 'gents_close', to_char(g.gents_close, 'HH24:MI'),
    'ladies_open', to_char(g.ladies_open, 'HH24:MI'), 'ladies_close', to_char(g.ladies_close, 'HH24:MI'),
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
