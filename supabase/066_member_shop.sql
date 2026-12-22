-- =====================================================================
-- 066: Shop in the member app.
--   Members see the items the gym sells (in their section): name, price, any offer, and whether
--   it is available, running low or sold out. They never see stock numbers or buying costs.
--   They buy at reception as usual.
-- Needs 063 and 064. Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again.
-- =====================================================================

create or replace function public.member_shop() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'name', i.name, 'category', i.category, 'note', i.note, 'unit', i.unit,
            'price', i.price,
            'now', shop_offer_price(i),
            'offer_type', case when shop_offer_price(i) < i.price then i.offer_type end,
            'offer_value', case when shop_offer_price(i) < i.price then i.offer_value end,
            'offer_until', case when shop_offer_price(i) < i.price then i.offer_until end,
            'state', case when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
          order by (i.stock <= 0), i.category, i.name), '[]'::jsonb)
    from shop_items i
   where i.gym_id = m.gym_id and i.active
     and (i.section is null or m.section is null or i.section = m.section));
end $$;
revoke all on function public.member_shop() from public, anon;
grant execute on function public.member_shop() to authenticated;

notify pgrst, 'reload schema';
