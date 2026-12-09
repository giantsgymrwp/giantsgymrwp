-- =====================================================================
-- Giants Gym: keep the gym's paper receipt number and date with each member
--   Typed in Members → New registration → Membership details
--   (and read from scanned paper forms). Shown on the member's page and
--   receipt.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.members add column if not exists paper_receipt_no text;
alter table public.members add column if not exists paper_receipt_date date;
create index if not exists members_paper_receipt_idx on public.members (gym_id, paper_receipt_no);

-- Done. You should see "Success. No rows returned".
