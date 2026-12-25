-- =====================================================================
-- Giants Gym: public holidays for staff
--   In Staff → Leave, the administrator or a manager adds a public holiday
--   (Eid, 14 August, …): one or more days, and whether the gym is closed
--   the whole day, half the day, or only in gents or ladies time.
--   They choose which staff it applies to. Each of them gets paid leave
--   for those days (not marked absent, no salary cut, no "not checked in"
--   alert) and a notification.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 079 first. Safe to run again.)
-- =====================================================================

create table if not exists public.gym_holidays (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 80),
  from_date  date not null,
  to_date    date not null,
  closed     text not null default 'full' check (closed in ('full', 'half', 'gents', 'ladies')),
  part       text check (part in ('morning', 'evening')),        -- for a half day
  paid       boolean not null default true,
  note       text,
  created_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (to_date >= from_date and to_date - from_date <= 31)
);
create index if not exists gym_holidays_gym on public.gym_holidays (gym_id, from_date desc);
alter table public.gym_holidays enable row level security;
drop policy if exists gym_holidays_read on public.gym_holidays;
create policy gym_holidays_read on public.gym_holidays for select to authenticated using (gym_id = my_gym_id() and is_staff());
revoke insert, update, delete on public.gym_holidays from anon, authenticated;
grant select on public.gym_holidays to authenticated;

alter table public.staff_leave add column if not exists holiday_id uuid references public.gym_holidays(id) on delete cascade;
create index if not exists staff_leave_holiday on public.staff_leave (holiday_id);

-- "Eid ul Fitr · gym closed in gents time"
create or replace function public.holiday_label(h gym_holidays) returns text language sql immutable as $$
  select h.name || case h.closed when 'full' then '' when 'half' then ' · half day' || coalesce(' (' || h.part || ')', '')
                                 when 'gents' then ' · gents time closed' else ' · ladies time closed' end
$$;

-- add or change a public holiday and who it applies to (administrator or manager)
create or replace function public.holiday_save(p_id uuid, p_name text, p_from date, p_to date, p_closed text, p_part text,
                                               p_paid boolean, p_note text, p_staff uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare h gym_holidays; g uuid := my_gym_id(); sid uuid; days text;
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can add public holidays'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Write the name of the holiday'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose the dates'; end if;
  if p_to - p_from > 31 then raise exception 'A holiday can be up to a month long'; end if;
  if p_closed not in ('full', 'half', 'gents', 'ladies') then raise exception 'Choose when the gym is closed'; end if;
  if coalesce(array_length(p_staff, 1), 0) = 0 then raise exception 'Choose the staff it applies to'; end if;
  if exists (select 1 from unnest(p_staff) x where not exists (select 1 from staff s where s.id = x and s.gym_id = g)) then
    raise exception 'Choose staff from this gym'; end if;

  if p_id is null then
    insert into gym_holidays (gym_id, name, from_date, to_date, closed, part, paid, note, created_by)
    values (g, trim(p_name), p_from, p_to, p_closed, case when p_closed = 'half' then p_part end, coalesce(p_paid, true), nullif(trim(p_note), ''), auth.uid())
    returning * into h;
  else
    update gym_holidays set name = trim(p_name), from_date = p_from, to_date = p_to, closed = p_closed,
           part = case when p_closed = 'half' then p_part end, paid = coalesce(p_paid, true), note = nullif(trim(p_note), '')
     where id = p_id and gym_id = g returning * into h;
    if not found then raise exception 'Holiday not found'; end if;
  end if;

  days := case when h.from_date = h.to_date then to_char(h.from_date, 'DD Mon') else to_char(h.from_date, 'DD Mon') || ' – ' || to_char(h.to_date, 'DD Mon') end;
  -- staff taken off it lose the leave; new ones get it and are told
  delete from staff_leave where holiday_id = h.id and not (staff_id = any (p_staff));
  update staff_leave set from_date = h.from_date, to_date = h.to_date, paid = h.paid, reason = 'Public holiday: ' || holiday_label(h)
   where holiday_id = h.id;
  foreach sid in array p_staff loop
    if not exists (select 1 from staff_leave where holiday_id = h.id and staff_id = sid) then
      insert into staff_leave (staff_id, gym_id, from_date, to_date, paid, reason, status, decided_by, decided_at, holiday_id)
      values (sid, g, h.from_date, h.to_date, h.paid, 'Public holiday: ' || holiday_label(h), 'approved', auth.uid(), now(), h.id);
      perform notify(g, 'leave_decided', 'Public holiday: ' || h.name,
        days || case h.closed when 'full' then ' · gym closed, you''re off' when 'half' then ' · half day, you''re off' else ' · you''re off' end
             || case when h.paid then ' (paid)' else ' (unpaid)' end,
        'mywork', 'holiday:' || h.id || ':' || sid, sid);
    end if;
  end loop;
  return h.id;
end $$;
grant execute on function public.holiday_save(uuid, text, date, date, text, text, boolean, text, uuid[]) to authenticated;

create or replace function public.holiday_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can remove public holidays'; end if;
  delete from gym_holidays where id = p_id and gym_id = my_gym_id();   -- its leave goes with it
end $$;
grant execute on function public.holiday_delete(uuid) to authenticated;

-- Done. You should see "Success. No rows returned".
