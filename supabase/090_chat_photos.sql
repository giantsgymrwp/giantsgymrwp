-- =====================================================================
-- Giants Gym: photos in messages
--   * Pictures are kept in a private bucket (chat-photos), one folder per member. Only that member
--     (with Giants Plus) and the staff who can open the chat can see them: their trainer, managers
--     and the administrator. Reception and other members can't.
--   * The person who sent a photo can delete it; so can the administrator.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 087 and 089 first. Safe to run again. If you ever run 087 or 089 again, run this one after.)
-- =====================================================================
alter table public.coach_messages add column if not exists photo_path text;
alter table public.coach_messages add column if not exists gone boolean not null default false;
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.coach_messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%body%' loop
    execute format('alter table public.coach_messages drop constraint %I', c);
  end loop;
end $$;
alter table public.coach_messages add constraint coach_messages_body_check
  check (length(body) <= 1000 and (length(trim(body)) > 0 or photo_path is not null or gone));
create unique index if not exists coach_messages_photo_idx on public.coach_messages (photo_path) where photo_path is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-photos', 'chat-photos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- may the signed-in person open this chat's pictures?  path = gym / member / name.jpg
create or replace function public.chat_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; m uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; m := split_part(p_name, '/', 2)::uuid;
  if not exists (select 1 from members where id = m and gym_id = g) then return false; end if;
  return coalesce((m = my_member_id() and my_chat_ok()) or (g = my_gym_id() and is_coach() and can_coach(m)), false);
exception when invalid_text_representation then return false;
end $$;
-- upload: the same people, and no more than 10 pictures waiting to be sent (nobody can fill the storage)
create or replace function public.chat_photo_add(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select chat_photo_see(p_name) and (select count(*) from storage.objects o where o.bucket_id = 'chat-photos'
     and o.name like split_part(p_name, '/', 1) || '/' || split_part(p_name, '/', 2) || '/%'
     and not exists (select 1 from coach_messages c where c.photo_path = o.name)) < 10
$$;
-- delete: whoever sent it, the administrator, or a picture that was never sent
create or replace function public.chat_photo_del(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select chat_photo_see(p_name) and (is_owner()
    or not exists (select 1 from coach_messages c where c.photo_path = p_name)
    or exists (select 1 from coach_messages c where c.photo_path = p_name and ((c.from_member and c.member_id = my_member_id()) or (not c.from_member and c.staff_id = auth.uid()))))
$$;
revoke all on function public.chat_photo_see(text), public.chat_photo_add(text), public.chat_photo_del(text) from public, anon;
grant execute on function public.chat_photo_see(text), public.chat_photo_add(text), public.chat_photo_del(text) to authenticated;
drop policy if exists "chat photos read" on storage.objects;
drop policy if exists "chat photos add" on storage.objects;
drop policy if exists "chat photos delete" on storage.objects;
create policy "chat photos read" on storage.objects for select to authenticated using (bucket_id = 'chat-photos' and public.chat_photo_see(name));
create policy "chat photos add" on storage.objects for insert to authenticated with check (bucket_id = 'chat-photos' and public.chat_photo_add(name));
create policy "chat photos delete" on storage.objects for delete to authenticated using (bucket_id = 'chat-photos' and public.chat_photo_del(name));

create or replace function public.chat_words(p_body text, p_photo text) returns text
language sql immutable as $$ select case when p_photo is null then p_body when length(trim(coalesce(p_body, ''))) = 0 then '📷 Photo' else '📷 ' || p_body end $$;
-- the picture must belong to this chat, be uploaded and not be used already
create or replace function public.chat_photo_check(p_photo text, p_gym uuid, p_member uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_photo is null then return; end if;
  if p_photo not like p_gym::text || '/' || p_member::text || '/%' or not chat_photo_see(p_photo)
     or not exists (select 1 from storage.objects where bucket_id = 'chat-photos' and name = p_photo)
     or exists (select 1 from coach_messages where photo_path = p_photo) then
    raise exception 'The photo didn’t arrive. Please send it again';
  end if;
end $$;
revoke all on function public.chat_photo_check(text, uuid, uuid) from public, anon, authenticated;

-- after its picture is deleted, the message only says so
create or replace function public.chat_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c coach_messages;
begin
  select * into c from coach_messages where id = p_id for update;
  if c.id is null or c.photo_path is null or not chat_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update coach_messages set photo_path = null, body = '', gone = true where id = p_id;
end $$;
revoke all on function public.chat_delete_photo(uuid) from public, anon;
grant execute on function public.chat_delete_photo(uuid) to authenticated;

/* ---------------- the chat's own functions, now with photos ---------------- */
drop function if exists public.member_chat_send(text, text);
drop function if exists public.coach_reply(uuid, text, text);
create or replace function public.member_chat() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; ok boolean; hp boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  ok := plus_allows(m.id, 'coach'); hp := coach_has_plan(m.id);
  if ok then update coach_messages set read_at = now() where member_id = m.id and not from_member and read_at is null; end if;
  return jsonb_build_object('on', ok, 'folder', m.gym_id::text || '/' || m.id::text, 'can', hp, 'trainer', (select full_name from staff where id = m.pt_trainer and active),
    'items', case when ok then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id) else '[]'::jsonb end);
end $$;

create or replace function public.member_chat_send(p_body text, p_topic text default 'general', p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, '')); tr uuid;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'coach') then raise exception 'Messages with your trainer are part of Giants Plus'; end if;
  if not coach_has_plan(m.id) then raise exception 'You can message a trainer once you have a plan or personal training'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if (select count(*) from coach_messages where member_id = m.id and from_member and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That’s a lot of messages for one day. Please speak to your trainer at the gym'; end if;
  perform chat_photo_check(p_photo, m.gym_id, m.id);
  insert into coach_messages (gym_id, member_id, from_member, topic, photo_path, body)
  values (m.gym_id, m.id, true, case when p_topic in ('workout', 'diet') then p_topic else 'general' end, p_photo, b);
  select id into tr from staff where id = m.pt_trainer and active;
  perform notify(m.gym_id, 'coach_message', 'Message from ' || m.full_name, left(chat_words(b, p_photo), 120), 'coach:' || m.id,
                 'coach:' || m.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, tr);
end $$;

create or replace function public.coach_threads() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_coach() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('member_id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'trainer', s.full_name,
             'last', case when x.gone then 'Photo deleted' else chat_words(x.body, x.photo_path) end, 'me', not x.from_member, 'at', x.created_at, 'new', n.c) order by (n.c > 0) desc, x.created_at desc), '[]'::jsonb)
    from members m
    join lateral (select * from coach_messages c where c.member_id = m.id order by c.created_at desc limit 1) x on true
    cross join lateral (select count(*) c from coach_messages c where c.member_id = m.id and c.from_member and c.read_at is null) n
    left join staff s on s.id = m.pt_trainer
   where m.gym_id = my_gym_id() and can_coach(m.id));
end $$;

create or replace function public.coach_thread(p_member uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not is_coach() or not can_coach(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  -- read by the person who answers: their trainer, or anyone if they have none
  if m.pt_trainer is null or m.pt_trainer = auth.uid() then
    update coach_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  end if;
  return jsonb_build_object('name', m.full_name, 'folder', m.gym_id::text || '/' || m.id::text, 'code', m.member_code, 'login', coalesce(m.app_login, false), 'plus', plus_allows(m.id, 'coach'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', not x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null, 'photo', x.photo_path, 'gone', x.gone) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id));
end $$;

create or replace function public.coach_reply(p_member uuid, p_body text, p_topic text default 'general', p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; b text := trim(coalesce(p_body, ''));
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if m.id is null or not is_coach() or not can_coach(m.id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(b) = 0 and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if not plus_allows(m.id, 'coach') then raise exception 'This member doesn’t have Giants Plus, so they can’t read messages in the app'; end if;
  perform chat_photo_check(p_photo, m.gym_id, m.id);
  insert into coach_messages (gym_id, member_id, from_member, staff_id, topic, photo_path, body)
  values (m.gym_id, m.id, false, auth.uid(), case when p_topic in ('workout', 'diet') then p_topic else 'general' end, p_photo, b);
  update coach_messages set read_at = now() where member_id = m.id and from_member and read_at is null;
  perform member_notify(m.id, 'coach_message', 'Message from ' || coalesce((select full_name from staff where id = auth.uid()), 'your trainer'), left(chat_words(b, p_photo), 120), 'chat',
                        'coach:' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;
revoke all on function public.member_chat(), public.member_chat_send(text, text, text), public.coach_threads(), public.coach_thread(uuid), public.coach_reply(uuid, text, text, text) from public, anon;
grant execute on function public.member_chat(), public.member_chat_send(text, text, text), public.coach_threads(), public.coach_thread(uuid), public.coach_reply(uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
