-- =====================================================================
-- Giants Gym: a picture for each shop item
--   The administrator, a manager or a receptionist can attach a photo to a
--   shop item. It shows on the Shop cards in the staff app and in the
--   members' Giants Shop.
--   Photos are kept in a storage folder "shop-photos" that anyone can view
--   (they are product pictures); only staff of the gym can add or remove them.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 080 first. Safe to run again.)
-- =====================================================================

alter table public.shop_items add column if not exists photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-photos', 'shop-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- staff who handle the shop may add / replace / remove photos in their own gym's folder
drop policy if exists shop_photos_insert on storage.objects;
drop policy if exists shop_photos_update on storage.objects;
drop policy if exists shop_photos_delete on storage.objects;
create policy shop_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text
              and exists (select 1 from public.staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')));
create policy shop_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text
         and exists (select 1 from public.staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')));
create policy shop_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text
         and exists (select 1 from public.staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')));

-- set or clear an item's photo
create or replace function public.shop_item_photo(p_item uuid, p_path text) returns text
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if not exists (select 1 from staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')) then
    raise exception 'Only the administrator, a manager or a receptionist can change shop photos'; end if;
  if p_path is not null and split_part(p_path, '/', 1) <> my_gym_id()::text then raise exception 'That photo isn''t in this gym''s folder'; end if;
  select photo_path into old from shop_items where id = p_item and gym_id = my_gym_id();
  if not found then raise exception 'Item not found'; end if;
  update shop_items set photo_path = nullif(trim(p_path), '') where id = p_item;
  return old;                                   -- the app removes the old file
end $$;
grant execute on function public.shop_item_photo(uuid, text) to authenticated;

-- members' Giants Shop: same as 066, plus the photo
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
            'photo', i.photo_path,
            'state', case when i.stock <= 0 then 'out' when i.stock <= coalesce(i.low_at, 2) then 'few' else 'in' end)
          order by (i.stock <= 0), i.category, i.name), '[]'::jsonb)
    from shop_items i
   where i.gym_id = m.gym_id and i.active
     and (i.section is null or m.section is null or i.section = m.section));
end $$;
revoke all on function public.member_shop() from public, anon;
grant execute on function public.member_shop() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
