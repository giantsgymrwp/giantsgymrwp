-- =====================================================================
-- Giants Gym: security tidy-up before members start
--   Some helper functions could be called directly from outside the app.
--   The worst they gave away was the amount owed on a membership, and only
--   to someone who already had its long hidden ID. They are now internal.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 082 first. Safe to run again.)
-- =====================================================================
revoke all on function public.sub_owed(uuid) from public, anon, authenticated;
revoke all on function public.shop_low_check(shop_items, numeric) from public, anon, authenticated;
revoke all on function public.member_section(uuid) from public, anon;
grant execute on function public.member_section(uuid) to authenticated;
revoke all on function public.edit_payment(uuid, numeric, text, date, uuid, uuid, text) from public, anon;
revoke all on function public.edit_fee(uuid, date, date, numeric, numeric, text) from public, anon;
revoke all on function public.fee_due_remove(uuid, text, text, numeric, text, date, uuid, text) from public, anon;
revoke all on function public.holiday_save(uuid, text, date, date, text, text, boolean, text, uuid[]) from public, anon;
revoke all on function public.holiday_delete(uuid) from public, anon;
revoke all on function public.shop_item_photo(uuid, text) from public, anon;
grant execute on function public.edit_payment(uuid, numeric, text, date, uuid, uuid, text), public.edit_fee(uuid, date, date, numeric, numeric, text),
  public.fee_due_remove(uuid, text, text, numeric, text, date, uuid, text), public.holiday_save(uuid, text, date, date, text, text, boolean, text, uuid[]),
  public.holiday_delete(uuid), public.shop_item_photo(uuid, text) to authenticated;

-- Done. You should see "Success. No rows returned".
