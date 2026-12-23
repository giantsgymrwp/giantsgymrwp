-- 072: task updates before closing. Run after 011. Safe to run again.
--
-- While a task is open, the person doing it posts updates (Started / Working on it / Waiting / Need help + a note),
-- and the person who gave it can reply in the same thread. Each update tells the other side (bell + push).
-- Closing a task asks for a closing note, kept as the last update.

alter table public.tasks add column if not exists stage text check (stage in ('started', 'working', 'waiting', 'help'));
alter table public.tasks add column if not exists last_update_at timestamptz;

create table if not exists public.task_updates (
  id       uuid primary key default gen_random_uuid(),
  gym_id   uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  task_id  uuid not null references public.tasks(id) on delete cascade,
  by_staff uuid not null default auth.uid() references public.staff(id) on delete cascade,
  kind     text not null default 'note' check (kind in ('note', 'started', 'working', 'waiting', 'help', 'done', 'reopened')),
  body     text check (body is null or length(body) <= 1000),
  at       timestamptz not null default now()
);
create index if not exists task_updates_task_idx on public.task_updates (task_id, at);

alter table public.task_updates enable row level security;
grant select, insert on public.task_updates to authenticated;
grant all on public.task_updates to service_role;

-- you see the updates of tasks you can see (the tasks policy applies inside)
drop policy if exists task_updates_read on public.task_updates;
create policy task_updates_read on public.task_updates for select to authenticated
  using (gym_id = my_gym_id() and exists (select 1 from tasks t where t.id = task_id));
drop policy if exists task_updates_insert on public.task_updates;
create policy task_updates_insert on public.task_updates for insert to authenticated
  with check (gym_id = my_gym_id() and by_staff = auth.uid()
              and exists (select 1 from tasks t where t.id = task_id
                            and (t.status = 'open' or task_updates.kind in ('done', 'reopened'))
                            and (t.assigned_to = auth.uid() or t.created_by = auth.uid() or is_owner() or manages_staff(t.assigned_to))));

insert into public.notification_kinds (kind, default_roles, personal) values ('task_update', '{}', true)
on conflict (kind) do update set personal = true;

-- keep the task's stage in step, and tell the other side
create or replace function public.task_update_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; who text; lbl text;
begin
  select * into t from tasks where id = new.task_id;
  if not found then return new; end if;
  update tasks set last_update_at = new.at,
         stage = case when new.kind in ('started', 'working', 'waiting', 'help') and new.by_staff = t.assigned_to then new.kind
                      when new.kind in ('done', 'reopened') then null else stage end
   where id = t.id;
  select full_name into who from staff where id = new.by_staff;
  lbl := case new.kind when 'started' then 'started' when 'working' then 'is working on' when 'waiting' then 'is waiting on'
                       when 'help' then 'needs help with' when 'done' then 'finished' when 'reopened' then 'reopened'
                       else case when new.by_staff = t.assigned_to then 'updated' else 'replied on' end end;
  perform notify(t.gym_id, 'task_update',
    format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
    coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id,
    case when new.by_staff = t.assigned_to then t.created_by else t.assigned_to end);
  return new;
end $$;
drop trigger if exists task_updates_after on public.task_updates;
create trigger task_updates_after after insert on public.task_updates for each row execute function public.task_update_after();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'task_updates') then
    alter publication supabase_realtime add table public.task_updates;
  end if;
end $$;

notify pgrst, 'reload schema';
