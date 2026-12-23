-- 076: "My workout" for the administrator. Safe to run again.
--
-- The administrator gets a private, hidden member profile linked to their own login, so the same
-- workout plan, workout log, food diary and progress screens members use work for them, inside the staff app.
--   • is_self: the profile is hidden from every other staff member, never counts in totals (is_test),
--     never sends "new member" notifications, and its login link can't be changed or switched off.
--   • my_workout_profile() makes it the first time and returns it.

alter table public.members add column if not exists is_self boolean not null default false;
create unique index if not exists members_one_self_per_user on public.members (user_id) where is_self;

-- other staff never see it
drop policy if exists members_staff_read on public.members;
create policy members_staff_read on public.members for select to authenticated
  using (gym_id = my_gym_id()
         and (not is_self or user_id = auth.uid())
         and (is_boss() or desk_ok(section) or (has_role('{trainer}') and (pt_trainer = auth.uid() or has_pt_request(id)))));

-- no "New member registered" for it
create or replace function public.notify_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  if coalesce((j->>'is_self')::boolean, false) then return new; end if;
  if (j->>'registration_status') = 'pending' then
    perform notify(new.gym_id, 'pending_approval', 'Registration waiting for approval',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'pend:' || new.id, null, j->>'section');
  else
    perform notify(new.gym_id, 'new_member', 'New member registered',
      format('%s · %s', new.full_name, coalesce(new.member_code, '')), 'member:' || new.id, 'new:' || new.id, null, j->>'section');
  end if;
  return new;
end $$;

-- its login link, test flag and self flag stay as they are
create or replace function public.guard_self_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_self and coalesce(current_setting('gg.self', true), '') <> '1'
     and (new.user_id, new.app_login, new.is_self, new.is_test, new.active) is distinct from (old.user_id, old.app_login, old.is_self, old.is_test, old.active) then
    raise exception 'This is a private workout profile; its login can''t be changed here';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_self on public.members;
create trigger members_guard_self before update on public.members for each row execute function public.guard_self_member();

create or replace function public.my_workout_profile() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me staff; m members; today date;
begin
  select * into me from staff where id = auth.uid() and active;
  if not found or me.role <> 'owner' then raise exception 'My workout is for the administrator' using errcode = '42501'; end if;
  today := (now() at time zone coalesce((select timezone from gyms where id = me.gym_id), 'Asia/Karachi'))::date;
  select * into m from members where user_id = auth.uid() and is_self;
  if not found then
    if exists (select 1 from members where user_id = auth.uid()) then
      raise exception 'Your login is already linked to a member profile' using errcode = '23505';
    end if;
    perform set_config('gg.self', '1', true);
    perform set_config('gg.x', '1', true);
    insert into members (gym_id, user_id, member_code, full_name, phone, section, join_date, active, registration_status,
                         app_login, is_test, is_self, pt_active, pt_trainer, app_access)
    values (me.gym_id, auth.uid(), 'ME-' || upper(left(replace(auth.uid()::text, '-', ''), 4)), me.full_name, null,
            coalesce(me.section, 'gents'), today, true, 'approved',
            true, true, true, true, auth.uid(), '{"workout": true, "diet": true, "progress": true, "log": true}'::jsonb)
    returning * into m;
  end if;
  -- Giants Plus on, whatever the gym's Plus setting (extras: videos, workout log, nutrition)
  if not exists (select 1 from member_plus where member_id = m.id and end_date >= today) then
    insert into member_plus (gym_id, member_id, start_date, end_date, months, amount, created_by)
    values (m.gym_id, m.id, today, date '2099-12-31', 24, 0, auth.uid());
  end if;
  return jsonb_build_object('member_id', m.id, 'name', m.full_name, 'code', m.member_code);
end $$;
revoke all on function public.my_workout_profile() from public, anon;
grant execute on function public.my_workout_profile() to authenticated;

notify pgrst, 'reload schema';
