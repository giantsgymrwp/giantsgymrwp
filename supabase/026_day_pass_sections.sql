-- =====================================================================
-- Giants Gym: separate day pass prices for Gents and Ladies
--   • day_pass_price stays the Gents price; day_pass_price_ladies is new.
--   • The gents receptionist sells Gents day passes, the ladies
--     receptionist Ladies day passes; the administrator / manager pick.
--   • Set both prices in Plans & Fees → Day pass.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 016 first. Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists day_pass_price_ladies numeric(10,2) check (day_pass_price_ladies >= 0);
-- start the ladies price at the current price
update public.gyms set day_pass_price_ladies = day_pass_price where day_pass_price_ladies is null;

-- Managers may change both day pass prices (like the admission fee)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'admission_fee', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;
drop trigger if exists gyms_guard on public.gyms;
create trigger gyms_guard before update on public.gyms for each row execute function public.guard_gym();

-- Done. You should see "Success. No rows returned".
