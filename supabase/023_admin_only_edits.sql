-- =====================================================================
-- Giants Gym: after registering, only the administrator edits
--   • A member's details (name, phone, receipt no., CNIC …) and a
--     membership's dates and fees can be changed only by the administrator.
--   • Whoever registered someone has 30 minutes to finish off the entry
--     (the app adds the receipt no., CNIC etc. right after saving).
--   • Approving, removing / restoring and renewing work as before.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 021 first. Safe to run again.)
-- =====================================================================

create or replace function public.lock_member_edits() returns trigger
language plpgsql security definer set search_path = public as $$
declare locked text[] := array['full_name', 'phone', 'date_of_birth', 'emergency_contact_name', 'emergency_contact_phone', 'notes',
                               'father_name', 'cnic', 'address', 'paper_receipt_no', 'paper_receipt_date', 'join_date', 'member_code'];
        k text;
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  foreach k in array locked loop
    if (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
      raise exception 'Only the administrator can change a member''s details after registering';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists members_lock_edits on public.members;
create trigger members_lock_edits before update on public.members for each row execute function public.lock_member_edits();

create or replace function public.lock_subscription_edits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes' then return new; end if;
  if (new.start_date, new.end_date, new.price, new.admission_fee, new.plan_id)
     is distinct from (old.start_date, old.end_date, old.price, old.admission_fee, old.plan_id) then
    raise exception 'Only the administrator can change a membership''s dates or fees';
  end if;
  return new;
end $$;
drop trigger if exists subscriptions_lock_edits on public.subscriptions;
create trigger subscriptions_lock_edits before update on public.subscriptions for each row execute function public.lock_subscription_edits();

-- Done. You should see "Success. No rows returned".
