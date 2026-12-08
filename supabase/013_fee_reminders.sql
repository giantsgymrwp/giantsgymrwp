-- =====================================================================
-- Giants Gym: Fees Due (reminders log)
--   Every WhatsApp reminder, call or note about a member's fee is kept here,
--   so the whole desk can see who was reminded, when, by whom, and what
--   they said ("will pay on Friday").
--   Staff see the reminders of members they can see (receptionists: their section).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-012 first. Safe to run again.)
-- =====================================================================

create table if not exists public.fee_reminders (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  due_date    date,                                   -- the end date / due date this reminder was about
  how         text not null default 'whatsapp' check (how in ('whatsapp', 'call', 'note')),
  note        text,                                   -- e.g. "Will pay on Friday"
  promise_date date,                                  -- the day they said they'll pay
  sent_by     uuid default auth.uid() references public.staff(id) on delete set null,
  sent_at     timestamptz not null default now()
);
create index if not exists fee_reminders_member_idx on public.fee_reminders (member_id, sent_at desc);
create index if not exists fee_reminders_gym_idx on public.fee_reminders (gym_id, sent_at desc);

alter table public.fee_reminders enable row level security;

drop policy if exists fr_read   on public.fee_reminders;
drop policy if exists fr_insert on public.fee_reminders;
drop policy if exists fr_delete on public.fee_reminders;
-- the members sub-query follows the members table's own rules (sections)
create policy fr_read on public.fee_reminders for select to authenticated
  using (gym_id = my_gym_id() and is_staff() and exists (select 1 from public.members m where m.id = fee_reminders.member_id));
create policy fr_insert on public.fee_reminders for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and sent_by = auth.uid()
              and exists (select 1 from public.members m where m.id = fee_reminders.member_id));
create policy fr_delete on public.fee_reminders for delete to authenticated
  using (gym_id = my_gym_id() and (sent_by = auth.uid() or is_owner()));

grant select, insert, delete on public.fee_reminders to authenticated;
grant all on public.fee_reminders to service_role;

-- Done. You should see "Success. No rows returned".
