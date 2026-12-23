-- 069: fingerprints disappearing the day after a member is registered
-- Safe to run again.
--
-- 1. "Valid on the machine" used to mean "has a plan that has started and not ended". A member whose
--    fingerprint was scanned before their plan was entered (or whose plan starts on a later date) was
--    therefore treated as expired, and the next sync took their fingerprint off the machine.
--    Now a member stays on when:
--      - their latest started plan has not ended (plus the gym's grace days), or
--      - they have a plan that starts in the future (paid ahead), or
--      - they have no plan yet and joined in the last 14 days (time for the desk to enter it).
-- 2. Registrations waiting for approval were deleted from the machine (with their fingerprints).
--    They are now left on the machine until they are approved or rejected.

create or replace function public.bio_member_valid(m members) returns boolean
language sql stable security definer set search_path = public as $$
  with d as (select (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date as today),
  s as (select max(end_date) filter (where start_date <= d.today) as last_end,
               bool_or(start_date > d.today) as ahead,
               count(*) as n
          from subscriptions, d where member_id = m.id and not cancelled)
  select case
    when s.n = 0 then coalesce(m.join_date, d.today) >= d.today - 14
    when s.ahead then true
    else coalesce(s.last_end, date '1900-01-01') >= d.today - coalesce((select bio_grace_days from gyms where id = m.gym_id), 0)
  end
  from d, s
$$;
revoke all on function public.bio_member_valid(members) from public, anon, authenticated;

create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'off_method', bio_off_method_now(dev.gym_id),
    'users',
      (select coalesce(jsonb_agg(u order by (u->>'id')::int), '[]'::jsonb) from (
         select jsonb_build_object('id', s.bio_id, 'name', s.full_name, 'on', true, 'staff', true)
                || case when s.bio_admin is null then '{}'::jsonb else jsonb_build_object('admin', s.bio_admin) end u
           from staff s
          where s.gym_id = dev.gym_id and s.active and s.bio_id is not null
         union all
         select jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'on', bio_member_valid(m)) from members m
          where m.gym_id = dev.gym_id and bio_member_keep(m)) x),
    'remove',
      (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (
         select s.bio_id i from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
         union select m.bio_id from members m where m.gym_id = dev.gym_id and m.bio_id is not null and not bio_member_keep(m)
                and coalesce(m.registration_status::text, 'approved') <> 'pending'   -- waiting for approval: leave them on the machine
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;
