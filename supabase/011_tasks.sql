-- =====================================================================
-- Giants Gym: tasks for staff
--   • The administrator gives tasks to anyone; a manager gives tasks to
--     receptionists and trainers (and themself).
--   • Staff see their own tasks, tick them done and can write a reply.
--   • New tasks appear on the staff member's screen straight away.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-010 first. Safe to run again.)
-- =====================================================================

create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  title       text not null check (length(trim(title)) > 0),
  details     text not null default '',
  assigned_to uuid not null references public.staff(id) on delete cascade,
  created_by  uuid default auth.uid() references auth.users(id),
  due_date    date not null default public.gym_today(),
  urgent      boolean not null default false,
  status      text not null default 'open' check (status in ('open', 'done')),
  done_at     timestamptz,
  reply       text,                                   -- the staff member's note back
  created_at  timestamptz not null default now()
);
create index if not exists tasks_gym_status_idx on public.tasks (gym_id, status, due_date);
create index if not exists tasks_assigned_idx on public.tasks (assigned_to, status);

-- Staff can only tick their own tasks done (or reopen) and write a reply; they can't change the task
create or replace function public.guard_task() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and old.assigned_to = auth.uid() and not (is_owner() or old.created_by = auth.uid() or manages_staff(old.assigned_to)) then
    if (new.title, new.details, new.assigned_to, new.created_by, new.due_date, new.urgent, new.created_at, new.gym_id)
       is distinct from (old.title, old.details, old.assigned_to, old.created_by, old.due_date, old.urgent, old.created_at, old.gym_id) then
      raise exception 'Only the person who gave the task can change it';
    end if;
  end if;
  new.title := trim(new.title);
  new.done_at := case when new.status = 'done' then coalesce(case when tg_op = 'UPDATE' and old.status = 'done' then old.done_at end, now()) else null end;
  return new;
end $$;
drop trigger if exists tasks_guard on public.tasks;
create trigger tasks_guard before insert or update on public.tasks for each row execute function public.guard_task();

alter table public.tasks enable row level security;

drop policy if exists tasks_read   on public.tasks;
drop policy if exists tasks_insert on public.tasks;
drop policy if exists tasks_update on public.tasks;
drop policy if exists tasks_delete on public.tasks;
create policy tasks_read on public.tasks for select to authenticated
  using (gym_id = my_gym_id() and (is_owner() or assigned_to = auth.uid() or created_by = auth.uid() or manages_staff(assigned_to)));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (gym_id = my_gym_id() and is_boss() and created_by = auth.uid()
              and (is_owner() or manages_staff(assigned_to) or assigned_to = auth.uid()));
create policy tasks_update on public.tasks for update to authenticated
  using (gym_id = my_gym_id() and (is_owner() or assigned_to = auth.uid() or created_by = auth.uid() or manages_staff(assigned_to)))
  with check (gym_id = my_gym_id());
create policy tasks_delete on public.tasks for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or created_by = auth.uid()));

grant select, insert, update, delete on public.tasks to authenticated;
grant all on public.tasks to service_role;

-- New tasks show up on staff screens straight away
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'tasks') then
    alter publication supabase_realtime add table public.tasks;
  end if;
end $$;

-- Done. You should see "Success. No rows returned".
