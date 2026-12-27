-- 092: every task has its own chat. Run after 072, 073, 074, 090 and 091. Safe to run again.
-- (If 074 or 091 is ever run again, run this file again after it.)
--
--   • The updates and replies already on a task become the start of its chat; nothing is lost.
--   • In it: the person doing the task, the person who gave it, the administrator, and the staff member's managers.
--   • Status changes (Started, Working on it, Waiting, Need help, Done, Reopened) and "asked for an update" show inside the chat.
--   • Photos, "Seen" and live messages work as in the other chats.
--   • A finished task's chat can be read but not written in, until the task is reopened.

alter table public.task_updates add column if not exists photo_path text;
alter table public.task_updates add column if not exists gone boolean not null default false;
create unique index if not exists task_updates_photo on public.task_updates (photo_path) where photo_path is not null;
-- photos only through task_say below; the older app keeps working
revoke insert, update, delete on public.task_updates from authenticated, anon;
grant insert (gym_id, task_id, by_staff, kind, body) on public.task_updates to authenticated;

create or replace function public.task_see(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select t.gym_id = my_gym_id() and (is_owner() or t.assigned_to = auth.uid() or t.created_by = auth.uid() or manages_staff(t.assigned_to))
                     from tasks t where t.id = p_task), false)
$$;
revoke all on function public.task_see(uuid) from public, anon;
grant execute on function public.task_see(uuid) to authenticated;

/* ---------------- who has read up to where ---------------- */
-- staff_id has no foreign key on purpose: with one, this table would become a second link between staff and tasks (see 091)
create table if not exists public.task_reads (
  task_id  uuid not null references public.tasks(id) on delete cascade,
  staff_id uuid not null,
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  read_at  timestamptz not null default now(),
  primary key (task_id, staff_id)
);
alter table public.task_reads enable row level security;
revoke all on public.task_reads from anon, authenticated;
grant select on public.task_reads to authenticated;
drop policy if exists tr_read on public.task_reads;
create policy tr_read on public.task_reads for select to authenticated using (gym_id = my_gym_id() and task_see(task_id));
-- the first time: what is already there counts as read, so nobody starts with a pile of "new" messages
insert into public.task_reads (task_id, staff_id, gym_id)
  select t.id, s.id, t.gym_id from public.tasks t join public.staff s on s.gym_id = t.gym_id and s.active
   where not exists (select 1 from public.task_reads)
on conflict do nothing;

/* ---------------- photos: gym/task/<task>/name.jpg in the same private bucket ---------------- */
create or replace function public.room_photo_see(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid; k text; r text;
begin
  if p_name !~ '^[0-9a-f-]{36}/(desk|staff|task)/[0-9a-z_-]{3,73}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  g := split_part(p_name, '/', 1)::uuid; k := split_part(p_name, '/', 2); r := split_part(p_name, '/', 3);
  if k = 'staff' then return coalesce(g = my_gym_id() and staff_room_ok(r), false); end if;
  if k = 'task' then return coalesce(g = my_gym_id() and task_see(r::uuid), false); end if;
  if not exists (select 1 from members where id = r::uuid and gym_id = g) then return false; end if;
  return coalesce((r::uuid = my_member_id() and my_desk_ok()) or (g = my_gym_id() and rec_ok(r::uuid)), false);
exception when invalid_text_representation then return false;
end $$;
create or replace function public.room_photo_used(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from desk_messages where photo_path = p_name) or exists (select 1 from staff_messages where photo_path = p_name)
      or exists (select 1 from task_updates where photo_path = p_name)
$$;
create or replace function public.room_photo_del(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select room_photo_see(p_name) and (is_owner() or not room_photo_used(p_name)
    or exists (select 1 from desk_messages c where c.photo_path = p_name and ((c.from_member and c.member_id = my_member_id()) or (not c.from_member and c.staff_id = auth.uid())))
    or exists (select 1 from staff_messages c where c.photo_path = p_name and c.staff_id = auth.uid())
    or exists (select 1 from task_updates c where c.photo_path = p_name and c.by_staff = auth.uid()))
$$;
create or replace function public.task_delete_photo(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c task_updates;
begin
  select * into c from task_updates where id = p_id for update;
  if c.id is null or c.photo_path is null or not room_photo_del(c.photo_path) then raise exception 'Only the person who sent a photo can delete it'; end if;
  update task_updates set photo_path = null, body = null, gone = true where id = p_id;
end $$;

/* ---------------- the chats ---------------- */
create or replace function public.task_words(p_kind text, p_body text, p_photo text, p_gone boolean) returns text
language sql immutable as $$
  select case when p_gone then 'Photo deleted' when length(trim(coalesce(p_body, ''))) > 0 or p_photo is not null then chat_words(coalesce(p_body, ''), p_photo)
    else case p_kind when 'started' then 'Started' when 'working' then 'Working on it' when 'waiting' then 'Waiting' when 'help' then 'Need help'
                     when 'done' then 'Done' when 'reopened' then 'Reopened' when 'ask' then 'Asked for an update' else '' end end
$$;

-- one line for each task somebody has written in; finished ones stay for two weeks
create or replace function public.task_chats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); me uuid := auth.uid();
begin
  if g is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('task', q.id, 'name', q.title, 'code', q.who, 'status', q.status, 'stage', q.stage, 'section', q.section,
             'last', q.last, 'me', q.by_staff = me, 'by', case when q.by_staff <> me then q.writer end, 'at', q.at, 'new', q.new) order by q.at desc), '[]'::jsonb)
    from (select t.id, t.title, t.status, t.stage, s.full_name as who, s.section, x.by_staff, x.at, w.full_name as writer, task_words(x.kind, x.body, x.photo_path, x.gone) as last,
                 case when t.assigned_to = me or t.created_by = me or exists (select 1 from task_updates u where u.task_id = t.id and u.by_staff = me) then
                   (select count(*) from task_updates u where u.task_id = t.id and u.by_staff <> me
                      and u.at > coalesce((select read_at from task_reads r where r.task_id = t.id and r.staff_id = me), (select created_at from staff where id = me), '-infinity')) else 0 end as new
            from tasks t join staff s on s.id = t.assigned_to
            join lateral (select * from task_updates u where u.task_id = t.id order by u.at desc limit 1) x on true
            left join staff w on w.id = x.by_staff
           where t.gym_id = g and (is_owner() or t.assigned_to = me or t.created_by = me or manages_staff(t.assigned_to))
             and (t.status = 'open' or (x.at > now() - interval '14 days' and exists (select 1 from task_updates u where u.task_id = t.id and u.kind <> 'done')))
           order by x.at desc limit 100) q);
end $$;

create or replace function public.task_chat(p_task uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t tasks; me uuid := auth.uid(); giver uuid;
begin
  if not task_see(p_task) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into t from tasks where id = p_task;
  giver := nullif(t.created_by, t.assigned_to);
  -- only when there is something new, so that "Seen" doesn't go back and forth for ever
  if exists (select 1 from task_updates u where u.task_id = t.id and u.by_staff <> me
              and u.at > coalesce((select read_at from task_reads where task_id = t.id and staff_id = me), '-infinity')) then
    insert into task_reads (task_id, staff_id, gym_id, read_at) values (t.id, me, t.gym_id, now()) on conflict (task_id, staff_id) do update set read_at = now();
  end if;
  return jsonb_build_object('name', t.title, 'details', t.details, 'status', t.status, 'stage', t.stage, 'urgent', t.urgent, 'due', t.due_date, 'done_at', t.done_at,
    'mine', t.assigned_to = me, 'who', (select full_name from staff where id = t.assigned_to), 'section', (select section from staff where id = t.assigned_to),
    'from', (select full_name from staff where id = t.created_by), 'from_me', t.created_by = me, 'member_id', t.member_id, 'folder', t.gym_id::text || '/task/' || t.id::text,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.by_staff = me, 'mine', x.by_staff = me, 'by', s.full_name, 'kind', x.kind, 'body', coalesce(x.body, ''), 'at', x.at, 'photo', x.photo_path, 'gone', x.gone,
        -- seen by the other side: the person doing the task, or the one who gave it
        'read', exists (select 1 from task_reads r where r.task_id = t.id and r.read_at >= x.at and r.staff_id <> x.by_staff
                          and (case when x.by_staff = t.assigned_to then giver is null or r.staff_id = giver else r.staff_id = t.assigned_to end))) order by x.at), '[]'::jsonb)
      from (select * from task_updates where task_id = t.id order by at desc limit 200) x left join staff s on s.id = x.by_staff));
end $$;

-- a message (kind 'note'), a new status, "asked for an update", done or reopened
create or replace function public.task_say(p_task uuid, p_kind text default 'note', p_body text default null, p_photo text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t tasks; me uuid := auth.uid(); b text := nullif(trim(coalesce(p_body, '')), '');
begin
  if not task_see(p_task) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into t from tasks where id = p_task for update;
  if p_kind is null or p_kind not in ('note', 'started', 'working', 'waiting', 'help', 'ask', 'done', 'reopened') then raise exception 'Choose a status'; end if;
  if p_kind = 'note' and b is null and p_photo is null then raise exception 'Write a message first'; end if;
  if length(b) > 1000 then raise exception 'Please keep it under 1,000 letters'; end if;
  if p_kind = 'reopened' and t.status = 'open' then raise exception 'This task is already open'; end if;
  if p_kind <> 'reopened' and t.status = 'done' then raise exception 'This task is finished. Reopen it to write again'; end if;
  if p_kind in ('started', 'working', 'waiting', 'help') and t.assigned_to <> me then raise exception 'Only the person doing the task can say where it’s at'; end if;
  if p_kind = 'ask' and t.assigned_to = me then raise exception 'This task is yours'; end if;
  if p_photo is not null then perform room_photo_check(p_photo, t.gym_id::text || '/task/' || t.id::text); end if;
  if p_kind = 'done' then update tasks set status = 'done', reply = coalesce(b, reply) where id = t.id;
  elsif p_kind = 'reopened' then update tasks set status = 'open' where id = t.id; end if;
  insert into task_updates (gym_id, task_id, by_staff, kind, body, photo_path) values (t.gym_id, t.id, me, p_kind, b, p_photo);
end $$;

revoke all on function public.task_delete_photo(uuid), public.task_chats(), public.task_chat(uuid), public.task_say(uuid, text, text, text) from public, anon;
grant execute on function public.task_delete_photo(uuid), public.task_chats(), public.task_chat(uuid), public.task_say(uuid, text, text, text) to authenticated;

/* ---------------- who is told ---------------- */
-- the person doing the task, the person who gave it, and the administrator or managers who wrote in the chat; never the writer.
-- Tapping it opens the task's chat.
create or replace function public.task_update_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; who text; ttl text; words text; r uuid;
begin
  select * into t from tasks where id = new.task_id;
  if not found then return new; end if;
  update tasks set last_update_at = case when new.kind = 'ask' then last_update_at else new.at end,
         stage = case when new.kind in ('started', 'working', 'waiting', 'help') and new.by_staff = t.assigned_to then new.kind
                      when new.kind in ('done', 'reopened') then null else stage end
   where id = t.id;
  select full_name into who from staff where id = new.by_staff;
  who := coalesce(who, 'Staff');
  ttl := case new.kind when 'started' then who || ' started: ' when 'working' then who || ' is working on: ' when 'waiting' then who || ' is waiting on: '
                       when 'help' then who || ' needs help with: ' when 'done' then who || ' finished: ' when 'reopened' then who || ' reopened: '
                       when 'ask' then who || ' asked for an update: ' else who || ' about: ' end || left(t.title, 80);
  words := case when new.photo_path is null then coalesce(new.body, '') else chat_words(coalesce(new.body, ''), new.photo_path) end;
  if new.kind = 'ask' and words = '' then words := 'Tap to answer.'; end if;
  for r in
    select s.id from staff s where s.gym_id = t.gym_id and s.active and s.id <> new.by_staff
       and (s.id = t.assigned_to
            or (new.kind <> 'ask' and s.id = t.created_by and new.kind <> 'done')        -- "Task done" already tells the giver (012)
            or (new.kind <> 'ask' and s.id is distinct from t.created_by and s.role::text in ('owner', 'manager') and exists (select 1 from task_updates u where u.task_id = t.id and u.by_staff = s.id)))
  loop
    perform notify(t.gym_id, 'task_update', ttl, left(words, 160), 'task:' || t.id, 'tu:' || new.id, r);
  end loop;
  return new;
end $$;

/* ---------------- live ---------------- */
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'task_reads') then
    alter publication supabase_realtime add table public.task_reads;
  end if;
end $$;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
