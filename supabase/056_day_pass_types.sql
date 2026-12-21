-- 056: More than one day pass price (Regular, Student, With trainer …)
--   • The administrator or a manager adds day pass types in Plans & Fees → Day pass,
--     each with a price and the section it's for (Gents, Ladies or both).
--   • Receptionists pick the type in the Day pass window; the price fills in and the
--     type shows on the receipt and in Payments → Other income.
-- Run after 033. Safe to run more than once.

alter table public.gyms add column if not exists day_pass_types jsonb not null default '[]'::jsonb;
do $$ begin
  alter table public.gyms add constraint gyms_day_pass_types check (jsonb_typeof(day_pass_types) = 'array' and jsonb_array_length(day_pass_types) <= 20);
exception when duplicate_object then null; end $$;

-- managers may change the day pass types too (like the day pass prices)
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'section_hours', 'admission_fee', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies', 'day_pass_types'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;
