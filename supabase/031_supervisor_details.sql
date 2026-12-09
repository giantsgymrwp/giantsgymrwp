-- =====================================================================
-- Giants Gym: medical supervisor details for printed plans
--   Your name, credentials and clinic details, printed on every approved
--   workout plan. Set them in Settings → Medical supervisor.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Safe to run again.)
-- =====================================================================

alter table public.gyms add column if not exists supervisor jsonb not null default '{}'::jsonb;

-- Done. You should see "Success. No rows returned".
