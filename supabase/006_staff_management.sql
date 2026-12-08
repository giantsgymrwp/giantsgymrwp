-- =====================================================================
-- Giants Gym: staff management
--   Roster: weekly shifts + changes for single dates (holidays, swaps)
--   Attendance: staff scan the gym's attendance QR when they arrive and
--     leave; owner/manager can correct a day by hand. Every record keeps
--     its source ('qr', 'manual', 'device') so a fingerprint machine can
--     be added later.
--   Leave: staff request, owner/manager approve or decline (paid/unpaid).
--   Pay (owner only): monthly salary, cuts for absences, unpaid leave and
--     repeated lateness.
--   Who manages whom: the owner manages everyone; a manager manages
--     receptionists and trainers. Staff see only their own records.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-005 first. Safe to run again.)
-- =====================================================================

-- Today's date in the gym's own time zone
create or replace function public.gym_today(p_gym uuid default null) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from gyms where id = coalesce(p_gym, my_gym_id())), 'Asia/Karachi'))::date
$$;

-- Can I change this person's roster, attendance and leave?
create or replace function public.manages_staff(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff t
                  where t.id = p_staff and t.gym_id = my_gym_id()
                    and (is_owner() or (is_manager() and t.role::text in ('front_desk', 'trainer'))))
$$;

-- Can I see this person's roster, attendance and leave? (themself, or owner/manager)
create or replace function public.sees_staff(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_staff = auth.uid()
      or (is_boss() and exists (select 1 from staff t where t.id = p_staff and t.gym_id = my_gym_id()))
$$;

-- ---------- Tables ----------------------------------------------------
-- weekly pattern: one row per working weekday (0 = Sunday ... 6 = Saturday); no row = day off
create table if not exists public.staff_shifts (
  staff_id   uuid not null references public.staff(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  weekday    int  not null check (weekday between 0 and 6),
  start_time time not null,
  end_time   time not null,
  primary key (staff_id, weekday)
);

-- a change for one date: a different shift, or a day off
create table if not exists public.staff_roster_changes (
  staff_id   uuid not null references public.staff(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  on_date    date not null,
  off        boolean not null default false,
  start_time time,
  end_time   time,
  note       text,
  primary key (staff_id, on_date)
);

create table if not exists public.staff_attendance (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references public.staff(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  work_date  date not null,
  check_in   timestamptz,
  check_out  timestamptz,
  source     text not null default 'qr' check (source in ('qr', 'manual', 'device')),
  note       text,
  marked_by  uuid,
  updated_at timestamptz not null default now(),
  unique (staff_id, work_date)
);
create index if not exists staff_attendance_gym_date_idx on public.staff_attendance (gym_id, work_date);

create table if not exists public.staff_leave (
  id            uuid primary key default gen_random_uuid(),
  staff_id      uuid not null references public.staff(id) on delete cascade,
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  from_date     date not null,
  to_date       date not null,
  paid          boolean not null default true,
  reason        text,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists staff_leave_staff_idx on public.staff_leave (staff_id, from_date);

-- late and pay rules, one row per gym (everyone on staff can read them)
create table if not exists public.staff_rules (
  gym_id         uuid primary key references public.gyms(id) on delete cascade,
  late_grace_min int  not null default 15 check (late_grace_min between 0 and 240),
  lates_per_cut  int  not null default 3  check (lates_per_cut between 0 and 31),
  track_from     date not null default current_date      -- days before this aren't counted as absent
);

-- the secret in the printed attendance QR, one per gym
create table if not exists public.staff_qr (
  gym_id  uuid primary key references public.gyms(id) on delete cascade,
  code    text not null default replace(gen_random_uuid()::text, '-', ''),
  made_at timestamptz not null default now()
);

-- salaries (owner only)
create table if not exists public.staff_pay (
  staff_id       uuid primary key references public.staff(id) on delete cascade,
  gym_id         uuid not null references public.gyms(id) on delete cascade,
  monthly_salary numeric(12,2) not null default 0 check (monthly_salary >= 0),
  updated_at     timestamptz not null default now()
);

insert into public.staff_rules (gym_id, track_from) select id, gym_today(id) from public.gyms on conflict do nothing;
insert into public.staff_qr (gym_id) select id from public.gyms on conflict do nothing;

-- new gyms get their rules and QR automatically
create or replace function public.gym_staff_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into staff_rules (gym_id) values (new.id) on conflict do nothing;
  insert into staff_qr (gym_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists gyms_staff_defaults on public.gyms;
create trigger gyms_staff_defaults after insert on public.gyms for each row execute function public.gym_staff_defaults();

-- gym_id is always the staff member's own gym (the app doesn't need to send it)
create or replace function public.fill_staff_gym() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.gym_id := (select gym_id from staff where id = new.staff_id);
  if new.gym_id is null then raise exception 'Unknown staff member'; end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['staff_shifts', 'staff_roster_changes', 'staff_attendance', 'staff_leave', 'staff_pay'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_gym', t);
    execute format('create trigger %I before insert or update of staff_id on public.%I for each row execute function public.fill_staff_gym()', t || '_gym', t);
  end loop;
end $$;

create or replace function public.stamp_staff_attendance() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if auth.uid() is not null then new.marked_by := auth.uid(); end if;
  if new.check_out is not null and new.check_in is not null and new.check_out <= new.check_in then
    raise exception 'Check-out must be after check-in';
  end if;
  return new;
end $$;
drop trigger if exists staff_attendance_stamp on public.staff_attendance;
create trigger staff_attendance_stamp before insert or update on public.staff_attendance
  for each row execute function public.stamp_staff_attendance();

-- ---------- Leave: staff ask; owner/manager decide ----------
create or replace function public.guard_staff_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.staff_id <> auth.uid() and manages_staff(new.staff_id) then
    if tg_op = 'INSERT' and new.status = 'pending' then new.status := 'approved'; end if;   -- leave entered by owner/manager is approved
    if new.status in ('approved', 'declined') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
      new.decided_by := auth.uid(); new.decided_at := now();
    end if;
    return new;
  end if;
  if new.staff_id <> auth.uid() then raise exception 'You can only request leave for yourself'; end if;
  if tg_op = 'INSERT' then
    if new.from_date < gym_today() then raise exception 'Leave can only be requested from today onwards'; end if;
    new.status := 'pending'; new.paid := true; new.decided_by := null; new.decided_at := null; new.decision_note := null; new.created_at := now();
    return new;
  end if;
  if old.status <> 'pending' then raise exception 'This leave has already been decided'; end if;
  if new.status not in ('pending', 'cancelled') then raise exception 'Only the administrator or a manager can approve or decline leave'; end if;
  new.paid := old.paid; new.decided_by := old.decided_by; new.decided_at := old.decided_at; new.decision_note := old.decision_note;
  return new;
end $$;
drop trigger if exists staff_leave_guard on public.staff_leave;
create trigger staff_leave_guard before insert or update on public.staff_leave
  for each row execute function public.guard_staff_leave();

-- ---------- Access rules ----------
alter table public.staff_shifts         enable row level security;
alter table public.staff_roster_changes enable row level security;
alter table public.staff_attendance     enable row level security;
alter table public.staff_leave          enable row level security;
alter table public.staff_rules          enable row level security;
alter table public.staff_qr             enable row level security;
alter table public.staff_pay            enable row level security;

do $$ declare t text; begin
  foreach t in array array['staff_shifts', 'staff_roster_changes', 'staff_attendance'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for select to authenticated using (gym_id = my_gym_id() and sees_staff(staff_id))', t || '_read', t);
    execute format('create policy %I on public.%I for all to authenticated using (manages_staff(staff_id)) with check (manages_staff(staff_id))', t || '_write', t);
  end loop;
end $$;

drop policy if exists staff_leave_read   on public.staff_leave;
drop policy if exists staff_leave_insert on public.staff_leave;
drop policy if exists staff_leave_update on public.staff_leave;
drop policy if exists staff_leave_delete on public.staff_leave;
create policy staff_leave_read   on public.staff_leave for select to authenticated using (gym_id = my_gym_id() and sees_staff(staff_id));
create policy staff_leave_insert on public.staff_leave for insert to authenticated with check (staff_id = auth.uid() or manages_staff(staff_id));
create policy staff_leave_update on public.staff_leave for update to authenticated
  using (staff_id = auth.uid() or manages_staff(staff_id)) with check (staff_id = auth.uid() or manages_staff(staff_id));
create policy staff_leave_delete on public.staff_leave for delete to authenticated using (manages_staff(staff_id) and staff_id <> auth.uid());

drop policy if exists staff_rules_read  on public.staff_rules;
drop policy if exists staff_rules_owner on public.staff_rules;
create policy staff_rules_read  on public.staff_rules for select to authenticated using (gym_id = my_gym_id() and is_staff());
create policy staff_rules_owner on public.staff_rules for update to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());

drop policy if exists staff_qr_boss on public.staff_qr;
create policy staff_qr_boss on public.staff_qr for all to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id() and is_boss());

drop policy if exists staff_pay_owner on public.staff_pay;
create policy staff_pay_owner on public.staff_pay for all to authenticated using (gym_id = my_gym_id() and is_owner()) with check (gym_id = my_gym_id() and is_owner());

grant select, insert, update, delete on public.staff_shifts, public.staff_roster_changes, public.staff_attendance,
  public.staff_leave, public.staff_rules, public.staff_qr, public.staff_pay to authenticated;
grant all on public.staff_shifts, public.staff_roster_changes, public.staff_attendance,
  public.staff_leave, public.staff_rules, public.staff_qr, public.staff_pay to service_role;

-- ---------- Scanning the attendance QR ----------
-- first scan of the day checks in, the next checks out. Works outside section hours too.
create or replace function public.staff_punch(p_code text)
returns table (action text, at timestamptz, checked_in timestamptz)
language plpgsql security definer set search_path = public as $$
declare me staff; d date; a staff_attendance;
begin
  select * into me from staff where id = auth.uid() and active;
  if not found then raise exception 'Sign in with your staff login first'; end if;
  if p_code is distinct from (select q.code from staff_qr q where q.gym_id = me.gym_id) then
    raise exception 'This isn''t the gym''s current attendance QR code. It may be an old print; ask the administrator or manager for the new one.';
  end if;
  d := gym_today(me.gym_id);
  select * into a from staff_attendance where staff_id = me.id and work_date = d for update;
  if not found then
    insert into staff_attendance (staff_id, work_date, check_in, source) values (me.id, d, now(), 'qr') returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_in is null then
    update staff_attendance set check_in = now(), source = 'qr' where id = a.id returning * into a;
    return query select 'in'::text, a.check_in, a.check_in; return;
  end if;
  if a.check_out is null then
    if now() - a.check_in < interval '2 minutes' then
      return query select 'already_in'::text, a.check_in, a.check_in; return;
    end if;
    update staff_attendance set check_out = now() where id = a.id returning * into a;
    return query select 'out'::text, a.check_out, a.check_in; return;
  end if;
  return query select 'done'::text, a.check_out, a.check_in;
end $$;
revoke all on function public.staff_punch(text) from public, anon;
grant execute on function public.staff_punch(text) to authenticated;

-- Who is on duty today (names and shift times only), for everyone on staff
create or replace function public.staff_on_duty()
returns table (staff_id uuid, full_name text, role text, start_time time, end_time time, on_leave boolean, checked_in boolean)
language sql stable security definer set search_path = public as $$
  with d as (select gym_today() as day)
  select p.id, p.full_name, p.role::text,
         coalesce(c.start_time, s.start_time), coalesce(c.end_time, s.end_time),
         exists (select 1 from staff_leave l, d where l.staff_id = p.id and l.status = 'approved' and d.day between l.from_date and l.to_date),
         exists (select 1 from staff_attendance a, d where a.staff_id = p.id and a.work_date = d.day and a.check_in is not null)
  from staff p cross join d
  left join staff_shifts s on s.staff_id = p.id and s.weekday = extract(dow from d.day)::int
  left join staff_roster_changes c on c.staff_id = p.id and c.on_date = d.day
  where p.active and p.gym_id = my_gym_id() and is_staff()
    and (case when c.staff_id is not null then not c.off else s.staff_id is not null end)
  order by 4, 2
$$;
revoke all on function public.staff_on_duty() from public, anon;
grant execute on function public.staff_on_duty() to authenticated;

grant execute on function public.gym_today, public.manages_staff, public.sees_staff to authenticated;
