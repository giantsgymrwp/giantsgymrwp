-- =====================================================================
-- 105: The gym phone can do reception work, with a PIN for each receptionist.
--   • You set a 4-digit PIN for each receptionist (Staff -> Logins -> Manage).
--   • On the gym phone she chooses her name and enters it. Until she taps Lock (or leaves it for 5 minutes) everything
--     done on the phone counts as hers: receipts, cash, check-ins and messages. Only in her section's timing.
--   • Never on the phone: editing a fee or receipt, discounts other than Rs 100, 200 or 300, changed shop prices and
--     locker fees, cancelling a payment, expenses, closing a shift, attendance and leave, private staff chats.
--   • 5 wrong PINs: that name is blocked on the phone for 15 minutes and the administrator is told.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. (104 first.) Safe to run again.
--
-- How it works: before each request from the app, the database runs gg_pre_request(). For an unlocked gym phone it
-- makes the request the receptionist's; for everyone else it does nothing. To switch this off completely:
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
-- =====================================================================

do $$ begin
  if to_regprocedure('public.is_gym_phone()') is null then raise exception 'Run 104_gym_phone.sql first'; end if;
end $$;

create table if not exists public.staff_phone_pins (
  staff_id     uuid primary key references public.staff(id) on delete cascade,
  salt         text not null,
  hash         text not null,
  fails        int not null default 0,
  locked_until timestamptz,
  last_used    timestamptz
);
create table if not exists public.phone_unlocks (
  phone_id uuid primary key references public.staff(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  session  text not null,                      -- only this login on this phone, not a second phone with the same password
  until    timestamptz not null
);
alter table public.staff_phone_pins enable row level security;      -- no policies: only the functions below
alter table public.phone_unlocks enable row level security;
revoke all on public.staff_phone_pins, public.phone_unlocks from anon, authenticated;

create or replace function public.jwt_session() returns text
language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')
$$;
-- The gym phone this request comes from, while a receptionist is using it
create or replace function public.on_phone() returns boolean
language sql stable set search_path = public as $$ select nullif(current_setting('gg.phone', true), '') is not null $$;
create or replace function public.phone_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(current_setting('gg.phone', true), '')::uuid, case when is_gym_phone() then auth.uid() end)
$$;

create or replace function public.gg_pre_request() returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; a uuid; c jsonb;
begin
  u := auth.uid();
  if u is null then return; end if;
  select x.staff_id into a from phone_unlocks x
    join staff p on p.id = x.phone_id and p.active and p.role::text = 'phone'
    join staff s on s.id = x.staff_id and s.active and s.role::text = 'front_desk' and s.gym_id = p.gym_id
   where x.phone_id = u and x.until > now() and x.session = jwt_session();
  if a is null then return; end if;
  c := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  perform set_config('gg.phone', u::text, true);
  perform set_config('request.jwt.claims', (c || jsonb_build_object('sub', a))::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
exception when others then return;             -- never stop the app: without this step the phone just stays locked
end $$;
grant execute on function public.gg_pre_request() to public;

-- ---------- PINs (administrator; managers for their receptionists) ----------
create or replace function public.phone_pin_hash(p_salt text, p_pin text) returns text
language sql immutable set search_path = public as $$ select encode(sha256(convert_to(p_salt || ':' || p_pin, 'UTF8')), 'hex') $$;

create or replace function public.phone_pin_set(p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare s staff; v text := gen_random_uuid()::text;
begin
  select * into s from staff where id = p_staff;
  if on_phone() or s.id is null or not manages_staff(p_staff) then raise exception 'Only the administrator or a manager can set this PIN' using errcode = '42501'; end if;
  if s.role::text <> 'front_desk' then raise exception 'Gym phone PINs are for receptionists'; end if;
  delete from phone_unlocks where staff_id = p_staff;                 -- a new PIN ends any use with the old one
  if coalesce(p_pin, '') = '' then delete from staff_phone_pins where staff_id = p_staff; return; end if;
  if p_pin !~ '^[0-9]{4}$' then raise exception 'The PIN must be 4 numbers'; end if;
  if p_pin ~ '^(.)\1\1\1$' or p_pin in ('1234', '4321', '0123') then raise exception 'That PIN is too easy to guess. Choose another'; end if;
  insert into staff_phone_pins (staff_id, salt, hash) values (p_staff, v, phone_pin_hash(v, p_pin))
    on conflict (staff_id) do update set salt = excluded.salt, hash = excluded.hash, fails = 0, locked_until = null;
end $$;
create or replace function public.phone_pin_info(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not manages_staff(p_staff) then return null; end if;
  return coalesce((select jsonb_build_object('set', true, 'last_used', last_used) from staff_phone_pins where staff_id = p_staff), '{"set": false}'::jsonb);
end $$;

-- ---------- On the phone ----------
create or replace function public.phone_desk_open(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff s where s.id = p_staff and s.active and s.role::text = 'front_desk' and (s.training_access or section_open(s.gym_id, s.section)))
$$;
create or replace function public.phone_people() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if phone_id() is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'section', s.section,
        'ok', x.staff_id is not null and not coalesce(pr.is_on, false), 'why', case when coalesce(pr.is_on, false) then 'In a training account' when x.staff_id is null then 'No PIN yet' end) order by s.full_name)
      from staff s left join staff_phone_pins x on x.staff_id = s.id left join practice_accounts pr on pr.staff_id = s.id
     where s.gym_id = my_gym_id() and phone_desk_open(s.id)), '[]'::jsonb);
end $$;
insert into public.notification_kinds (kind, default_roles, personal) values ('phone_pin', '{owner}', false) on conflict (kind) do nothing;

create or replace function public.phone_unlock(p_staff uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ph uuid := phone_id(); g uuid; s staff; x staff_phone_pins;
begin
  if ph is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select gym_id into g from staff where id = ph;
  select * into s from staff where id = p_staff and gym_id = g and active and role::text = 'front_desk';
  select * into x from staff_phone_pins where staff_id = p_staff for update;
  if s.id is null or x.staff_id is null then return jsonb_build_object('ok', false, 'msg', 'No PIN is set for this name. Ask the administrator.'); end if;
  if exists (select 1 from practice_accounts where staff_id = s.id and is_on) then return jsonb_build_object('ok', false, 'msg', 'This name is in a training account.'); end if;
  if not phone_desk_open(s.id) then return jsonb_build_object('ok', false, 'msg', 'This section is closed now.'); end if;
  if x.locked_until > now() then return jsonb_build_object('ok', false, 'msg', 'Too many wrong PINs. Try again after ' || greatest(1, ceil(extract(epoch from x.locked_until - now()) / 60))::int || ' min.'); end if;
  if x.hash <> phone_pin_hash(x.salt, coalesce(p_pin, '')) then
    if x.fails >= 4 then
      update staff_phone_pins set fails = 0, locked_until = now() + interval '15 minutes' where staff_id = s.id;
      perform notify(g, 'phone_pin', 'Wrong PIN on the gym phone', format('5 wrong PINs for %s. That name is blocked on the phone for 15 minutes.', s.full_name), 'staff', 'phonepin:' || s.id || ':' || extract(epoch from now())::bigint, null, null, true);
      return jsonb_build_object('ok', false, 'msg', 'Too many wrong PINs. Try again after 15 min.');
    end if;
    update staff_phone_pins set fails = fails + 1 where staff_id = s.id;
    return jsonb_build_object('ok', false, 'msg', 'Wrong PIN. ' || (4 - x.fails) || case when x.fails = 3 then ' try left.' else ' tries left.' end);
  end if;
  update staff_phone_pins set fails = 0, locked_until = null, last_used = now() where staff_id = s.id;
  insert into phone_unlocks values (ph, s.id, jwt_session(), now() + interval '8 minutes')
    on conflict (phone_id) do update set staff_id = excluded.staff_id, session = excluded.session, until = excluded.until;
  return jsonb_build_object('ok', true, 'id', s.id, 'name', s.full_name, 'section', s.section);
end $$;
-- still in use: 8 more minutes, while her section is open
create or replace function public.phone_touch() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not on_phone() then return false; end if;
  if not phone_desk_open(auth.uid()) then delete from phone_unlocks where phone_id = phone_id(); return false; end if;
  update phone_unlocks u set until = now() + interval '8 minutes' where u.phone_id = phone_id();
  return true;
end $$;
create or replace function public.phone_lock() returns void
language plpgsql security definer set search_path = public as $$
declare ph uuid := phone_id();
begin
  delete from phone_unlocks u where u.phone_id = ph;
end $$;

-- photos and receipts are checked by Storage, which only knows the phone's own login
create or replace function public.phone_unlocked() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from phone_unlocks x join staff p on p.id = x.phone_id and p.active and p.role::text = 'phone'
                  where x.phone_id = auth.uid() and x.until > now() and x.session = jwt_session())
$$;
drop policy if exists "gym phone photos read" on storage.objects;  drop policy if exists "gym phone photos add" on storage.objects;
create policy "gym phone photos read" on storage.objects for select to authenticated
  using (bucket_id in ('paper-forms', 'member-proofs', 'shop-photos') and (storage.foldername(name))[1] = my_gym_id()::text and phone_unlocked());
create policy "gym phone photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'paper-forms' and (storage.foldername(name))[1] = my_gym_id()::text and phone_unlocked());

revoke all on function public.jwt_session(), public.on_phone(), public.phone_id(), public.phone_pin_hash(text, text), public.phone_desk_open(uuid), public.phone_unlocked(),
  public.phone_pin_set(uuid, text), public.phone_pin_info(uuid), public.phone_people(), public.phone_unlock(uuid, text), public.phone_touch(), public.phone_lock() from public, anon;
grant execute on function public.jwt_session(), public.on_phone(), public.phone_id(), public.phone_unlocked(),
  public.phone_pin_set(uuid, text), public.phone_pin_info(uuid), public.phone_people(), public.phone_unlock(uuid, text), public.phone_touch(), public.phone_lock() to authenticated;
revoke all on function public.phone_pin_hash(text, text), public.phone_desk_open(uuid) from authenticated;
grant execute on function public.on_phone() to public;         -- triggers ask this for everybody

-- ---------- What stays off on the phone ----------
create or replace function public.phone_off() returns trigger
language plpgsql set search_path = public as $$
declare d numeric; o jsonb; n jsonb; k text;
begin
  if not on_phone() then return coalesce(new, old); end if;
  if tg_table_name in ('subscriptions', 'sales') and tg_op = 'INSERT' then
    d := coalesce(new.discount, 0);
    if d not in (0, 100, 200, 300) then raise exception 'On the gym phone a discount can only be Rs 100, 200 or 300. For another amount, use your own login.'; end if;
    return new;
  end if;
  if tg_table_name in ('subscriptions', 'sales', 'payments') and tg_op = 'UPDATE' then
    o := to_jsonb(old); n := to_jsonb(new);
    foreach k in array array['amount', 'price', 'admission_fee', 'discount', 'method', 'paid_at', 'sold_at', 'start_date', 'end_date', 'cancelled', 'received_by'] loop
      if o->k is distinct from n->k then raise exception 'Fees and receipts can''t be changed on the gym phone. Use your own login.'; end if;
    end loop;
    return new;
  end if;
  raise exception '%', case tg_table_name when 'expenses' then 'Expenses can''t be added on the gym phone. Use your own login.' when 'shift_closings' then 'Close your day from your own login.'
    when 'fee_due_hidden' then 'Fees Due can''t be changed on the gym phone. Use your own login.'
    when 'fee_edits' then 'Fees and receipts can''t be changed on the gym phone. Use your own login.' when 'payment_cancels' then 'Payments can''t be cancelled on the gym phone. Use your own login.'
    else 'This can''t be done on the gym phone. Use your own login.' end;
end $$;
do $$
declare r record;
begin
  for r in select * from (values ('subscriptions', 'insert or update or delete'), ('sales', 'insert or update or delete'), ('payments', 'update or delete'), ('expenses', 'insert or update or delete'),
      ('shift_closings', 'insert or update'), ('fee_edits', 'insert'), ('payment_cancels', 'insert or update'), ('fee_due_hidden', 'insert or delete'), ('staff_leave', 'insert or update or delete'), ('staff_attendance', 'insert or update or delete')) v(t, ops) loop
    execute format('drop trigger if exists zz_phone_off on public.%I', r.t);
    execute format('create trigger zz_phone_off before %s on public.%I for each row execute function public.phone_off()', r.ops, r.t);
  end loop;
end $$;

create or replace function pg_temp.swap(p_fn text, p_old text, p_new text, p_done text) returns void language plpgsql as $$
declare d text; o oid;
begin
  select oid into o from pg_proc where proname = p_fn and pronamespace = 'public'::regnamespace;
  if o is null then raise exception '% is missing: run the earlier files first', p_fn; end if;
  d := pg_get_functiondef(o);
  if position(p_done in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '% is not the version this file expects', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$ begin
  perform pg_temp.swap('shop_sell', '    if pr <> op then changed', '    if pr <> op and on_phone() then raise exception ''Shop prices can''''t be changed on the gym phone. Use your own login.''; end if;
    if pr <> op then changed', 'on_phone()');
  perform pg_temp.swap('locker_take_rent2', '  select * into recv from staff', '  if on_phone() and list > 0 and p_amount <> list then raise exception ''The locker fee can''''t be changed on the gym phone. Use your own login.''; end if;
  select * into recv from staff', 'on_phone()');
  -- private one-to-one chats stay private; All staff still works
  perform pg_temp.swap('staff_room_ok', '  if p_room !~', '  if on_phone() then return false; end if;
  if p_room !~', 'on_phone()');
  perform pg_temp.swap('staff_rooms', 'and s.active and s.id <> me)', 'and s.active and s.id <> me and not on_phone())', 'on_phone()');
  -- the phone keeps its own notifications
  perform pg_temp.swap('push_subscribe', '  if auth.uid() is null', '  if on_phone() then return; end if;
  if auth.uid() is null', 'on_phone()');
  -- the phone's own screen keeps working while it is in use
  perform pg_temp.swap('phone_sees', 'select is_gym_phone() and', 'select (is_gym_phone() or on_phone()) and', 'on_phone()');
  perform pg_temp.swap('phone_home', 'if not is_gym_phone()', 'if phone_id() is null', 'phone_id()');
  perform pg_temp.swap('phone_find', 'if not is_gym_phone()', 'if phone_id() is null', 'phone_id()');
end $$;

-- Switch it on
alter role authenticator set pgrst.db_pre_request = 'public.gg_pre_request';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
select 'Done. Next: Staff > Logins > a receptionist > Manage > Gym phone PIN.' as result;
