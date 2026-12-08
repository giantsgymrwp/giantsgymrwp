-- =====================================================================
-- Giants Gym: notifications (the bell at the top right)
--   • Things that happen in the gym (a new member, a payment, a paper form
--     to check, a task, a leave request, staff late …) make a notification
--     for the right people.
--   • The administrator chooses in Settings → Notifications which kinds are
--     on and exactly which staff members get each one.
--   • Everyone reads, marks read and clears only their own notifications.
--   • Time-based ones (renewals due, staff not in yet) are checked by the app
--     every few minutes while anyone has it open, through notify_due().
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-011 first. Safe to run again.)
-- =====================================================================

-- What kinds there are, and who gets them until the administrator changes it
create table if not exists public.notification_kinds (
  kind          text primary key,
  default_roles text[] not null default '{}',
  personal      boolean not null default false   -- goes to one person (the task's person, the one who asked for leave …)
);
insert into public.notification_kinds (kind, default_roles, personal) values
  ('new_member',       '{owner,manager}',            false),
  ('pending_approval', '{owner}',                    false),
  ('payment_received', '{owner}',                    false),
  ('scan_to_check',    '{owner}',                    false),
  ('renewals_due',     '{front_desk,manager}',       false),
  ('task_assigned',    '{}',                         true),
  ('task_done',        '{}',                         true),
  ('leave_request',    '{owner,manager}',            false),
  ('leave_decided',    '{}',                         true),
  ('staff_late',       '{owner,manager}',            false),
  ('staff_not_in',     '{owner,manager}',            false)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

-- The administrator's choices, per gym. people = exactly who gets it (null = the default roles)
create table if not exists public.notification_settings (
  gym_id  uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  kind    text not null references public.notification_kinds(kind) on delete cascade,
  enabled boolean not null default true,
  people  uuid[],      -- who was ticked
  known   uuid[],      -- everyone who was on the list when it was saved (new staff get their role's usual)
  primary key (gym_id, kind)
);
alter table public.notification_settings add column if not exists known uuid[];

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  user_id    uuid not null references public.staff(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text,
  link       text,                 -- where tapping it goes, e.g. 'tasks' or 'member:<id>'
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  unique (user_id, dedupe_key)
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notification_kinds    enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notifications         enable row level security;

drop policy if exists nk_read on public.notification_kinds;
create policy nk_read on public.notification_kinds for select to authenticated using (true);

drop policy if exists ns_read  on public.notification_settings;
drop policy if exists ns_write on public.notification_settings;
create policy ns_read on public.notification_settings for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy ns_write on public.notification_settings for all to authenticated
  using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());

drop policy if exists n_read   on public.notifications;
drop policy if exists n_mark   on public.notifications;
drop policy if exists n_clear  on public.notifications;
create policy n_read  on public.notifications for select to authenticated using (user_id = auth.uid());
create policy n_mark  on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy n_clear on public.notifications for delete to authenticated using (user_id = auth.uid());

grant select on public.notification_kinds to authenticated;
grant select, insert, update, delete on public.notification_settings to authenticated;
grant select, update, delete on public.notifications to authenticated;
grant all on public.notification_kinds, public.notification_settings, public.notifications to service_role;

-- Only "read" can be changed on a notification
create or replace function public.guard_notification() returns trigger language plpgsql as $$
begin
  new.gym_id := old.gym_id; new.user_id := old.user_id; new.kind := old.kind; new.title := old.title; new.body := old.body;
  new.link := old.link; new.dedupe_key := old.dedupe_key; new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists notifications_guard on public.notifications;
create trigger notifications_guard before update on public.notifications for each row execute function public.guard_notification();

-- Send one notification to everyone it is meant for (never to the person who caused it).
-- p_section: for gents/ladies things, receptionists of the other section don't get it.
create or replace function public.notify(p_gym uuid, p_kind text, p_title text, p_body text, p_link text, p_key text,
                                         p_user uuid default null, p_section text default null, p_clock boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare k notification_kinds; st notification_settings;
begin
  select * into k from notification_kinds where kind = p_kind;
  if not found then return; end if;
  select * into st from notification_settings where gym_id = p_gym and kind = p_kind;
  if found and not st.enabled then return; end if;
  insert into notifications (gym_id, user_id, kind, title, body, link, dedupe_key)
  select p_gym, s.id, p_kind, p_title, p_body, p_link, p_key
  from staff s
  where s.gym_id = p_gym and s.active
    and (p_clock or s.id is distinct from auth.uid())
    and (p_user is null or s.id = p_user)
    and (case when st.people is not null and s.id = any (coalesce(st.known, '{}')) then s.id = any (st.people)
              when p_user is not null then true
              else s.role::text = any (k.default_roles) end)
    and (p_section is null or s.role::text <> 'front_desk' or s.section is null or s.section::text = p_section)
  on conflict (user_id, dedupe_key) do nothing;
end $$;
revoke all on function public.notify(uuid, text, text, text, text, text, uuid, text, boolean) from public, anon, authenticated;

/* ---------------- events ---------------- */

-- New member / waiting for approval
create or replace function public.notify_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  if (j->>'registration_status') = 'pending' then
    perform notify(new.gym_id, 'pending_approval', 'Registration waiting for approval',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'pend:' || new.id, null, j->>'section');
  else
    perform notify(new.gym_id, 'new_member', 'New member registered',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'new:' || new.id, null, j->>'section');
  end if;
  return new;
end $$;
drop trigger if exists members_notify on public.members;
create trigger members_notify after insert on public.members for each row execute function public.notify_member();

-- Payment received
create or replace function public.notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select full_name, to_jsonb(x)->>'section' as section into m from members x where x.id = new.member_id;
  perform notify(new.gym_id, 'payment_received', 'Payment received',
    format('Rs %s · %s (%s) · receipt %s', to_char(new.amount, 'FM999,999,990'), m.full_name, new.method, new.receipt_no),
    'member:' || new.member_id, 'pay:' || new.id, null, m.section);
  return new;
end $$;
drop trigger if exists payments_notify on public.payments;
create trigger payments_notify after insert on public.payments for each row execute function public.notify_payment();

-- Paper form sent to the administrator to check
create or replace function public.notify_scan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'to_check' and (tg_op = 'INSERT' or old.status is distinct from 'to_check') then
    perform notify(new.gym_id, 'scan_to_check', 'Paper form to check',
      format('Sent by %s%s', coalesce((select full_name from staff where id = new.created_by), 'staff'), case when coalesce(new.note, '') <> '' then ': ' || new.note else '' end),
      'scans', 'scan:' || new.id, null, new.section::text);
  end if;
  return new;
end $$;
drop trigger if exists paper_scans_notify on public.paper_scans;
create trigger paper_scans_notify after insert or update of status on public.paper_scans for each row execute function public.notify_scan();

-- Tasks
create or replace function public.notify_task() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify(new.gym_id, 'task_assigned', case when new.urgent then 'Urgent task for you' else 'New task for you' end,
      new.title, 'tasks', 'task:' || new.id, new.assigned_to);
  elsif new.status = 'done' and old.status <> 'done' and new.created_by is not null and new.created_by <> new.assigned_to then
    perform notify(new.gym_id, 'task_done', 'Task done',
      format('%s · by %s%s', new.title, coalesce((select full_name from staff where id = new.assigned_to), 'staff'),
             case when coalesce(new.reply, '') <> '' then ' · "' || new.reply || '"' else '' end),
      'tasks', 'taskdone:' || new.id || ':' || new.done_at, new.created_by);
  end if;
  return new;
end $$;
drop trigger if exists tasks_notify on public.tasks;
create trigger tasks_notify after insert or update on public.tasks for each row execute function public.notify_task();

-- Leave asked for / decided
create or replace function public.notify_leave() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text := (select full_name from staff where id = new.staff_id);
        days text := case when new.from_date = new.to_date then to_char(new.from_date, 'DD Mon') else to_char(new.from_date, 'DD Mon') || ' – ' || to_char(new.to_date, 'DD Mon') end;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform notify(new.gym_id, 'leave_request', 'Leave request', format('%s · %s%s', nm, days, case when coalesce(new.reason, '') <> '' then ' · ' || new.reason else '' end),
      'leave', 'leave:' || new.id);
  elsif tg_op = 'UPDATE' and new.status in ('approved', 'declined') and old.status is distinct from new.status then
    perform notify(new.gym_id, 'leave_decided', 'Leave ' || new.status, days || coalesce(' · ' || nullif(new.decision_note, ''), ''),
      'mywork', 'leavedone:' || new.id || ':' || new.status, new.staff_id);
  end if;
  return new;
end $$;
drop trigger if exists staff_leave_notify on public.staff_leave;
create trigger staff_leave_notify after insert or update of status on public.staff_leave for each row execute function public.notify_leave();

-- Staff checked in late
create or replace function public.notify_late() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; st time; grace int; local_in time;
begin
  if new.check_in is null or (tg_op = 'UPDATE' and old.check_in is not null) then return new; end if;
  tz := coalesce((select timezone from gyms where id = new.gym_id), 'Asia/Karachi');
  select case when c.staff_id is not null then (case when c.off then null else c.start_time end) else s.start_time end into st
  from staff p
  left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from new.work_date)::int
  left join staff_roster_changes c on c.staff_id = p.id and c.on_date = new.work_date
  where p.id = new.staff_id;
  if st is null then return new; end if;
  grace := coalesce((select late_grace_min from staff_rules where gym_id = new.gym_id), 15);
  local_in := (new.check_in at time zone tz)::time;
  if local_in > st + make_interval(mins => grace) then
    perform notify(new.gym_id, 'staff_late', 'Staff arrived late',
      format('%s · in at %s (shift %s)', (select full_name from staff where id = new.staff_id), to_char(local_in, 'HH12:MI am'), to_char(st, 'HH12:MI am')),
      'staff', 'late:' || new.staff_id || ':' || new.work_date, null, null, true);
  end if;
  return new;
end $$;
drop trigger if exists staff_attendance_notify on public.staff_attendance;
create trigger staff_attendance_notify after insert or update of check_in on public.staff_attendance for each row execute function public.notify_late();

-- Time-based: the app calls this every few minutes while it is open
create or replace function public.notify_due() returns void
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); tz text; d date; nowt time; r record;
begin
  if g is null or not is_staff() then return; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  d := (now() at time zone tz)::date; nowt := (now() at time zone tz)::time;

  -- staff not in 30 minutes after their shift started
  for r in
    select p.id, p.full_name, coalesce(c.start_time, s.start_time) as st
    from staff p
    left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from d)::int
    left join staff_roster_changes c on c.staff_id = p.id and c.on_date = d
    where p.gym_id = g and p.active
      and (case when c.staff_id is not null then not c.off else s.staff_id is not null end)
      and not exists (select 1 from staff_leave l where l.staff_id = p.id and l.status = 'approved' and d between l.from_date and l.to_date)
      and not exists (select 1 from staff_attendance a where a.staff_id = p.id and a.work_date = d and a.check_in is not null)
  loop
    if r.st is not null and nowt > r.st + interval '30 minutes' and nowt < r.st + interval '6 hours' then
      perform notify(g, 'staff_not_in', 'Not checked in yet', format('%s · shift started %s', r.full_name, to_char(r.st, 'HH12:MI am')),
        'staff', 'notin:' || r.id || ':' || d, null, null, true);
    end if;
  end loop;

  -- once a day from 9 am: memberships ending in the next 3 days, per section
  if nowt >= time '09:00' then
    for r in
      select to_jsonb(m)->>'section' as sec, count(*) as n
      from members m
      join lateral (select max(x.end_date) as end_date from subscriptions x where x.member_id = m.id and not x.cancelled) s on true
      where m.gym_id = g and m.active and s.end_date between d and d + 3
      group by 1
    loop
      perform notify(g, 'renewals_due', 'Renewals due',
        format('%s %s member%s end%s in the next 3 days', r.n, coalesce(initcap(r.sec), ''), case when r.n = 1 then '' else 's' end, case when r.n = 1 then 's' else '' end),
        'members:due', 'due:' || coalesce(r.sec, '') || ':' || d, null, r.sec, true);
    end loop;
  end if;
end $$;
revoke all on function public.notify_due() from public, anon;
grant execute on function public.notify_due() to authenticated;

-- New notifications show up straight away
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- Done. You should see "Success. No rows returned".
