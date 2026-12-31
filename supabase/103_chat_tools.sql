-- 103: Chat tools: reply to a message, reactions, PDF files, quick replies
--   • Works in all four kinds of chat: staff, task, reception and training; and for members in their own two chats.
--   • Who can read a chat doesn't change: every function here first asks the same rule that the chat itself uses.
--   • Reactions are quiet: nobody gets a notification for them.
-- Run after 096 (and 094 for voice messages). Safe to run more than once.
do $$ declare t text; begin
  foreach t in array array['staff_messages', 'task_updates', 'desk_messages', 'coach_messages'] loop
    execute format('alter table public.%I add column if not exists reply_to uuid', t);
    execute format('alter table public.%I add column if not exists file_name text', t);
    execute format('alter table public.%I add column if not exists rx jsonb not null default ''{}''::jsonb', t);      -- { who: emoji }
  end loop;
end $$;

-- ---------- PDF files, in the same private place as photos ----------
update storage.buckets set file_size_limit = 8388608,
  allowed_mime_types = (select array_agg(distinct x) from unnest(allowed_mime_types || array['application/pdf']) x) where id = 'chat-photos' and allowed_mime_types is not null;
do $$ declare f text; d text; begin
  foreach f in array array['chat_photo_see', 'room_photo_see'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f;
    if d is null then raise exception 'Run 090 to 096 first, then this file.'; end if;
    if position('\.pdf' in d) = 0 then
      if position('(\.jpg|' in d) = 0 then raise exception 'Run 094_voice_messages.sql first, then this file.'; end if;
      execute replace(d, '(\.jpg|', '(\.jpg|\.pdf|');
    end if;
  end loop;
end $$;
create or replace function public.chat_words(p_body text, p_photo text) returns text language sql immutable set search_path = public as $$
  select case when p_photo is null then p_body
    when p_photo ~ '\.pdf$' then case when length(trim(coalesce(p_body, ''))) = 0 then '📄 PDF file' else '📄 ' || p_body end
    when p_photo !~ '\.jpg$' then '🎤 Voice message' || coalesce(' (' || (substring(p_photo from '_([0-9]{3})\.')::int / 60) || ':' || lpad((substring(p_photo from '_([0-9]{3})\.')::int % 60)::text, 2, '0') || ')', '')
    when length(trim(coalesce(p_body, ''))) = 0 then '📷 Photo' else '📷 ' || p_body end
$$;

-- ---------- one place that knows each kind of chat ----------
-- kinds: staff (key: room), task (key: task), desk and coach (key: member), and for a member's own app: m_desk, m_chat (no key)
create or replace function public.chat_place(p_kind text, p_key text, out tbl text, out col text, out val text, out ok boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  ok := false;
  if p_kind = 'staff' then tbl := 'staff_messages'; col := 'room'; val := p_key; ok := staff_room_ok(p_key);
  elsif p_kind = 'task' then tbl := 'task_updates'; col := 'task_id'; val := p_key; ok := task_see(p_key::uuid);
  elsif p_kind = 'desk' then tbl := 'desk_messages'; col := 'member_id'; val := p_key; ok := rec_ok(p_key::uuid);
  elsif p_kind = 'coach' then tbl := 'coach_messages'; col := 'member_id'; val := p_key; ok := is_coach() and can_coach(p_key::uuid) and exists (select 1 from members where id = p_key::uuid and gym_id = my_gym_id());
  elsif p_kind = 'm_desk' then tbl := 'desk_messages'; col := 'member_id'; val := my_member_id()::text; ok := my_desk_ok();
  elsif p_kind = 'm_chat' then tbl := 'coach_messages'; col := 'member_id'; val := my_member_id()::text; ok := my_chat_ok();
  end if;
  ok := coalesce(ok, false);
exception when invalid_text_representation then ok := false;
end $$;
revoke all on function public.chat_place(text, text) from public, anon, authenticated;

create table if not exists public.chat_quick (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  kind text not null check (kind in ('staff', 'task', 'desk', 'coach')),
  items text[] not null,
  unique (gym_id, kind)
);
alter table public.chat_quick enable row level security;
revoke all on public.chat_quick from anon, authenticated;
grant all on public.chat_quick to service_role;

-- open a chat: what the chat's own function gives, and the replies, files and reactions of those messages
create or replace function public.chat_open(p_kind text, p_key text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j jsonb; c record; x jsonb; mem boolean := p_kind in ('m_desk', 'm_chat'); team boolean := p_kind in ('staff', 'task'); mine text; who text; txt text;
begin
  j := case p_kind when 'staff' then staff_room_about(p_key) when 'task' then task_chat_about(p_key::uuid) when 'desk' then desk_thread(p_key::uuid) when 'coach' then coach_thread(p_key::uuid)
                   when 'm_desk' then member_desk() when 'm_chat' then member_chat() end;
  if j is null then raise exception 'Chat not found'; end if;
  select * into c from chat_place(p_kind, p_key);
  mine := case when p_kind = 'staff' then 'r.staff_id = $2' when p_kind = 'task' then 'r.by_staff = $2' when mem then 'r.from_member' else 'not r.from_member' end;
  who := case when p_kind = 'staff' then '(select full_name from staff where id = r.staff_id)' when p_kind = 'task' then '(select full_name from staff where id = r.by_staff)'
              when p_kind = 'm_desk' then '''Reception''' else 'case when r.from_member then (select full_name from members where id = r.member_id) else (select full_name from staff where id = r.staff_id) end' end;
  txt := case when p_kind = 'task' then 'task_words(r.kind, r.body, r.photo_path, r.gone)' else 'chat_words(coalesce(r.body, ''''), r.photo_path)' end;
  if c.ok then
    execute format($q$ select jsonb_object_agg(x.id, jsonb_strip_nulls(jsonb_build_object('f', case when not x.gone then x.file_name end,
        're', case when r.id is not null then jsonb_build_object('id', r.id, 'me', coalesce(%s, false), 'by', %s, 't', case when r.gone then 'Message deleted' else left(%s, 120) end) end,
        'rx', case when x.rx <> '{}'::jsonb then (select jsonb_agg(jsonb_build_object('e', q.e, 'n', q.n, 'me', q.me, 'by', q.names) order by q.n desc, q.e)
           from (select v.value as e, count(*) as n, bool_or(v.key = $2::text) as me, %s as names from jsonb_each_text(x.rx) v group by v.value) q) end)))
      from %I x left join %I r on r.id = x.reply_to and r.%I::text = $3
      where x.%I::text = $3 and x.id in (select (i->>'id')::uuid from jsonb_array_elements($1) i) and (r.id is not null or x.file_name is not null or x.rx <> '{}'::jsonb) $q$,
      mine, who, txt, case when team then '(select string_agg(s.full_name, '', '' order by s.full_name) from staff s where s.id::text = any(array_agg(v.key)) and s.id <> $2)' else 'null::text' end, c.tbl, c.tbl, c.col, c.col)
      into x using coalesce(j->'items', '[]'::jsonb), auth.uid(), c.val;
  end if;
  return j || jsonb_build_object('tools', true, 'x', coalesce(x, '{}'::jsonb)) || case when mem then '{}'::jsonb else jsonb_build_object('quick', (select to_jsonb(items) from chat_quick where gym_id = my_gym_id() and kind = p_kind)) end;
end $$;

-- send: the chat's own function checks and saves the message; this adds what it answers and the file's name
create or replace function public.chat_send(p_kind text, p_key text, p_body text, p_photo text default null, p_topic text default 'general', p_member uuid default null, p_reply uuid default null, p_file text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c record; w text;
begin
  if p_kind = 'staff' then if p_member is null then perform staff_send(p_key, p_body, p_photo); else perform staff_send_about(p_key, p_body, p_member, p_photo); end if;
  elsif p_kind = 'task' then if p_member is null then perform task_say(p_key::uuid, 'note', p_body, p_photo); else perform task_say_about(p_key::uuid, p_body, p_member, p_photo); end if;
  elsif p_kind = 'desk' then perform desk_reply(p_key::uuid, p_body, p_photo);
  elsif p_kind = 'coach' then perform coach_reply(p_key::uuid, p_body, p_topic, p_photo);
  elsif p_kind = 'm_desk' then perform member_desk_send(p_body, p_photo);
  elsif p_kind = 'm_chat' then perform member_chat_send(p_body, p_topic, p_photo);
  else raise exception 'Chat not found'; end if;
  if p_reply is null and p_file is null then return; end if;
  select * into c from chat_place(p_kind, p_key);
  if not c.ok then return; end if;
  w := case p_kind when 'task' then 'by_staff = $4 and at = now()' when 'm_desk' then 'from_member and created_at = now()' when 'm_chat' then 'from_member and created_at = now()' else 'staff_id = $4 and created_at = now()' end;
  execute format('update %I x set reply_to = (select r.id from %I r where r.id = $1 and r.%I::text = $3), file_name = case when x.photo_path like ''%%.pdf'' then $2 end where x.%I::text = $3 and %s', c.tbl, c.tbl, c.col, c.col, w)
    using p_reply, left(nullif(trim(regexp_replace(coalesce(p_file, ''), '[[:cntrl:]/\\]', ' ', 'g')), ''), 80), c.val, auth.uid();
end $$;

-- one reaction for each person on a message; the same one again takes it away
create or replace function public.chat_react(p_kind text, p_key text, p_message uuid, p_emoji text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; n int;
begin
  select * into c from chat_place(p_kind, p_key);
  if not c.ok then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_emoji is null or p_emoji not in ('👍', '✅', '❤️', '🙏') then raise exception 'Choose a reaction'; end if;
  execute format('update %I set rx = case when rx->>$2 = $3 then rx - $2 else rx || jsonb_build_object($2, $3) end where id = $1 and %I::text = $4 and not coalesce(gone, false)', c.tbl, c.col)
    using p_message, auth.uid()::text, p_emoji, c.val;
  get diagnostics n = row_count; if n = 0 then raise exception 'This message was deleted'; end if;
end $$;

create or replace function public.set_quick_replies(p_kind text, p text[]) returns void
language plpgsql security definer set search_path = public as $$
declare q text[];
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  select array_agg(left(trim(x), 200) order by o) into q from unnest(p) with ordinality t(x, o) where length(trim(x)) > 0;
  if cardinality(q) > 12 then raise exception 'Please keep it to 12 quick replies'; end if;
  if q is null then delete from chat_quick where gym_id = my_gym_id() and kind = p_kind; return; end if;
  insert into chat_quick (gym_id, kind, items) values (my_gym_id(), p_kind, q) on conflict (gym_id, kind) do update set items = excluded.items;
end $$;

do $$ declare f text; begin
  foreach f in array array['chat_open(text,text)', 'chat_send(text,text,text,text,text,uuid,uuid,text)', 'chat_react(text,text,uuid,text)', 'set_quick_replies(text,text[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
notify pgrst, 'reload schema';
