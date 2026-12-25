-- =====================================================================
-- Giants Gym: fix for shop pictures ("You don't have permission to do that")
--   081 let staff add and remove shop pictures but left out the permission
--   to read the folder's file list, which saving, replacing and removing need.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 081 first. Safe to run again.)
-- =====================================================================

drop policy if exists shop_photos_read on storage.objects;
create policy shop_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());

-- Done. You should see "Success. No rows returned".
