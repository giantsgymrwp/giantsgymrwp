-- =====================================================================
-- 106: "Sync now" goes to the gym phone when the laptop is off.
--   Laptop on: as before. Laptop off: the phone reads the machine at once, sends the punches, then goes back to waiting.
--   Laptop went off a moment ago: the app waits a minute for it, then asks the phone.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (104 first.) Safe to run again.
-- =====================================================================
do $$ begin
  if to_regprocedure('public.bio_backup_go(uuid)') is null then raise exception 'Run 104_gym_phone.sql first'; end if;
end $$;

-- p_late: asked again after a minute, because the laptop didn't answer
create or replace function public.bio_sync_ask(p_late boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); lap timestamptz; ph timestamptz; dest text; asked timestamptz;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  select max(last_poll) filter (where not is_backup), max(last_poll) filter (where is_backup), max(sync_req) filter (where not is_backup)
    into lap, ph, asked from bio_devices where gym_id = g;
  -- both programs check in all the time (laptop every 15 seconds, phone every 30); a sync in progress can take a minute
  dest := case when lap > now() - interval '90 seconds' and not (coalesce(p_late, false) and lap < asked) then 'laptop'
               when ph > now() - interval '3 minutes' then 'phone' else 'none' end;
  update bio_devices set sync_req = now(), sync_req_by = auth.uid()
   where gym_id = g and is_backup = (dest = 'phone') and not (coalesce(p_late, false) and dest <> 'phone');
  return jsonb_build_object('to', dest, 'at', now(), 'laptop', lap, 'phone', ph);
end $$;
revoke all on function public.bio_sync_ask(boolean) from public, anon;
grant execute on function public.bio_sync_ask(boolean) to authenticated;

create or replace function public.bio_poll(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices; go boolean; want boolean;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not connected (Settings > Biometric)'; end if;
  update bio_devices set last_poll = now() where id = dev.id;
  want := dev.sync_req is not null and (dev.sync_done is null or dev.sync_req > dev.sync_done);
  if dev.is_backup then want := want and dev.sync_req > now() - interval '5 minutes'; end if;      -- an old request is not acted on later
  go := not dev.is_backup or want or bio_backup_go(dev.gym_id);
  return jsonb_build_object('sync', want, 'backup', dev.is_backup, 'go', go);
end $$;
revoke all on function public.bio_poll(text) from public;
grant execute on function public.bio_poll(text) to anon, authenticated;

notify pgrst, 'reload schema';
select 'Done. Sync now uses the gym phone when the laptop is off.' as result;
