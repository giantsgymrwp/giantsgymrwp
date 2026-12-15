-- 043: Send staff from the app to the fingerprint machine
--   • The laptop sync program asks for the staff list (name + Machine ID) and writes it into the K50,
--     so nobody has to type names on the machine. Only the fingerprint is scanned at the machine.
--   • Staff who are switched off (left) are removed from the machine, so they can no longer punch.
--   • "Give Machine IDs" numbers everyone who does not have one yet.
-- Run after 038. Safe to run more than once.

-- ---------- Staff list for the machine (called by the laptop with the sync key) ----------
create or replace function public.bio_roster(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare dev bio_devices;
begin
  select * into dev from bio_devices where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  if not found then raise exception 'This sync key is not recognised. Make a new key in Settings > Biometric.' using errcode = '28000'; end if;
  return jsonb_build_object(
    'users', (select coalesce(jsonb_agg(jsonb_build_object('id', s.bio_id, 'name', s.full_name) order by s.bio_id), '[]'::jsonb)
                from staff s where s.gym_id = dev.gym_id and s.active and s.bio_id is not null),
    'remove', (select coalesce(jsonb_agg(s.bio_id order by s.bio_id), '[]'::jsonb)
                 from staff s where s.gym_id = dev.gym_id and not s.active and s.bio_id is not null
                   and not exists (select 1 from staff o where o.gym_id = s.gym_id and o.active and o.bio_id = s.bio_id)));
end $$;
revoke all on function public.bio_roster(text) from public;
grant execute on function public.bio_roster(text) to anon, authenticated;

-- ---------- Number everyone without a Machine ID (owner / manager) ----------
create or replace function public.bio_autonumber() returns integer
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); nxt int; r record; n int := 0;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  -- next number after the highest one in use: by staff, seen punching, or already on a machine
  -- (so a new number never lands on someone already enrolled there with their own fingerprint)
  select greatest(coalesce((select max(bio_id) from staff where gym_id = g), 0),
                  coalesce((select max(bio_id) from bio_punches where gym_id = g), 0),
                  coalesce((select max((u->>'id')::int) from bio_devices d, jsonb_array_elements(case when jsonb_typeof(d.last_info->'users') = 'array' then d.last_info->'users' else '[]'::jsonb end) u
                             where d.gym_id = g and (u->>'id') ~ '^[0-9]{1,9}$'), 0)) + 1 into nxt;
  for r in select id from staff where gym_id = g and active and bio_id is null
           and role <> 'owner' order by created_at, full_name loop
    update staff set bio_id = nxt where id = r.id;
    nxt := nxt + 1; n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.bio_autonumber() from public, anon;
grant execute on function public.bio_autonumber() to authenticated;

notify pgrst, 'reload schema';
