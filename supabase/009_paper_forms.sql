-- =====================================================================
-- Giants Gym: scanning paper receipts and membership forms
--   • Staff photograph a filled paper form; the app reads what it can.
--   • If something is unclear, staff send it to the administrator to check.
--   • The photo is kept (private storage) and attached to the member.
--   • Members get Father's name, CNIC and Address (from the membership form).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-008 first. Safe to run again.)
-- =====================================================================

alter table public.members
  add column if not exists father_name text,
  add column if not exists cnic        text,
  add column if not exists address     text;

create table if not exists public.paper_scans (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  kind        text not null default 'receipt' check (kind in ('receipt', 'membership_form', 'other')),
  image_path  text not null,                       -- in the private 'paper-forms' storage bucket
  fields      jsonb not null default '{}'::jsonb,  -- what was read / typed, with flags
  raw_text    text,
  status      text not null default 'to_check' check (status in ('to_check', 'done', 'discarded')),
  section     public.gym_section,
  member_id   uuid references public.members(id) on delete set null,
  note        text,                                -- message from staff to the administrator
  created_by  uuid default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now(),
  checked_by  uuid references auth.users(id),
  checked_at  timestamptz
);
create index if not exists paper_scans_gym_status_idx on public.paper_scans (gym_id, status, created_at desc);
create index if not exists paper_scans_member_idx on public.paper_scans (member_id);

alter table public.paper_scans enable row level security;

-- Administrator/manager see all; staff see what they scanned and forms attached to members they can see
drop policy if exists scans_read   on public.paper_scans;
drop policy if exists scans_insert on public.paper_scans;
drop policy if exists scans_update on public.paper_scans;
drop policy if exists scans_delete on public.paper_scans;
create policy scans_read on public.paper_scans for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or created_by = auth.uid()
         or (member_id is not null and desk_ok(member_section(member_id)))));
create policy scans_insert on public.paper_scans for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and created_by = auth.uid());
create policy scans_update on public.paper_scans for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or created_by = auth.uid()))
  with check (gym_id = my_gym_id());
create policy scans_delete on public.paper_scans for delete to authenticated
  using (gym_id = my_gym_id() and is_boss());

create or replace function public.stamp_paper_scan() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('done', 'discarded') then
    new.checked_by := auth.uid(); new.checked_at := now();
  end if;
  return new;
end $$;
drop trigger if exists paper_scans_stamp on public.paper_scans;
create trigger paper_scans_stamp before update on public.paper_scans for each row execute function public.stamp_paper_scan();

grant select, insert, update, delete on public.paper_scans to authenticated;
grant all on public.paper_scans to service_role;

-- ---------- Private photo storage: one folder per gym ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('paper-forms', 'paper-forms', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "paper forms read"   on storage.objects;
drop policy if exists "paper forms upload" on storage.objects;
drop policy if exists "paper forms delete" on storage.objects;
create policy "paper forms read" on storage.objects for select to authenticated
  using (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());
create policy "paper forms upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());
create policy "paper forms delete" on storage.objects for delete to authenticated
  using (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_boss());

-- Done. You should see "Success. No rows returned".
