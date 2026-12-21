-- 060: Receptionists and managers can correct a member's name
--   • Before: after the first 30 minutes only the administrator could change a name
--     (receptionists could only turn a one-word name into a full name).
--   • Now a receptionist (for their own section) or a manager can correct the spelling of a name
--     with member_fix_name(). Other details stay locked as before.
--   • The administrator is told every time: "Name corrected: Muhamad Ali → Muhammad Ali · by Ahmed"
--     (Settings → Notifications → "Member name corrected").
-- Run after 057. Safe to run more than once.

insert into public.notification_kinds (kind, default_roles, personal)
values ('name_fixed', '{owner}', false)
on conflict (kind) do nothing;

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
      -- a new gym receipt from a renewal or payment (only through set_paper_receipt, 057)
      if k in ('paper_receipt_no', 'paper_receipt_date') and current_setting('gg.paper_receipt', true) = '1' then continue; end if;
      -- a corrected name (only through member_fix_name below)
      if k = 'full_name' and current_setting('gg.name_fix', true) = '1' then continue; end if;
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

create or replace function public.member_fix_name(p_member uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare m members; v text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); who staff;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'You can''t change this member' using errcode = '42501'; end if;
  if length(v) < 3 or v !~ '[[:alpha:]]' then raise exception 'Write the member''s name'; end if;
  if length(v) > 80 then raise exception 'The name is too long'; end if;
  if v = m.full_name then return v; end if;
  perform set_config('gg.name_fix', '1', true);
  update members set full_name = v where id = m.id;
  perform set_config('gg.name_fix', '0', true);
  if not is_owner() then
    select * into who from staff where id = auth.uid();
    perform notify(m.gym_id, 'name_fixed', 'Member name corrected',
      format('%s → %s · %s · by %s', m.full_name, v, coalesce(m.member_code, ''), coalesce(who.full_name, 'staff')),
      'member:' || m.id, 'name:' || m.id || ':' || md5(v), null, m.section::text);
  end if;
  return v;
end $$;
revoke all on function public.member_fix_name(uuid, text) from public, anon;
grant execute on function public.member_fix_name(uuid, text) to authenticated;
