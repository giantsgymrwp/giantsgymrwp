-- =====================================================================
-- Giants Gym: voice messages in every chat (trainer, Gym Reception, staff and tasks)
--   * Recordings go in the same private place as the photos, with the same rules: only the people in
--     that chat can hear them; the sender or the administrator can delete them.
--   * Up to 2 minutes each. The name ends in the length: …_012.webm is 12 seconds.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 090, 091 and 092 first. Safe to run again. If you ever run one of those again, run this one after.)
-- =====================================================================
update storage.buckets set allowed_mime_types = array['image/jpeg', 'audio/mp4', 'audio/webm', 'audio/ogg'] where id = 'chat-photos';

create or replace function public.chat_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; m uuid;
begin
  if p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}(\.jpg|_[0-9]{3}\.(m4a|webm|ogg))$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; m := split_part(p_name, '/', 2)::uuid;
  if not exists (select 1 from members where id = m and gym_id = g) then return false; end if;
  return coalesce((m = my_member_id() and my_chat_ok()) or (g = my_gym_id() and is_coach() and can_coach(m)), false);
exception when invalid_text_representation then return false;
end $$;

create or replace function public.room_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; k text; r text;
begin
  if p_name !~ '^[0-9a-f-]{36}/(desk|staff|task)/[0-9a-z_-]{3,73}/[0-9a-f-]{36}(\.jpg|_[0-9]{3}\.(m4a|webm|ogg))$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; k := split_part(p_name, '/', 2); r := split_part(p_name, '/', 3);
  if k = 'staff' then return coalesce(g = my_gym_id() and staff_room_ok(r), false); end if;
  if k = 'task' then return coalesce(g = my_gym_id() and task_see(r::uuid), false); end if;
  if not exists (select 1 from members where id = r::uuid and gym_id = g) then return false; end if;
  return coalesce((r::uuid = my_member_id() and my_desk_ok()) or (g = my_gym_id() and rec_ok(r::uuid)), false);
exception when invalid_text_representation then return false;
end $$;

-- the words for the chat list and the notification
create or replace function public.chat_words(p_body text, p_photo text) returns text
language sql immutable as $$
  select case when p_photo is null then p_body
    when p_photo !~ '\.jpg$' then '🎤 Voice message' || coalesce(' (' || (substring(p_photo from '_([0-9]{3})\.')::int / 60) || ':' || lpad((substring(p_photo from '_([0-9]{3})\.')::int % 60)::text, 2, '0') || ')', '')
    when length(trim(coalesce(p_body, ''))) = 0 then '📷 Photo' else '📷 ' || p_body end
$$;

-- the app shows the microphone only when this answers
create or replace function public.chat_voice_on() returns boolean language sql immutable as $$ select true $$;
revoke all on function public.chat_voice_on() from public, anon;
grant execute on function public.chat_voice_on() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
