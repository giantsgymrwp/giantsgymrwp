-- =====================================================================
-- Giants Gym: receptionists can fix what's flagged on a member
--   After registering, only the administrator edits a member's details
--   (023). Receptionists and managers may now also:
--     • add the full name when only one name was written
--       (the new name must have at least two words)
--     • fill in details that are still empty: phone, father's name,
--       CNIC, date of birth, address, emergency contact
--   They can't change anything that is already filled in.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 023 first. Safe to run again.)
-- =====================================================================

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

-- Done. You should see "Success. No rows returned".
