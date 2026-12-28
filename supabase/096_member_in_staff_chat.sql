-- =====================================================================
-- Giants Gym: attach a member to a message in the staff and task chats
--   * The message shows the member's name to everyone in that chat.
--   * The member's card opens beside the chat only for people who may already see that member:
--     the administrator, managers, the reception of the member's section, and the member's own trainer.
--     Each sees what their role allows (trainers still see no money).
--   * You can only attach a member you can see yourself.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 091, 092 and 094 first. Safe to run again.)
-- =====================================================================
alter table public.staff_messages add column if not exists member_id uuid references public.members(id) on delete set null;
alter table public.task_updates   add column if not exists member_id uuid references public.members(id) on delete set null;
create index if not exists staff_messages_member_idx on public.staff_messages (member_id) where member_id is not null;
create index if not exists task_updates_member_idx   on public.task_updates (member_id) where member_id is not null;

-- the same people as the members list (076)
create or replace function public.member_card_ok(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = p_member and m.gym_id = my_gym_id() and not m.is_self
    and (is_boss() or desk_ok(m.section) or (has_role('{trainer}') and (m.pt_trainer = auth.uid() or has_pt_request(m.id)))))
$$;
create or replace function public.member_tag(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'can', member_card_ok(m.id))
    from members m where m.id = p_member and m.gym_id = my_gym_id()
$$;
revoke all on function public.member_card_ok(uuid), public.member_tag(uuid) from public, anon, authenticated;

-- the chats as before (091, 092), plus who each message is about
create or replace function public.staff_room_about(p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb := staff_room(p_room);      -- refuses anyone who isn't in this chat
begin
  return d || jsonb_build_object('members', (select coalesce(jsonb_object_agg(x.id, member_tag(x.member_id)), '{}'::jsonb)
    from (select id, member_id, gone from staff_messages where gym_id = my_gym_id() and room = p_room order by created_at desc limit 200) x where x.member_id is not null and not x.gone));
end $$;
create or replace function public.task_chat_about(p_task uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb := task_chat(p_task);
begin
  return d || jsonb_build_object('member', member_tag(nullif(d->>'member_id', '')::uuid),
    'members', (select coalesce(jsonb_object_agg(x.id, member_tag(x.member_id)), '{}'::jsonb)
      from (select id, member_id, gone from task_updates where task_id = p_task order by at desc limit 200) x where x.member_id is not null and not coalesce(x.gone, false)));
end $$;

-- the words for the notification and the chat list: the name, then the message
create or replace function public.staff_send_about(p_room text, p_body text, p_member uuid, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b text := trim(coalesce(p_body, '')); n text;
begin
  if not staff_room_ok(p_room) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not member_card_ok(p_member) then raise exception 'You can only attach members you can see' using errcode = '42501'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  select '👤 ' || full_name into n from members where id = p_member;
  perform staff_send(p_room, left(concat_ws(': ', n, nullif(b, '')), 1000), p_photo);
  update staff_messages set member_id = p_member, body = case when b <> '' then b when p_photo is null then n else '' end
   where gym_id = my_gym_id() and room = p_room and staff_id = auth.uid() and created_at = now();
end $$;
create or replace function public.task_say_about(p_task uuid, p_body text, p_member uuid, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b text := trim(coalesce(p_body, '')); n text;
begin
  if not task_see(p_task) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not member_card_ok(p_member) then raise exception 'You can only attach members you can see' using errcode = '42501'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  select '👤 ' || full_name into n from members where id = p_member;
  perform task_say(p_task, 'note', left(concat_ws(': ', n, nullif(b, '')), 1000), p_photo);
  update task_updates set member_id = p_member, body = case when b <> '' then b when p_photo is null then n end
   where task_id = p_task and by_staff = auth.uid() and at = now();
end $$;
revoke all on function public.staff_room_about(text), public.task_chat_about(uuid), public.staff_send_about(text, text, uuid, text), public.task_say_about(uuid, text, uuid, text) from public, anon;
grant execute on function public.staff_room_about(text), public.task_chat_about(uuid), public.staff_send_about(text, text, uuid, text), public.task_say_about(uuid, text, uuid, text) to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
