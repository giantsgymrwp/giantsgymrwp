-- 049: Link to the clinic app (Dr Rasheed Wellness Clinic)
--   • Settings > Giants Plus > Clinic app link: make a link key (shown once) and paste it into the
--     clinic app (Settings > Giants Gym link). Only the administrator can make or remove it.
--   • With the key, the clinic app reads members' "Clinic consultation" requests (name, phone, age,
--     membership, latest weight, health notes) and answers them: the reply reaches the member's app.
--   • Nothing else in the gym app can be read with the key.
-- Run after 048. Safe to run more than once.

create table if not exists public.clinic_links (
  gym_id     uuid primary key references public.gyms(id) on delete cascade,
  key_hash   text not null unique,
  key_hint   text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  last_seen  timestamptz
);
alter table public.clinic_links enable row level security;   -- no policies: only through the functions below
grant all on public.clinic_links to service_role;

create or replace function public.clinic_link_new() returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can link the clinic app' using errcode = '42501'; end if;
  k := 'gc_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into clinic_links (gym_id, key_hash, key_hint) values (my_gym_id(), encode(sha256(convert_to(k, 'UTF8')), 'hex'), right(k, 4))
  on conflict (gym_id) do update set key_hash = excluded.key_hash, key_hint = excluded.key_hint, created_at = now(), created_by = auth.uid(), last_seen = null;
  return k;   -- shown once; only its fingerprint is kept
end $$;
revoke all on function public.clinic_link_new() from public, anon;
grant execute on function public.clinic_link_new() to authenticated;

create or replace function public.clinic_link_off() returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can do this' using errcode = '42501'; end if;
  delete from clinic_links where gym_id = my_gym_id();
end $$;
revoke all on function public.clinic_link_off() from public, anon;
grant execute on function public.clinic_link_off() to authenticated;

create or replace function public.clinic_link_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_boss() then null else
    (select jsonb_build_object('linked', true, 'hint', key_hint, 'created_at', created_at, 'last_seen', last_seen)
       from clinic_links where gym_id = my_gym_id()) end
$$;
revoke all on function public.clinic_link_status() from public, anon;
grant execute on function public.clinic_link_status() to authenticated;

-- which gym a key belongs to (and note that the clinic app was here)
create or replace function public.clinic_key_gym(p_key text) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  update clinic_links set last_seen = now()
   where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex')
  returning gym_id into g;
  if g is null then raise exception 'This gym link key is not recognised. Make a new one in the gym app (Settings > Giants Plus).' using errcode = '28000'; end if;
  return g;
end $$;
revoke all on function public.clinic_key_gym(text) from public, anon, authenticated;

-- ---------- For the clinic app ----------
create or replace function public.clinic_consults(p_key text, p_status text default 'new') returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := clinic_key_gym(p_key); tz text;
begin
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  return jsonb_build_object(
    'gym', (select name from gyms where id = g),
    'new', (select count(*) from member_requests where gym_id = g and kind = 'consult' and status = 'new'),
    'items', (select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) from (
      select jsonb_build_object(
        'id', r.id, 'created_at', r.created_at, 'status', r.status, 'note', r.note, 'reply', r.reply, 'handled_at', r.handled_at,
        'member', jsonb_build_object(
          'name', m.full_name, 'code', m.member_code, 'phone', m.phone, 'section', m.section, 'gender', m.gender,
          'age', case when m.date_of_birth is not null then extract(year from age(m.date_of_birth))::int end,
          'joined', m.join_date, 'pt', coalesce(m.pt_active, false),
          'plan', st.plan_name, 'plan_status', st.status, 'days_left', st.days_left,
          'weight', w.weight_kg, 'height', w.height_cm, 'weighed_on', w.measured_on,
          'health', case when h.member_id is not null then jsonb_strip_nulls(jsonb_build_object(
              'bp', nullif(h.blood_pressure, ''), 'conditions', nullif(h.conditions, ''), 'injuries', nullif(h.injuries, ''),
              'medications', nullif(h.medications, ''))) end,
          'visits_30d', (select count(*) from attendance a where a.member_id = m.id and a.checked_in_at > now() - interval '30 days'))
      ) x
      from member_requests r
      join members m on m.id = r.member_id
      left join member_status st on st.member_id = m.id
      left join health_screening h on h.member_id = m.id
      left join lateral (select weight_kg, height_cm, measured_on from measurements where member_id = m.id order by measured_on desc, created_at desc limit 1) w on true
      where r.gym_id = g and r.kind = 'consult'
        and (coalesce(p_status, 'all') = 'all' or r.status = p_status)
      order by r.created_at desc
      limit 200) q));
end $$;
revoke all on function public.clinic_consults(text, text) from public;
grant execute on function public.clinic_consults(text, text) to anon, authenticated;

create or replace function public.clinic_consult_update(p_key text, p_id uuid, p_status text, p_reply text default null) returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := clinic_key_gym(p_key); r member_requests;
begin
  select * into r from member_requests where id = p_id and gym_id = g and kind = 'consult';
  if not found then raise exception 'Request not found'; end if;
  if p_status not in ('new', 'done', 'declined') then raise exception 'Unknown status'; end if;
  update member_requests
     set status = p_status, reply = coalesce(left(nullif(trim(coalesce(p_reply, '')), ''), 500), case when p_status = 'new' then null else reply end),
         handled_by = null, handled_at = case when p_status = 'new' then null else now() end
   where id = r.id;
end $$;
revoke all on function public.clinic_consult_update(text, uuid, text, text) from public;
grant execute on function public.clinic_consult_update(text, uuid, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
