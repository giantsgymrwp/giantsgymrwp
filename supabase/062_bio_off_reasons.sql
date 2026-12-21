-- 062: Expired members on the machine: who was taken off, and why someone's fingerprint still works.
-- bio_off_check now returns, for each expired member, what the machine reported (fingerprints, admin,
-- switched off, taken off) and the laptop's reason if it could not take the fingerprint off (sync 1.8).
-- Safe to run more than once. Needs 061.

create or replace function public.bio_off_check() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d bio_devices;
begin
  if g is null or not is_boss() then return null; end if;
  select * into d from bio_devices where gym_id = g and jsonb_typeof(last_info->'users') = 'array' order by last_seen desc nulls last limit 1;
  return jsonb_build_object(
    'v', 2,
    'method', (select bio_off_method from gyms where id = g),
    'method_now', bio_off_method_now(g),
    'ignored_at', (select bio_off_ignored_at from gyms where id = g),
    'synced_at', d.last_seen,
    'laptop_version', d.last_info->>'app_version',
    'switch_off_setting', d.last_info->'switch_off_setting',
    'park_error', d.last_info->>'park_error',
    'expired', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', m.bio_id, 'name', m.full_name, 'code', m.member_code, 'section', m.section,
                    'end', (select max(s.end_date) from subscriptions s where s.member_id = m.id and not s.cancelled),
                    'on_machine', u.v is not null,
                    'fp', case when u.v is null then null else (u.v->>'fp')::int end,
                    'admin', coalesce((u.v->>'admin')::boolean, false),
                    'off', coalesce((u.v->>'off')::boolean, false),
                    'kept', coalesce((u.v->>'kept')::boolean, false),
                    'fail', d.last_info->'park_failed'->>(m.bio_id::text),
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

notify pgrst, 'reload schema';
