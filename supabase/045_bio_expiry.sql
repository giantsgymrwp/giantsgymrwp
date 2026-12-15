-- 045: Fingerprint follows the membership plan
--   • When a member's plan ends, their fingerprint is switched OFF on the machine (the scan is kept).
--     When they renew, it switches back ON by itself — no new scan needed.
--   • Optional grace days after the end date (Settings > Biometric), 0 by default.
--   • Members with no plan yet are on the machine but switched off until their first plan.
--   • After 90 days without renewing they are taken off the machine (as before, to keep space).
-- Run after 044. Safe to run more than once.

alter table public.gyms add column if not exists bio_grace_days integer not null default 0;
do $$ begin
  alter table public.gyms add constraint gyms_bio_grace_chk check (bio_grace_days between 0 and 30);
exception when duplicate_object then null; end $$;

-- Is the member's fingerprint allowed today?
create or replace function public.bio_member_valid(m members) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select max(s.end_date) from subscriptions s where s.member_id = m.id and not s.cancelled and s.start_date <= d.today), date '1900-01-01')
         >= d.today - (select bio_grace_days from gyms where id = m.gym_id)
  from (select (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date as today) d
$$;
revoke all on function public.bio_member_valid(members) from public, anon, authenticated;

create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'users',
      (select coalesce(jsonb_agg(u order by (u->>'id')::int), '[]'::jsonb) from (
         select jsonb_build_object('id', s.bio_id, 'name', s.full_name, 'on', true) u from staff s
          where s.gym_id = dev.gym_id and s.active and s.bio_id is not null
         union all
         select jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'on', bio_member_valid(m)) from members m
          where m.gym_id = dev.gym_id and bio_member_keep(m)) x),
    'remove',
      (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (
         select s.bio_id i from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
         union select m.bio_id from members m where m.gym_id = dev.gym_id and m.bio_id is not null and not bio_member_keep(m)
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

-- Grace days (owner / manager)
create or replace function public.bio_set_grace(p_days integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if p_days is null or p_days < 0 or p_days > 30 then raise exception 'Use 0 to 30 days'; end if;
  update gyms set bio_grace_days = p_days where id = my_gym_id();
end $$;
revoke all on function public.bio_set_grace(integer) from public, anon;
grant execute on function public.bio_set_grace(integer) to authenticated;

-- Fingerprint status for the desk now also says whose fingerprint is switched off
create or replace function public.bio_fp_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_staff() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  if not found then return jsonb_build_object('connected', exists (select 1 from bio_devices where gym_id = g),
                                              'grace', (select bio_grace_days from gyms where id = g)); end if;
  return jsonb_build_object('connected', true, 'synced_at', d.last_seen, 'grace', (select bio_grace_days from gyms where id = g),
    'fp', (select coalesce(jsonb_object_agg(u->>'id', coalesce((u->>'fp')::int, -1)), '{}'::jsonb)
             from jsonb_array_elements(d.last_info->'users') u where (u->>'id') ~ '^[0-9]{1,9}$'),
    'off', (select coalesce(jsonb_agg((u->>'id')::int), '[]'::jsonb)
              from jsonb_array_elements(d.last_info->'users') u where (u->>'id') ~ '^[0-9]{1,9}$' and (u->>'off')::boolean));
end $$;
revoke all on function public.bio_fp_status() from public, anon;
grant execute on function public.bio_fp_status() to authenticated;

notify pgrst, 'reload schema';
