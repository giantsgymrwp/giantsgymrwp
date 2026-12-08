-- =====================================================================
-- Giants Gym: Day pass
--   • A day pass price in Plans & Fees (the administrator or manager sets it).
--   • Day passes are sold from the big "Day pass" button and saved as
--     Other income in Payments, with the visitor's name and phone.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-015 first. Safe to run again.)
-- =====================================================================

alter table public.gyms  add column if not exists day_pass_price numeric(10,2) not null default 0 check (day_pass_price >= 0);
alter table public.sales add column if not exists visitor_name  text;
alter table public.sales add column if not exists visitor_phone text;

-- Gym settings: managers may also change the day pass price (like the admission fee)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'admission_fee', 'next_member_no', 'day_pass_price'];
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
