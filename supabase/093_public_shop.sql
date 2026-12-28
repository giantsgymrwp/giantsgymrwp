-- =====================================================================
-- Giants Gym: Giants Gear on the website (gym.html)
--   Anyone can see what the shop sells, without signing in: name, photo,
--   note, price, offer, and "Available / Only a few left / Sold out /
--   Coming soon". Never the number in stock, the cost or the sales.
--   Settings -> Public page has a switch to take it off the website.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 081 and 086 first. Safe to run again.)
-- =====================================================================

create or replace function public.public_shop() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when coalesce((g.public_info ->> 'show_shop')::boolean, true) then
    (select coalesce(jsonb_agg(jsonb_build_object(
              'id', i.id, 'name', i.name, 'category', i.category, 'section', i.section, 'note', i.note, 'unit', i.unit,
              'price', i.price,
              'now', case when i.coming_soon then i.price else shop_offer_price(i) end,
              'offer_type', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_type end,
              'offer_value', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_value end,
              'offer_until', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_until end,
              'photo', i.photo_path,
              'soon_on', case when i.coming_soon and i.coming_on >= (now() at time zone 'Asia/Karachi')::date then i.coming_on end,
              'state', case when i.coming_soon then 'soon' when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
            order by i.coming_soon, (i.stock <= 0), i.category, i.name), '[]'::jsonb)
       from shop_items i where i.gym_id = g.id and i.active) end
  from gyms g order by g.created_at limit 1       -- the same gym as public_gym_info
$$;
revoke all on function public.public_shop() from public;
grant execute on function public.public_shop() to anon, authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
