-- 061: Expired members really can't get in, even on machines that ignore "switched off"
--   Some ZKTeco machines keep accepting a fingerprint after the user is switched off.
--   • The app now notices this by itself: if a member the machine reported as switched off still
--     punches in, the gym is moved to the "take the fingerprint off" method.
--   • With that method the laptop (GiantsGymSync 1.7) takes an expired member's fingerprints off
--     the machine and keeps a copy ON THE LAPTOP ONLY (never sent to the app). When they renew,
--     it puts them back: no new scan needed.
--   • You can also choose the method yourself in Settings → Biometric.
--   • Settings → Biometric shows any expired member who is still switched on on the machine.
-- Run after 059. Safe to run more than once.

alter table public.gyms add column if not exists bio_off_method text not null default 'auto';
do $$ begin
  alter table public.gyms add constraint gyms_bio_off_method check (bio_off_method in ('auto', 'mark', 'remove'));
exception when duplicate_object then null; end $$;
alter table public.gyms add column if not exists bio_off_ignored_at timestamptz;

-- the method the laptop should use now
create or replace function public.bio_off_method_now(g uuid) returns text
language sql stable security definer set search_path = public as $$
  select case gy.bio_off_method when 'mark' then 'mark' when 'remove' then 'remove'
              else case when gy.bio_off_ignored_at is not null
                          or exists (select 1 from bio_devices d where d.gym_id = g and jsonb_typeof(d.last_info->'off_ignored') = 'array'
                                       and jsonb_array_length(d.last_info->'off_ignored') > 0)
                        then 'remove' else 'mark' end end
  from gyms gy where gy.id = g
$$;
revoke all on function public.bio_off_method_now(uuid) from public, anon, authenticated;

-- A punch from a member the machine itself reported as switched off (at its previous sync) = the machine ignores it
create or replace function public.bio_watch_off() returns trigger
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  if new.member_id is null or new.device_id is null then return new; end if;
  select * into dev from bio_devices where id = new.device_id;
  if dev.last_seen is null or new.punched_at <= dev.last_seen or jsonb_typeof(dev.last_info->'users') <> 'array' then return new; end if;
  if exists (select 1 from jsonb_array_elements(dev.last_info->'users') u
              where (u->>'id') ~ '^[0-9]{1,9}$' and (u->>'id')::int = new.bio_id and coalesce((u->>'off')::boolean, false)) then
    update gyms set bio_off_ignored_at = now() where id = new.gym_id and bio_off_ignored_at is null;
  end if;
  return new;
end $$;
drop trigger if exists bio_punches_watch_off on public.bio_punches;
create trigger bio_punches_watch_off after insert on public.bio_punches for each row execute function public.bio_watch_off();

-- The staff and member list for the laptop, now with the method to use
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
         union select r.bio_id from bio_retired r where r.gym_id = dev.gym_id) x
       where not exists (select 1 from staff o where o.gym_id = dev.gym_id and o.active and o.bio_id = x.i)
         and not exists (select 1 from members o where o.gym_id = dev.gym_id and o.bio_id = x.i and bio_member_keep(o))));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

-- The administrator / a manager chooses the method (auto = switch off, and take the finger off if the machine ignores it)
create or replace function public.bio_set_off_method(p_method text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  if p_method not in ('auto', 'mark', 'remove') then raise exception 'Unknown method'; end if;
  update gyms set bio_off_method = p_method, bio_off_ignored_at = case when p_method = 'auto' then null else bio_off_ignored_at end where id = my_gym_id();
end $$;
revoke all on function public.bio_set_off_method(text) from public, anon;
grant execute on function public.bio_set_off_method(text) to authenticated;

-- For Settings → Biometric: members whose fingerprint should be off, and what the machine last said about them
create or replace function public.bio_off_check() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_boss() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  return jsonb_build_object(
    'method', (select bio_off_method from gyms where id = g),
    'method_now', bio_off_method_now(g),
    'ignored_at', (select bio_off_ignored_at from gyms where id = g),
    'synced_at', d.last_seen,
    'laptop_version', d.last_info->>'app_version',
    'switch_off_setting', d.last_info->'switch_off_setting',
    'expired', (select coalesce(jsonb_agg(jsonb_build_object('id', m.bio_id, 'name', m.full_name, 'code', m.member_code,
                    'state', case when u.v is null then 'missing'
                                  when coalesce((u.v->>'off')::boolean, false) or coalesce((u.v->>'kept')::boolean, false) then 'off'
                                  else 'on' end) order by m.full_name), '[]'::jsonb)
                from members m
                left join lateral (select x v from jsonb_array_elements(coalesce(d.last_info->'users', '[]'::jsonb)) x
                                    where (x->>'id') ~ '^[0-9]{1,9}$' and (x->>'id')::int = m.bio_id limit 1) u on true
               where m.gym_id = g and bio_member_keep(m) and not bio_member_valid(m)));
end $$;
revoke all on function public.bio_off_check() from public, anon;
grant execute on function public.bio_off_check() to authenticated;

-- Fingerprint status for the Members list: a finger kept on the laptop counts as "switched off"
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
              from jsonb_array_elements(d.last_info->'users') u
             where (u->>'id') ~ '^[0-9]{1,9}$' and (coalesce((u->>'off')::boolean, false) or coalesce((u->>'kept')::boolean, false))));
end $$;
revoke all on function public.bio_fp_status() from public, anon;
grant execute on function public.bio_fp_status() to authenticated;

notify pgrst, 'reload schema';
