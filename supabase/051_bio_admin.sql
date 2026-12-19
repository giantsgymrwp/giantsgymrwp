-- =====================================================================
-- Giants Gym: choose each staff member's role on the fingerprint machine from the app
--   • Settings > Biometric > Staff on the machine: Normal user or Super admin.
--   • The laptop program (version 1.5) applies it on the machine at the next sync (about 2 minutes).
--   • Only the administrator can change it. Staff with no choice made keep whatever role
--     they have on the machine now.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 038-045 first. Safe to run again.)
-- =====================================================================

alter table public.staff add column if not exists bio_admin boolean;   -- null = leave as on the machine

create or replace function public.bio_set_admin(p_staff uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s staff;
begin
  if my_gym_id() is null or not is_owner() then
    raise exception 'Only the administrator can change who is a super admin on the machine' using errcode = '42501';
  end if;
  select * into s from staff where id = p_staff and gym_id = my_gym_id();
  if not found then raise exception 'Staff member not found'; end if;
  if s.bio_id is null then raise exception 'Give % a Machine ID first', s.full_name; end if;
  update staff set bio_admin = p_admin where id = s.id;
end $$;
revoke all on function public.bio_set_admin(uuid, boolean) from public, anon;
grant execute on function public.bio_set_admin(uuid, boolean) to authenticated;

-- The list the laptop asks for: staff now say whether they should be a super admin
create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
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

notify pgrst, 'reload schema';
