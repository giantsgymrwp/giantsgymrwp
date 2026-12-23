-- 074: Fees Due → assign a reminder to a staff member as a task. Run after 011 and 072. Safe to run again.
-- A task can point at a member (kind 'fee'). When that member pays (renewal or balance), their open fee
-- tasks close by themselves with "Paid Rs …", and the person who gave the task is told.

alter table public.tasks add column if not exists member_id uuid references public.members(id) on delete set null;
alter table public.tasks add column if not exists kind text check (kind in ('fee'));
create index if not exists tasks_member_open_idx on public.tasks (member_id) where status = 'open';

create or replace function public.fee_tasks_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks;
begin
  for t in select * from tasks where member_id = new.member_id and kind = 'fee' and status = 'open' loop
    update tasks set status = 'done', done_at = now(), reply = coalesce(reply, format('Paid Rs %s (receipt %s)', to_char(new.amount, 'FM999,999,990'), new.receipt_no))
     where id = t.id;
    begin
      insert into task_updates (gym_id, task_id, by_staff, kind, body)
      values (t.gym_id, t.id, t.assigned_to, 'done', format('Paid Rs %s at the desk (receipt %s). Closed by itself.', to_char(new.amount, 'FM999,999,990'), new.receipt_no));
    exception when undefined_table then null;        -- 072 not run: the task still closes
    end;
  end loop;
  return new;
end $$;
drop trigger if exists payments_fee_tasks on public.payments;
create trigger payments_fee_tasks after insert on public.payments for each row execute function public.fee_tasks_paid();

-- don't tell the giver twice when a task is closed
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

  if new.kind = 'done' then return new; end if;     -- "Task done" already tells the giver (012)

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

notify pgrst, 'reload schema';
