-- 059: "Sync now" for the fingerprint machine, from the app
--   • The administrator or a manager taps Sync now (Settings → Biometric).
--   • The laptop program (GiantsGymSync 1.6) checks every 15 seconds whether a sync was asked for;
--     it then reads the machine straight away: new punches come in, and staff names, roles and
--     switched-off fingerprints go out. The app shows the result.
--   • The app also shows when the laptop program last checked in, so you can tell it's running.
-- Run after 051. Safe to run more than once.

alter table public.bio_devices add column if not exists last_poll   timestamptz;
alter table public.bio_devices add column if not exists sync_req    timestamptz;
alter table public.bio_devices add column if not exists sync_req_by uuid;
alter table public.bio_devices add column if not exists sync_done   timestamptz;
alter table public.bio_devices add column if not exists sync_result jsonb;

-- The administrator / a manager asks for a sync (all of this gym's machines, or one)
create or replace function public.bio_sync_now(p_device uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  update bio_devices set sync_req = now(), sync_req_by = auth.uid()
   where gym_id = my_gym_id() and (p_device is null or id = p_device);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.bio_sync_now(uuid) from public, anon;
grant execute on function public.bio_sync_now(uuid) to authenticated;

-- The laptop program: "anything to do?" (called every 15 seconds with the sync key)
create or replace function public.bio_poll(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not connected (Settings > Biometric)'; end if;
  update bio_devices set last_poll = now() where id = dev.id;
  return jsonb_build_object('sync', dev.sync_req is not null and (dev.sync_done is null or dev.sync_req > dev.sync_done));
end $$;
revoke all on function public.bio_poll(text) from public;
grant execute on function public.bio_poll(text) to anon, authenticated;

-- The laptop program: "done", with what happened
create or replace function public.bio_sync_done(p_key text, p_result jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not connected (Settings > Biometric)'; end if;
  update bio_devices set sync_done = now(), sync_result = coalesce(p_result, '{}'::jsonb), last_poll = now() where id = dev.id;
end $$;
revoke all on function public.bio_sync_done(text, jsonb) from public;
grant execute on function public.bio_sync_done(text, jsonb) to anon, authenticated;
