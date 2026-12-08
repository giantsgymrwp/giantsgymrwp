-- =====================================================================
-- Giants Gym: give Supabase's own server account (used by the
-- gym-staff-admin function) access to the gym tables.
-- Fixes "Only the gym owner can manage logins (code 403)" when adding staff.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again.
-- =====================================================================
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Tables added later get the same access automatically
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
