-- =====================================================================
-- Giants Gym: delete a member for good (administrator only)
--   "Remove" in the app only hides a member (they can be restored).
--   This deletes the member and everything about them: memberships,
--   payments, check-ins, health form, reminders. Cancelled-receipt records,
--   other income and scanned forms are kept, without the link to the member.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

create or replace function public.delete_member(p_member uuid, p_confirm text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; n_pay int; amt numeric;
begin
  if not is_owner() then raise exception 'Only the administrator can delete a member for good'; end if;
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if upper(trim(coalesce(p_confirm, ''))) <> 'DELETE' then raise exception 'Type DELETE to confirm'; end if;
  select count(*), coalesce(sum(amount), 0) into n_pay, amt from payments where member_id = m.id;
  delete from members where id = m.id;
  return jsonb_build_object('full_name', m.full_name, 'member_code', m.member_code, 'payments', n_pay, 'amount', amt);
end $$;
revoke all on function public.delete_member(uuid, text) from public, anon;
grant execute on function public.delete_member(uuid, text) to authenticated;

-- Done. You should see "Success. No rows returned".
