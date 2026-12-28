-- =====================================================================
-- Giants Gym: Giants Plus on the public website
--   * What is in the package now, and for which section the launch offer is running, straight from
--     Settings -> Giants Plus, so the website always says the same as the members app.
--   * The price only when "Show membership fees" is ticked for the public page.
--   * Nothing at all when Giants Plus is blocked for everyone. No member's details, ever.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 091 and 095 first. Safe to run again.)
-- =====================================================================
create or replace function public.public_plus() returns jsonb
language sql stable security definer set search_path = public as $$
  with g as (select coalesce(plus, '{}'::jsonb) as c, plus_block as b, public_info as i, (now() at time zone coalesce(timezone, 'Asia/Karachi'))::date as today
               from gyms order by created_at limit 1),
       s as (select x.sec, coalesce((c->>('free_' || x.sec))::boolean, (c->>'free')::boolean, true) as free,
                    nullif(case when c ? ('free_until_' || x.sec) then c->>('free_until_' || x.sec) else c->>'free_until' end, '')::date as until
               from g, (values ('gents'), ('ladies')) x(sec) where b is distinct from x.sec)
  select case when b = 'all' or coalesce((i->>'show_plus')::boolean, true) is false then jsonb_build_object('off', true) else jsonb_build_object(
    'name', coalesce(nullif(trim(c->>'name'), ''), 'Giants Plus'),
    'items', (select coalesce(jsonb_agg(k order by n), '[]'::jsonb) from unnest(array['workout', 'diet', 'coach', 'nutrition', 'lifts', 'videos', 'consult', 'desk']) with ordinality u(k, n) where coalesce((c->>k)::boolean, true)),
    'price', case when (i->>'show_prices')::boolean and coalesce((c->>'price')::numeric, 0) > 0 then (c->>'price')::numeric end,
    'for', (select jsonb_agg(sec order by sec) from s),
    'free', (select coalesce(jsonb_object_agg(sec, until), '{}'::jsonb) from s, g gg where s.free and (until is null or until >= gg.today))) end
  from g
$$;
revoke all on function public.public_plus() from public;
grant execute on function public.public_plus() to anon, authenticated;
notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
