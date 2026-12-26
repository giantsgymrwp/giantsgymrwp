-- =====================================================================
-- Giants Gym: "Coming soon" for shop items
--   The administrator or a manager can mark an item as coming soon, with an
--   expected date if they know it. Members see it in Giants Gear with a
--   "Coming soon" label (and the price, if one is set). It can't be sold
--   until it is switched to on sale.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 081 first. Safe to run again.)
-- =====================================================================

alter table public.shop_items add column if not exists coming_soon boolean not null default false;
alter table public.shop_items add column if not exists coming_on date;

-- mark an item coming soon, or put it on sale
create or replace function public.shop_item_soon(p_item uuid, p_soon boolean, p_on date default null) returns void
language plpgsql security definer set search_path = public as $$
declare i shop_items;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change this'; end if;
  select * into i from shop_items where id = p_item and gym_id = my_gym_id() for update;
  if not found then raise exception 'Item not found'; end if;
  if i.coming_soon and not coalesce(p_soon, false) and i.price <= 0 then raise exception 'Set the selling price of % first', i.name; end if;
  update shop_items set coming_soon = coalesce(p_soon, false), coming_on = case when p_soon then p_on end where id = i.id;
end $$;
revoke all on function public.shop_item_soon(uuid, boolean, date) from public, anon;
grant execute on function public.shop_item_soon(uuid, boolean, date) to authenticated;

-- a coming soon item can't be sold, even from an app that is still on an old version
create or replace function public.shop_soon_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  select name into n from shop_items where id = new.item_id and coming_soon;
  if found then raise exception '% is coming soon and can''t be sold yet', n; end if;
  return new;
end $$;
revoke all on function public.shop_soon_guard() from public, anon, authenticated;
drop trigger if exists shop_soon_guard on public.shop_moves;
create trigger shop_soon_guard before insert on public.shop_moves for each row when (new.kind = 'sale') execute function public.shop_soon_guard();

-- members' Giants Gear: same as 081, plus coming soon
create or replace function public.member_shop() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'name', i.name, 'category', i.category, 'note', i.note, 'unit', i.unit,
            'price', i.price,
            'now', case when i.coming_soon then i.price else shop_offer_price(i) end,
            'offer_type', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_type end,
            'offer_value', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_value end,
            'offer_until', case when not i.coming_soon and shop_offer_price(i) < i.price then i.offer_until end,
            'photo', i.photo_path,
            'soon_on', case when i.coming_soon and i.coming_on >= (now() at time zone 'Asia/Karachi')::date then i.coming_on end,
            'state', case when i.coming_soon then 'soon' when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
          order by i.coming_soon, (i.stock <= 0), i.category, i.name), '[]'::jsonb)
    from shop_items i
   where i.gym_id = m.gym_id and i.active
     and (i.section is null or m.section is null or i.section = m.section));
end $$;
revoke all on function public.member_shop() from public, anon;
grant execute on function public.member_shop() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
