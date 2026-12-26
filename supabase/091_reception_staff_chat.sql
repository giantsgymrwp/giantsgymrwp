-- =====================================================================
-- Giants Gym: Gym Reception chat for members, and chats between staff
--   1. Members with Giants Plus can message "Gym Reception". Gents' messages go only to the gents'
--      reception and ladies' only to the ladies'. The administrator and managers can see both.
--      Trainers can't, and reception still can't see members' chats with their trainer.
--      Ready-made questions the member can tap; the administrator or a manager can change them.
--   2. Staff: private one-to-one chats, and an "All staff" group. A one-to-one chat can be read only
--      by the two people in it.
--   3. Photos, live delivery and "Seen" in both.
--   4. "Message reception" becomes a Giants Plus item that can be switched on or off in Settings.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 087, 089 and 090 first. Safe to run again. If you ever run 087 again, run 089, 090 and this after it.)
-- =====================================================================

/* ---------------- Giants Plus: the new item ---------------- */
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member
              and (gym_id = my_gym_id() or user_id = auth.uid() or auth.uid() is null)),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today, plus_blocked_why(m.id) as why, m.is_self,
                      case when m.is_self then null else m.plus_off_at end as off_at
                 from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       next as (select max(end_date) as until from member_plus where member_id = p_member
                   and created_at > coalesce((select off_at from cfg), '-infinity')),
       f as (select cfg.off_at is null and coalesce((cfg.c->>'free')::boolean, true)
                    and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today) as free from cfg)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', f.free,
    'free_until', case when cfg.off_at is null then nullif(cfg.c->>'free_until', '') end,
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'nutrition', coalesce((cfg.c->>'nutrition')::boolean, true),
    'lifts', coalesce((cfg.c->>'lifts')::boolean, true),
    'diet', coalesce((cfg.c->>'diet')::boolean, true),
    'coach', coalesce((cfg.c->>'coach')::boolean, true),
    'desk', coalesce((cfg.c->>'desk')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'blocked', cfg.why,
    'off', cfg.off_at is not null,
    'on', cfg.is_self or (cfg.why is null and (f.free or coalesce(paid.until >= cfg.today, false))))
  from cfg, paid, next, f
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true),
    'nutrition', coalesce((p->>'nutrition')::boolean, true),
    'lifts', coalesce((p->>'lifts')::boolean, true),
    'diet', coalesce((p->>'diet')::boolean, true),
    'coach', coalesce((p->>'coach')::boolean, true),
    'desk', coalesce((p->>'desk')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

alter table public.gyms add column if not exists desk_questions text[];
insert into public.notification_kinds (kind, default_roles, personal) values
  ('desk_message', '{front_desk}', false), ('staff_message', '{}', true)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

/* =====================================================================
   1. members <-> Gym Reception
   ===================================================================== */
create table if not exists public.desk_messages (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  from_member boolean not null,
  staff_id    uuid references public.staff(id) on delete set null,
  body        text not null default '',
  photo_path  text unique,
  gone        boolean not null default false,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  check (length(body) <= 1000 and (length(trim(body)) > 0 or photo_path is not null or gone))
);
create index if not exists desk_messages_idx on public.desk_messages (member_id, created_at desc);
alter table public.desk_messages enable row level security;
revoke all on public.desk_messages from anon, authenticated;
grant select on public.desk_messages to authenticated;          -- reading only; writing is through the functions below

-- the reception of this member's own section, the administrator and managers
create or replace function public.rec_ok(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = p_member and m.gym_id = my_gym_id()
    and (is_boss() or (has_role('{front_desk}') and (my_section() is null or m.section is null or my_section() = m.section))))
$$;
create or replace function public.my_desk_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_member_id() is not null and plus_allows(my_member_id(), 'desk'), false)
$$;
revoke all on function public.rec_ok(uuid), public.my_desk_ok() from public, anon;
grant execute on function public.rec_ok(uuid), public.my_desk_ok() to authenticated;
drop policy if exists dm_staff on public.desk_messages;  drop policy if exists dm_member on public.desk_messages;
create policy dm_staff on public.desk_messages for select to authenticated using (gym_id = my_gym_id() and rec_ok(member_id));
create policy dm_member on public.desk_messages for select to authenticated using (member_id = my_member_id() and my_desk_ok());

/* =====================================================================
   2. staff <-> staff.  room: 'all', or the two people's ids in order, joined by '_'
   ===================================================================== */
create table if not exists public.staff_messages (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  room       text not null,
  staff_id   uuid references public.staff(id) on delete set null,
  body       text not null default '',
  photo_path text unique,
  gone       boolean not null default false,
  created_at timestamptz not null default now(),
  check (length(body) <= 1000 and (length(trim(body)) > 0 or photo_path is not null or gone))
);
create index if not exists staff_messages_idx on public.staff_messages (gym_id, room, created_at desc);
create table if not exists public.staff_reads (
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  room     text not null,
  staff_id uuid not null references public.staff(id) on delete cascade,
  read_at  timestamptz not null default now(),
  primary key (staff_id, room)
);
-- gym_id must stay out of the key: with both in it, Supabase sees a second link between staff and gyms and refuses staff queries that ask for the gym
alter table public.staff_reads drop constraint if exists staff_reads_pkey;
alter table public.staff_reads add constraint staff_reads_pkey primary key (staff_id, room);
alter table public.staff_messages enable row level security;  alter table public.staff_reads enable row level security;
revoke all on public.staff_messages, public.staff_reads from anon, authenticated;
grant select on public.staff_messages, public.staff_reads to authenticated;

create or replace function public.staff_room_ok(p_room text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare a uuid; b uuid; me uuid := auth.uid();
begin
  if my_gym_id() is null then return false; end if;
  if p_room = 'all' then return true; end if;
  if p_room !~ '^[0-9a-f-]{36}_[0-9a-f-]{36}$' then return false; end if;
  a := split_part(p_room, '_', 1)::uuid; b := split_part(p_room, '_', 2)::uuid;
  return a < b and me in (a, b) and exists (select 1 from staff where id = case when a = me then b else a end and gym_id = my_gym_id());
exception when invalid_text_representation then return false;
end $$;
revoke all on function public.staff_room_ok(text) from public, anon;
grant execute on function public.staff_room_ok(text) to authenticated;
drop policy if exists sm_read on public.staff_messages;  drop policy if exists sr_read on public.staff_reads;
create policy sm_read on public.staff_messages for select to authenticated using (gym_id = my_gym_id() and staff_room_ok(room));
create policy sr_read on public.staff_reads for select to authenticated using (gym_id = my_gym_id() and staff_room_ok(room));

/* =====================================================================
   3. photos: same private bucket.  gym/desk/member/name.jpg  and  gym/staff/room/name.jpg
   ===================================================================== */
create or replace function public.room_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; k text; r text;
begin
  if p_name !~ '^[0-9a-f-]{36}/(desk|staff)/[0-9a-z_-]{3,73}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; k := split_part(p_name, '/', 2); r := split_part(p_name, '/', 3);
  if k = 'staff' then return coalesce(g = my_gym_id() and staff_room_ok(r), false); end if;
  if not exists (select 1 from members where id = r::uuid and gym_id = g) then return false; end if;
  return coalesce((r::uuid = my_member_id() and my_desk_ok()) or (g = my_gym_id() and rec_ok(r::uuid)), false);
exception when invalid_text_representation then return false;
end $$;
create or replace function public.room_photo_used(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from desk_messages where photo_path = p_name) or exists (select 1 from staff_messages where photo_path = p_name)
$$;
create or replace function public.room_photo_add(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select room_photo_see(p_name) and (select count(*) from storage.objects o where o.bucket_id = 'chat-photos'
     and o.name like split_part(p_name, '/', 1) || '/' || split_part(p_name, '/', 2) || '/' || replace(split_part(p_name, '/', 3), '_', '\_') || '/%'
     and not room_photo_used(o.name)) < 10
$$;
create or replace function public.room_photo_del(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select room_photo_see(p_name) and (is_owner() or not room_photo_used(p_name)
    or exists (select 1 from desk_messages c where c.photo_path = p_name and ((c.from_member and c.member_id = my_member_id()) or (not c.from_member and c.staff_id = auth.uid())))
    or exists (select 1 from staff_messages c where c.photo_path = p_name and c.staff_id = auth.uid()))
$$;
revoke all on function public.room_photo_see(text), public.room_photo_used(text), public.room_photo_add(text), public.room_photo_del(text) from public, anon, authenticated;
grant execute on function public.room_photo_see(text), public.room_photo_add(text), public.room_photo_del(text) to authenticated;
drop policy if exists "room photos read" on storage.objects;  drop policy if exists "room photos add" on storage.objects;  drop policy if exists "room photos delete" on storage.objects;
create policy "room photos read" on storage.objects for select to authenticated using (bucket_id = 'chat-photos' and public.room_photo_see(name));
create policy "room photos add" on storage.objects for insert to authenticated with check (bucket_id = 'chat-photos' and public.room_photo_add(name));
create policy "room photos delete" on storage.objects for delete to authenticated using (bucket_id = 'chat-photos' and public.room_photo_del(name));
create or replace function public.room_photo_check(p_photo text, p_folder text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_photo is null then return; end if;
  if left(p_photo, length(p_folder) + 1) <> p_folder || '/' or not room_photo_see(p_photo) or room_photo_used(p_photo)
     or not exists (select 1 from storage.objects where bucket_id = 'chat-photos' and name = p_photo) then
    raise exception 'The photo didn’t arrive. Please send it again';
  end if;
end $$;
revoke all on function public.room_photo_check(text, text) from public, anon, authenticated;

create or replace function public.desk_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c desk_messages;
begin
  select * into c from desk_messages where id = p_id for update;
  if c.id is null or c.photo_path is null or not room_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update desk_messages set photo_path = null, body = '', gone = true where id = p_id;
end $$;
create or replace function public.staff_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c staff_messages;
begin
  select * into c from staff_messages where id = p_id for update;
  if c.id is null or c.photo_path is null or not room_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update staff_messages set photo_path = null, body = '', gone = true where id = p_id;
end $$;

/* ---------------- reception chat: the member's side ---------------- */
create or replace function public.member_desk() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; ok boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  ok := plus_allows(m.id, 'desk');
  if ok then update desk_messages set read_at = now() where member_id = m.id and not from_member and read_at is null; end if;
  return jsonb_build_object('on', ok, 'folder', m.gym_id::text || '/desk/' || m.id::text,
    'questions', (select to_jsonb(desk_questions) from gyms where id = m.gym_id),
    'items', case when ok then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_member, 'by', s.full_name, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from desk_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id) else '[]'::jsonb end);
end $$;

-- the last line of each of the member's chats, for their Messages page (marks nothing as read)
create or replace function public.member_chats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; c jsonb; d jsonb;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if plus_allows(m.id, 'coach') then
    select jsonb_build_object('last', case when gone then 'Photo deleted' else chat_words(body, photo_path) end, 'me', from_member, 'at', created_at,
      'new', (select count(*) from coach_messages where member_id = m.id and not from_member and read_at is null)) into c
      from coach_messages where member_id = m.id order by created_at desc limit 1;
  end if;
  if plus_allows(m.id, 'desk') then
    select jsonb_build_object('last', case when gone then 'Photo deleted' else chat_words(body, photo_path) end, 'me', from_member, 'at', created_at,
      'new', (select count(*) from desk_messages where member_id = m.id and not from_member and read_at is null)) into d
      from desk_messages where member_id = m.id order by created_at desc limit 1;
  end if;
  return jsonb_build_object('trainer', (select full_name from staff where id = m.pt_trainer and active), 'coach', c, 'desk', d);
end $$;

create or replace function public.member_desk_send(p_body text, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, ''));
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'desk') then raise exception 'Messages with reception are part of Giants Plus'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if (select count(*) from desk_messages where member_id = m.id and from_member and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That’s a lot of messages for one day. Please call the gym or ask at reception'; end if;
  perform room_photo_check(p_photo, m.gym_id::text || '/desk/' || m.id::text);
  insert into desk_messages (gym_id, member_id, from_member, photo_path, body) values (m.gym_id, m.id, true, p_photo, b);
  perform notify(m.gym_id, 'desk_message', 'Message for reception from ' || m.full_name, left(chat_words(b, p_photo), 120), 'desk:' || m.id,
                 'desk:' || m.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, null, m.section::text);
end $$;

/* ---------------- reception chat: the staff side ---------------- */
create or replace function public.desk_threads() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_boss() or has_role('{front_desk}')) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('member_id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section,
             'last', case when x.gone then 'Photo deleted' else chat_words(x.body, x.photo_path) end, 'me', not x.from_member, 'at', x.created_at, 'new', n.c) order by x.created_at desc), '[]'::jsonb)
    from members m
    join lateral (select * from desk_messages c where c.member_id = m.id order by c.created_at desc limit 1) x on true
    cross join lateral (select count(*) c from desk_messages c where c.member_id = m.id and c.from_member and c.read_at is null) n
   where m.gym_id = my_gym_id() and rec_ok(m.id));
end $$;

create or replace function public.desk_thread(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not rec_ok(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  -- "Seen" means reception saw it; the administrator looking in doesn't count
  if has_role('{front_desk}') then update desk_messages set read_at = now() where member_id = m.id and from_member and read_at is null; end if;
  return jsonb_build_object('name', m.full_name, 'code', m.member_code, 'section', m.section, 'folder', m.gym_id::text || '/desk/' || m.id::text,
    'login', coalesce(m.app_login, false), 'plus', plus_allows(m.id, 'desk'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', not x.from_member, 'mine', x.staff_id = auth.uid(), 'by', s.full_name, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from desk_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id));
end $$;

create or replace function public.desk_reply(p_member uuid, p_body text, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, ''));
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not rec_ok(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if not plus_allows(m.id, 'desk') then raise exception 'This member doesn’t have Giants Plus, so they can’t read messages in the app'; end if;
  perform room_photo_check(p_photo, m.gym_id::text || '/desk/' || m.id::text);
  insert into desk_messages (gym_id, member_id, from_member, staff_id, photo_path, body) values (m.gym_id, m.id, false, auth.uid(), p_photo, b);
  update desk_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  perform member_notify(m.id, 'desk_message', 'Message from Gym Reception', left(chat_words(b, p_photo), 120), 'desk',
                        'desk:' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;

-- the ready-made questions (empty: back to the app's own list)
create or replace function public.set_desk_questions(p text[]) returns void
language plpgsql security definer set search_path = public as $$
declare q text[];
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  select array_agg(left(trim(x), 120) order by o) into q from unnest(p) with ordinality t(x, o) where length(trim(x)) > 0;
  if cardinality(q) > 12 then raise exception 'Please keep it to 12 questions'; end if;
  update gyms set desk_questions = q where id = my_gym_id();
end $$;

/* ---------------- staff chats ---------------- */
create or replace function public.staff_rooms() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); me uuid := auth.uid();
begin
  if g is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (with r as (
      select 'all'::text as room, null::uuid as id, 'All staff'::text as name, null::text as role, null::text as section
      union all
      select case when s.id < me then s.id || '_' || me else me || '_' || s.id end, s.id, s.full_name, s.role::text, s.section::text
        from staff s where s.gym_id = g and s.active and s.id <> me)
    select jsonb_agg(jsonb_build_object('room', r.room, 'id', r.id, 'name', r.name, 'role', r.role, 'section', r.section,
        'last', case when x.gone then 'Photo deleted' else chat_words(x.body, x.photo_path) end, 'me', x.staff_id = me, 'by', case when r.room = 'all' and x.staff_id <> me then w.full_name end, 'at', x.created_at,
        'new', (select count(*) from staff_messages c where c.gym_id = g and c.room = r.room and c.staff_id is distinct from me
                 and c.created_at > coalesce((select read_at from staff_reads where gym_id = g and room = r.room and staff_id = me), (select created_at from staff where id = me), '-infinity')))
        order by x.created_at desc nulls last, (r.room = 'all') desc, r.name)
      from r left join lateral (select * from staff_messages c where c.gym_id = g and c.room = r.room order by c.created_at desc limit 1) x on true
             left join staff w on w.id = x.staff_id);
end $$;

create or replace function public.staff_room(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me uuid := auth.uid(); o staff;
begin
  if not staff_room_ok(p_room) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_room <> 'all' then select * into o from staff where gym_id = g and id::text in (split_part(p_room, '_', 1), split_part(p_room, '_', 2)) and id <> me; end if;
  -- only when there is something new, so that "Seen" doesn't go back and forth for ever
  if exists (select 1 from staff_messages c where c.gym_id = g and c.room = p_room and c.staff_id is distinct from me
              and c.created_at > coalesce((select read_at from staff_reads where gym_id = g and room = p_room and staff_id = me), '-infinity')) then
    insert into staff_reads (gym_id, room, staff_id, read_at) values (g, p_room, me, now()) on conflict (staff_id, room) do update set read_at = now();
  end if;
  return jsonb_build_object('name', case when p_room = 'all' then 'All staff' else o.full_name end, 'role', o.role, 'section', o.section, 'active', p_room = 'all' or coalesce(o.active, false),
    'folder', g::text || '/staff/' || p_room, 'people', case when p_room = 'all' then (select string_agg(full_name, ', ' order by full_name) from staff where gym_id = g and active) end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.staff_id = me, 'mine', x.staff_id = me, 'by', s.full_name, 'body', x.body, 'at', x.created_at, 'photo', x.photo_path, 'gone', x.gone,
        -- in the group: seen once everyone else has
        'read', not exists (select 1 from staff p where p.gym_id = g and p.active and p.id is distinct from x.staff_id and (p_room = 'all' or p.id = o.id) and p.created_at <= x.created_at
                  and not exists (select 1 from staff_reads r where r.gym_id = g and r.room = p_room and r.staff_id = p.id and r.read_at >= x.created_at))) order by x.created_at), '[]'::jsonb)
      from (select * from staff_messages where gym_id = g and room = p_room order by created_at desc limit 200) x left join staff s on s.id = x.staff_id));
end $$;

create or replace function public.staff_send(p_room text, p_body text, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); me staff; b text := trim(coalesce(p_body, '')); r record;
begin
  if not staff_room_ok(p_room) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into me from staff where id = auth.uid();
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if p_room <> 'all' and not exists (select 1 from staff where gym_id = g and active and id <> me.id and id::text in (split_part(p_room, '_', 1), split_part(p_room, '_', 2))) then
    raise exception 'This person no longer works here'; end if;
  perform room_photo_check(p_photo, g::text || '/staff/' || p_room);
  insert into staff_messages (gym_id, room, staff_id, photo_path, body) values (g, p_room, me.id, p_photo, b);
  for r in select id from staff where gym_id = g and active and id <> me.id and (p_room = 'all' or id::text in (split_part(p_room, '_', 1), split_part(p_room, '_', 2))) loop
    perform notify(g, 'staff_message', case when p_room = 'all' then me.full_name || ' to all staff' else 'Message from ' || me.full_name end, left(chat_words(b, p_photo), 120), 'staff:' || p_room,
                   'staff:' || p_room || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, r.id);
  end loop;
end $$;

revoke all on function public.desk_delete_photo(uuid), public.staff_delete_photo(uuid), public.member_desk(), public.member_chats(), public.member_desk_send(text, text), public.desk_threads(), public.desk_thread(uuid),
  public.desk_reply(uuid, text, text), public.set_desk_questions(text[]), public.staff_rooms(), public.staff_room(text), public.staff_send(text, text, text) from public, anon;
grant execute on function public.desk_delete_photo(uuid), public.staff_delete_photo(uuid), public.member_desk(), public.member_chats(), public.member_desk_send(text, text), public.desk_threads(), public.desk_thread(uuid),
  public.desk_reply(uuid, text, text), public.set_desk_questions(text[]), public.staff_rooms(), public.staff_room(text), public.staff_send(text, text, text) to authenticated;

/* ---------------- live ---------------- */
do $$ declare t text; begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['desk_messages', 'staff_messages', 'staff_reads'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
