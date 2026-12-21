-- 057: The gym receipt number from a renewal is saved
--   Before: after a member's first 30 minutes, only the administrator could change the
--   gym receipt no. on a member (023/025), so when a receptionist or manager renewed a
--   member and typed the new paper receipt number, it was quietly not saved and the
--   Members list kept showing the old number.
--   Now:
--     • set_paper_receipt() saves the new number (and its date) on the member for whoever
--       may take that member's payments — the receipt from the latest renewal shows.
--     • Each payment also keeps its own gym receipt no., so older receipts stay on record.
--   Other details stay locked as before.
-- Run after 025. Safe to run more than once.

alter table public.payments add column if not exists paper_receipt_no text;
drop function if exists public.set_paper_receipt(uuid, text, date, uuid);

create or replace function public.lock_member_edits() returns trigger
language plpgsql security definer set search_path = public as $$
declare locked text[] := array['full_name', 'phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'notes',
                               'father_name', 'cnic', 'address', 'paper_receipt_no', 'paper_receipt_date', 'join_date', 'member_code'];
        fillable text[] := array['phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'father_name', 'cnic', 'address'];
        k text; o text; n text;
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  foreach k in array locked loop
    o := nullif(trim(to_jsonb(old) ->> k), ''); n := nullif(trim(to_jsonb(new) ->> k), '');
    if n is distinct from o then
      -- a new gym receipt from a renewal or payment (only through set_paper_receipt below)
      if k in ('paper_receipt_no', 'paper_receipt_date') and current_setting('gg.paper_receipt', true) = '1' then continue; end if;
      -- one-word name -> full name
      if k = 'full_name' and is_staff() and o is not null and o !~ '\s' and n ~ '\S+\s+\S+' then continue; end if;
      -- empty -> filled in
      if k = any(fillable) and is_staff() and o is null and n is not null then continue; end if;
      raise exception 'Only the administrator can change a member''s details after registering';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists members_lock_edits on public.members;
create trigger members_lock_edits before update on public.members for each row execute function public.lock_member_edits();

-- Save the gym receipt no. from the paper receipt of a renewal / payment.
-- p_date: the receipt's date (today when left out). p_app_receipt: the app receipt no. of the payment it belongs to.
create or replace function public.set_paper_receipt(p_member uuid, p_no text, p_date date default null, p_app_receipt bigint default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; d date;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'You can''t take payments for this member' using errcode = '42501'; end if;
  if nullif(trim(p_no), '') is null then raise exception 'Enter the gym receipt no.'; end if;
  d := coalesce(p_date, (select (now() at time zone timezone)::date from gyms where id = m.gym_id));
  perform set_config('gg.paper_receipt', '1', true);
  update members set paper_receipt_no = left(trim(p_no), 20), paper_receipt_date = d where id = m.id;
  perform set_config('gg.paper_receipt', '0', true);
  if p_app_receipt is not null then
    update payments set paper_receipt_no = left(trim(p_no), 20) where receipt_no = p_app_receipt and member_id = m.id;
  end if;
end $$;
revoke all on function public.set_paper_receipt(uuid, text, date, bigint) from public, anon;
grant execute on function public.set_paper_receipt(uuid, text, date, bigint) to authenticated;
