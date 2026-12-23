-- 073: "Ask for update" on tasks. Run after 072. Safe to run again.
-- The giver (or the administrator / manager) asks for an update: the staff member is told.
-- When the staff member then posts an update, the task giver AND everyone who asked are told.

alter table public.task_updates drop constraint if exists task_updates_kind_check;
alter table public.task_updates add constraint task_updates_kind_check
  check (kind in ('note', 'started', 'working', 'waiting', 'help', 'done', 'reopened', 'ask'));

create or replace function public.task_update_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; who text; lbl text; r uuid; last_mine timestamptz;
begin
  select * into t from tasks where id = new.task_id;
  if not found then return new; end if;
  update tasks set last_update_at = case when new.kind = 'ask' then last_update_at else new.at end,
         stage = case when new.kind in ('started', 'working', 'waiting', 'help') and new.by_staff = t.assigned_to then new.kind
                      when new.kind in ('done', 'reopened') then null else stage end
   where id = t.id;
  select full_name into who from staff where id = new.by_staff;

  if new.kind = 'ask' then
    perform notify(t.gym_id, 'task_update', format('%s asked for an update: %s', coalesce(who, 'Staff'), left(t.title, 80)),
      coalesce(nullif(new.body, ''), 'Open Tasks and tap Update.'), 'tasks', 'tu:' || new.id, t.assigned_to);
    return new;
  end if;

  lbl := case new.kind when 'started' then 'started' when 'working' then 'is working on' when 'waiting' then 'is waiting on'
                       when 'help' then 'needs help with' when 'done' then 'finished' when 'reopened' then 'reopened'
                       else case when new.by_staff = t.assigned_to then 'updated' else 'replied on' end end;

  if new.by_staff = t.assigned_to then
    -- the giver, plus anyone who asked for an update since this person last posted
    select max(at) into last_mine from task_updates where task_id = t.id and by_staff = t.assigned_to and id <> new.id;
    for r in
      select distinct x from (
        select t.created_by as x
        union select u.by_staff from task_updates u
         where u.task_id = t.id and u.kind = 'ask' and u.at > coalesce(last_mine, '-infinity'::timestamptz)) q
      where x is not null and x <> t.assigned_to
    loop
      perform notify(t.gym_id, 'task_update', format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
        coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id, r);
    end loop;
  else
    perform notify(t.gym_id, 'task_update', format('%s %s: %s', coalesce(who, 'Staff'), lbl, left(t.title, 80)),
      coalesce(nullif(new.body, ''), ''), 'tasks', 'tu:' || new.id, t.assigned_to);
  end if;
  return new;
end $$;

-- only the giver, the administrator or the staff member's manager may ask
drop policy if exists task_updates_insert on public.task_updates;
create policy task_updates_insert on public.task_updates for insert to authenticated
  with check (gym_id = my_gym_id() and by_staff = auth.uid()
              and exists (select 1 from tasks t where t.id = task_id
                            and (t.status = 'open' or task_updates.kind in ('done', 'reopened'))
                            and (case when task_updates.kind = 'ask' then t.assigned_to <> auth.uid() and (t.created_by = auth.uid() or is_owner() or manages_staff(t.assigned_to))
                                      else t.assigned_to = auth.uid() or t.created_by = auth.uid() or is_owner() or manages_staff(t.assigned_to) end)));

notify pgrst, 'reload schema';
