-- =====================================================================
-- Giants Gym: receptionists must type the paper receipt number when renewing a member
--   • On by default. The administrator can switch it off in Settings > Front desk.
--   • Applies to receptionists and trainers; the administrator and managers can still leave it blank.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (Safe to run again.)
-- =====================================================================
alter table public.gyms add column if not exists renew_paper_required boolean not null default true;
notify pgrst, 'reload schema';
