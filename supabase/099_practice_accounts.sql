-- =====================================================================
-- 099: Training accounts for new receptionists.
--   Settings → Front desk → Training accounts: a switch per receptionist.
--   While it is on, that login works inside its own private practice gym: the same screens, plans,
--   prices, shop items and lockers, with sample members. It cannot see or change any real member,
--   payment or total, and it uses no real receipt numbers. The app ticks each task by itself.
--   Fingerprint attendance of the receptionist keeps working as normal.
--   Switch off: the login is back in the real gym.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

create table if not exists public.practice_accounts (
  staff_id      uuid primary key references public.staff(id) on delete cascade,
  practice_gym  uuid unique,                    -- its private practice gym
  is_on         boolean not null default false,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  switched_by   uuid,
  done          jsonb not null default '{}'::jsonb,   -- task -> when it was done
  fingers       uuid[] not null default '{}'          -- practice members whose finger was "scanned"
);
alter table public.practice_accounts enable row level security;     -- no policies: only the functions below
revoke all on public.practice_accounts from anon, authenticated;

create or replace function public.my_practice_gym() returns uuid
language sql stable security definer set search_path = public as $$
  select p.practice_gym from practice_accounts p join staff s on s.id = p.staff_id
   where p.staff_id = auth.uid() and p.is_on and s.active and s.role::text = 'front_desk'
$$;
create or replace function public.is_practice_gym(p_gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from practice_accounts where practice_gym = p_gym)
$$;
revoke all on function public.my_practice_gym(), public.is_practice_gym(uuid) from public, anon;
grant execute on function public.my_practice_gym(), public.is_practice_gym(uuid) to authenticated;

-- Every rule in the database asks "which gym is this login in?" here.
create or replace function public.my_gym_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select p.practice_gym from practice_accounts p where p.staff_id = s.id and p.is_on and s.role::text = 'front_desk'), s.gym_id)
    from staff s where s.id = auth.uid() and s.active
$$;

-- a person can always read their own staff row (their real gym is not the practice gym)
drop policy if exists staff_read_self on public.staff;
create policy staff_read_self on public.staff for select to authenticated using (id = auth.uid());

-- This login's staff row, with the gym it is working in now
create or replace function public.my_staff_row() returns setof public.staff
language plpgsql stable security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where id = auth.uid() and active;
  if not found then return; end if;
  s.gym_id := my_gym_id();
  return next s;
end $$;
revoke all on function public.my_staff_row() from public, anon, authenticated;

create or replace function public.locker_me() returns public.staff
language plpgsql stable security definer set search_path = public as $$
declare me staff;
begin
  select * into me from my_staff_row();
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can manage lockers'; end if;
  return me;
end $$;

do $$
declare d text; a text := 'select * into me from staff where id = auth.uid() and active and gym_id = g;';
begin
  select pg_get_functiondef(oid) into d from pg_proc where proname = 'shop_sell' and pronamespace = 'public'::regnamespace;
  if d is null then raise exception 'Run 063 and 064 (Shop) first'; end if;
  if position(a in d) > 0 then execute replace(d, a, 'select * into me from my_staff_row();');
  elsif position('my_staff_row()' in d) = 0 then raise exception 'shop_sell is not the version this file expects'; end if;
end $$;

-- A training account is open at any hour
create or replace function public.desk_ok(p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff s
     where s.id = auth.uid() and s.active and s.role = 'front_desk'
       and (s.section is null or s.section = p_sec)
       and (s.training_access or section_open(s.gym_id, p_sec) or my_practice_gym() is not null))
$$;
create or replace function public.desk_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', s.role, 'section', s.section, 'active', s.active,
    'open', case when s.role = 'front_desk' and s.section is not null then s.training_access or section_open(s.gym_id, s.section) or my_practice_gym() is not null else true end,
    'hours_open', case when s.section is not null then section_open(s.gym_id, s.section) else true end,
    'training', s.role = 'front_desk' and s.training_access,
    'practice', my_practice_gym(),
    'opens',  case when s.section is not null then section_slots(s.gym_id, s.section) -> 0 ->> 0 end,
    'closes', case when s.section is not null then section_slots(s.gym_id, s.section) -> -1 ->> 1 end,
    'slots',  case when s.section is not null then section_slots(s.gym_id, s.section) end,
    'season', gym_season(s.gym_id))
  from staff s join gyms g on g.id = s.gym_id
  where s.id = auth.uid()
$$;

-- ---------- Receipt numbers: practice receipts count 1, 2, 3 on their own, so real numbers have no gaps ----------
create or replace function public.give_receipt_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if is_practice_gym(new.gym_id) then
    execute format('select coalesce(max(receipt_no), 0) + 1 from public.%I where gym_id = $1', tg_table_name) into n using new.gym_id;
  elsif tg_table_name = 'payments' then n := nextval('public.payments_receipt_seq');
  else n := nextval('public.sales_receipt_seq'); end if;
  new.receipt_no := n;                 -- always given here; a number can't be chosen
  return new;
end $$;
do $$
declare t text; n bigint; used boolean;
begin
  foreach t in array array['payments', 'sales'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'receipt_no' and is_identity = 'YES') then
      execute format('lock table public.%I in access exclusive mode', t);
      execute format('select last_value, is_called from %s', pg_get_serial_sequence('public.' || t, 'receipt_no')) into n, used;
      execute format('create sequence if not exists public.%I', t || '_receipt_seq');
      perform setval(format('public.%I', t || '_receipt_seq')::regclass, n, used);      -- carries on from the same number
      execute format('alter table public.%I alter column receipt_no drop identity', t);
    end if;
    execute format('revoke all on sequence public.%I from anon, authenticated', t || '_receipt_seq');
    execute format('drop trigger if exists aa_receipt_no on public.%I', t);
    execute format('create trigger aa_receipt_no before insert on public.%I for each row execute function public.give_receipt_no()', t);
  end loop;
end $$;

-- deleting a whole (practice) gym: nothing to take off a fingerprint machine
create or replace function public.bio_member_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.bio_id is not null and exists (select 1 from gyms where id = old.gym_id) then
    insert into bio_retired (gym_id, bio_id, name) values (old.gym_id, old.bio_id, old.full_name) on conflict do nothing;
  end if;
  return old;
end $$;

-- ---------- A fresh practice gym ----------
create or replace function public.practice_build(p_staff uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare s staff; src gyms; g uuid := gen_random_uuid(); old uuid; sec gym_section; t date; pl plans; r record;
        mid uuid; sid uuid; fee numeric; n int := 0; nm text[]; fr date; en date; paid numeric;
begin
  select * into s from staff where id = p_staff;
  select * into src from gyms where id = s.gym_id;
  sec := coalesce(s.section, 'gents');
  t := gym_today(s.gym_id);
  select practice_gym into old from practice_accounts where staff_id = p_staff;

  insert into gyms select * from jsonb_populate_record(null::gyms, to_jsonb(src) || jsonb_build_object(
    'id', g, 'created_at', now(), 'next_member_no', 1, 'member_prefix', 'P', 'require_approval', false,
    'whatsapp_community_url', null, 'bio_off_ignored_at', null));
  insert into practice_accounts (staff_id, practice_gym) values (p_staff, g)
    on conflict (staff_id) do update set practice_gym = g, started_at = now(), finished_at = null, done = '{}'::jsonb, fingers = '{}';
  if old is not null then              -- the old practice gym goes, with everything in it
    delete from shop_moves where gym_id = old; delete from sales where gym_id = old; delete from gyms where id = old;
  end if;

  insert into plans (gym_id, name, duration_days, duration_months, price, includes_pt, active, section)
    select g, name, duration_days, duration_months, price, includes_pt, true, section from plans
     where gym_id = s.gym_id and active and (section is null or section = sec);
  if not exists (select 1 from plans where gym_id = g) then
    insert into plans (gym_id, name, duration_days, duration_months, price, active) values (g, 'Monthly', 30, 1, 3000, true);
  end if;
  insert into shop_items (gym_id, name, category, price, stock, unit, offer_type, offer_value, offer_until, photo_path, low_at)
    select g, name, category, price, 20, unit, offer_type, offer_value, offer_until, photo_path, 0 from shop_items
     where gym_id = s.gym_id and active and not coalesce(coming_soon, false) and price > 0 and (section is null or section = sec) order by name limit 30;
  if not exists (select 1 from shop_items where gym_id = g) then
    insert into shop_items (gym_id, name, category, price, stock) values (g, 'Shaker bottle', 'accessory', 800, 20), (g, 'Gym gloves', 'accessory', 1500, 20);
  end if;
  insert into lockers (gym_id, section, number, rent)
    select g, sec, 'P' || x, coalesce((select max(rent) from lockers where gym_id = s.gym_id and active and rent > 0), 500) from generate_series(1, 6) x;

  -- five sample members, on the shortest plan
  select * into pl from plans where gym_id = g and not includes_pt order by duration_days, price limit 1;
  if not found then select * into pl from plans where gym_id = g order by duration_days, price limit 1; end if;
  fee := pl.price;
  nm := case when sec = 'ladies' then array['Ayesha Practice', 'Hina Practice', 'Maryam Practice', 'Sadia Practice', 'Zara Practice']
             else array['Asad Practice', 'Bilal Practice', 'Danish Practice', 'Imran Practice', 'Kamran Practice'] end;
  for r in select * from (values (1, -6, 1.0), (2, 2, 1.0), (3, 15, 0.5), (4, 20, 1.0), (5, 25, 1.0)) v(i, ends, part) loop
    n := n + 1; en := t + r.ends; fr := en - greatest(pl.duration_days, 28);
    insert into members (gym_id, section, full_name, phone, join_date) values (g, sec, nm[r.i], '0300000000' || r.i, fr) returning id into mid;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, created_at)
      values (g, mid, pl.id, fr, en, fee, 0, null, now() - interval '20 days') returning id into sid;
    paid := round(fee * r.part);
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, paid_at, note)
      values (g, mid, sid, paid, 'cash', null, now() - interval '20 days', 'Sample payment');
  end loop;
  return g;
end $$;
revoke all on function public.practice_build(uuid) from public, anon, authenticated;

-- ---------- The switch (administrator; managers for their own staff) ----------
create or replace function public.practice_set(p_staff uuid, p_on boolean, p_restart boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s staff; a practice_accounts;
begin
  select * into s from staff where id = p_staff;
  if not found or not manages_staff(p_staff) then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  if s.role::text <> 'front_desk' or not s.active then raise exception 'Training accounts are for receptionists with a working login'; end if;
  select * into a from practice_accounts where staff_id = p_staff;
  if coalesce(p_restart, false) or (p_on and a.practice_gym is null) then perform practice_build(p_staff); end if;
  update practice_accounts set is_on = coalesce(p_on, false), switched_by = auth.uid() where staff_id = p_staff;
  return practice_progress(p_staff);
end $$;

-- ---------- Which tasks are done (read from what was really saved in the practice gym) ----------
create or replace function public.practice_tasks() returns text[] language sql immutable as $$
  select array['register', 'part', 'finger', 'login', 'renew', 'discount', 'balance', 'plus', 'shop', 'shopdisc', 'daypass', 'locker', 'checkin', 'expense', 'cancel', 'close']
$$;
create or replace function public.practice_progress(p_staff uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w uuid := coalesce(p_staff, auth.uid()); a practice_accounts; g uuid; now_done text[]; d jsonb; k text; s staff; todo int;
begin
  if w is distinct from auth.uid() and not manages_staff(w) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into a from practice_accounts where staff_id = w for update;
  if not found then return null; end if;
  g := a.practice_gym; d := a.done;
  with sub as (select x.*, m.registered_by, x.price + x.admission_fee as total, coalesce((select sum(amount) from payments p where p.subscription_id = x.id), 0) as paid
                 from subscriptions x join members m on m.id = x.member_id where x.gym_id = g and x.created_by = w and not x.cancelled)
  select array_remove(array[
    case when exists (select 1 from sub where registered_by = w and paid >= total) then 'register' end,
    case when exists (select 1 from sub where registered_by = w and paid > 0 and paid < total) then 'part' end,
    case when exists (select 1 from members where gym_id = g and registered_by = w and id = any (a.fingers)) then 'finger' end,
    case when exists (select 1 from members where gym_id = g and app_login) then 'login' end,
    case when exists (select 1 from sub where registered_by is distinct from w) then 'renew' end,
    case when exists (select 1 from sub where registered_by is distinct from w and discount > 0) then 'discount' end,
    case when exists (select 1 from payments p join subscriptions x on x.id = p.subscription_id where p.gym_id = g and p.received_by = w and x.created_by is distinct from w) then 'balance' end,
    case when exists (select 1 from member_plus where gym_id = g and created_by = w) then 'plus' end,
    case when exists (select 1 from sales where gym_id = g and received_by = w and kind = 'shop') then 'shop' end,
    case when exists (select 1 from sales where gym_id = g and received_by = w and kind = 'shop' and discount > 0) then 'shopdisc' end,
    case when exists (select 1 from sales where gym_id = g and received_by = w and kind = 'day_pass') then 'daypass' end,
    case when exists (select 1 from locker_uses where gym_id = g and assigned_by = w) then 'locker' end,
    case when exists (select 1 from attendance where gym_id = g and recorded_by = w) then 'checkin' end,
    case when exists (select 1 from expenses where gym_id = g and created_by = w) then 'expense' end,
    case when exists (select 1 from payment_cancels where gym_id = g and requested_by = w) then 'cancel' end,
    case when exists (select 1 from shift_closings where gym_id = g and staff_id = w) then 'close' end], null) into now_done;
  foreach k in array now_done loop if not d ? k then d := d || jsonb_build_object(k, now()); end if; end loop;
  select count(*) into todo from unnest(practice_tasks()) x where not d ? x;
  if d is distinct from a.done then update practice_accounts set done = d where staff_id = w; end if;
  if todo = 0 and a.finished_at is null then
    update practice_accounts set finished_at = now() where staff_id = w returning * into a;
    select * into s from staff where id = w;
    perform notify(s.gym_id, 'practice_done', s.full_name || ' finished the training tasks',
      'All ' || cardinality(practice_tasks()) || ' practice tasks are done. Check with them, then switch the training account off in Settings, Front desk.',
      'settings', 'practice:' || w || ':' || extract(epoch from a.started_at)::bigint, null, null, false);
  end if;
  return jsonb_build_object('staff', w, 'on', a.is_on, 'started', a.started_at, 'finished', a.finished_at, 'done', d,
    'fingers', to_jsonb(a.fingers), 'total', cardinality(practice_tasks()), 'left', todo);
end $$;
insert into public.notification_kinds (kind, default_roles, personal) values ('practice_done', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- For Settings: every receptionist and how far they are
create or replace function public.practice_list() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'section', s.section, 'p', practice_progress(s.id)) order by s.full_name)
                     from staff s where s.gym_id = my_gym_id() and s.active and s.has_login and s.role::text = 'front_desk'), '[]'::jsonb);
end $$;

-- ---------- Practice versions of two jobs that reach outside the database ----------
create or replace function public.practice_login(p_member uuid) returns void          -- no real login is made
language plpgsql security definer set search_path = public as $$
begin
  if my_practice_gym() is null then raise exception 'Only in a training account'; end if;
  update members set app_login = true where id = p_member and gym_id = my_practice_gym();
  if not found then raise exception 'Member not found'; end if;
end $$;
create or replace function public.practice_finger(p_member uuid) returns void         -- no real machine is touched
language plpgsql security definer set search_path = public as $$
begin
  if my_practice_gym() is null then raise exception 'Only in a training account'; end if;
  if not exists (select 1 from members where id = p_member and gym_id = my_practice_gym()) then raise exception 'Member not found'; end if;
  update practice_accounts set fingers = array_append(array_remove(fingers, p_member), p_member) where staff_id = auth.uid();
end $$;

revoke all on function public.practice_set(uuid, boolean, boolean), public.practice_progress(uuid), public.practice_list(), public.practice_login(uuid), public.practice_finger(uuid) from public, anon;
grant execute on function public.practice_set(uuid, boolean, boolean), public.practice_progress(uuid), public.practice_list(), public.practice_login(uuid), public.practice_finger(uuid) to authenticated;

notify pgrst, 'reload schema';
