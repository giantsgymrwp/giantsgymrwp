-- 101: Online clients (people who train with us from the members app, without a gym membership)
--   • Kept apart from gym members: own number (ONL-0001), no fingerprint ID, no admission fee, and left out of
--     the members list, fees due, check-in, WhatsApp reminders and member counts.
--   • Three packages: App only, Online coaching, Coaching + doctor. Prices start empty; set them in Online clients.
--   • Payments are "Other income" of type Online coaching, with their own receipts.
--   • The administrator chooses the trainer for each client (any trainer).
--   • "Move to gym membership" turns a client into a gym member in one step, keeping their plans, progress and login.
--     A past member can also be moved to online coaching.
-- Run after 098. Safe to run more than once.

-- ---------- Columns ----------
alter table public.members add column if not exists is_online boolean not null default false;
alter table public.members add column if not exists online_package text;          -- the package they asked for
create sequence if not exists public.online_no_seq;
revoke all on sequence public.online_no_seq from public, anon, authenticated;
create index if not exists members_online_idx on public.members (gym_id) where is_online;

-- ---------- Packages ----------
create table if not exists public.online_packages (
  id       uuid primary key default gen_random_uuid(),
  gym_id   uuid not null references public.gyms(id) on delete cascade,
  key      text not null check (key in ('app', 'coach', 'doctor')),
  name     text not null check (length(name) between 2 and 40),
  about    text check (length(about) <= 200),
  price    numeric(10,2) check (price > 0),            -- a month; empty = not decided yet
  has      text[] not null,
  sort     integer not null default 1,
  active   boolean not null default true,
  unique (gym_id, key)
);
alter table public.online_packages enable row level security;
drop policy if exists online_packages_read on public.online_packages;
create policy online_packages_read on public.online_packages for select to authenticated using (gym_id = my_gym_id() and is_staff());
revoke all on public.online_packages from anon, authenticated;
grant select on public.online_packages to authenticated;
grant all on public.online_packages to service_role;
insert into public.online_packages (gym_id, key, name, about, has, sort)
select g.id, x.key, x.name, x.about, x.has, x.sort from public.gyms g cross join (values
  ('app',    'App only',            'A ready-made workout plan, exercise videos, workout log and food diary', array['workout','videos','lifts','nutrition','desk'], 1),
  ('coach',  'Online coaching',     'A workout and diet plan made for you, and messages with your trainer',   array['workout','videos','lifts','nutrition','desk','diet','coach'], 2),
  ('doctor', 'Coaching + doctor',   'Everything in Online coaching, and advice from the clinic''s doctor',    array['workout','videos','lifts','nutrition','desk','diet','coach','consult'], 3)
) x(key, name, about, has, sort) on conflict (gym_id, key) do nothing;

-- ---------- What each client has paid for ----------
create table if not exists public.online_subs (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  package     text not null check (package in ('app', 'coach', 'doctor')),
  start_date  date not null,
  end_date    date not null,
  months      integer not null check (months between 1 and 24),
  amount      numeric(10,2) not null default 0,
  sale_id     uuid references public.sales(id) on delete cascade,     -- payment deleted = package gone
  created_by  uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists online_subs_member_idx on public.online_subs (member_id, end_date desc);
alter table public.online_subs enable row level security;
drop policy if exists online_subs_read on public.online_subs;
create policy online_subs_read on public.online_subs for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or exists (select 1 from members m where m.id = member_id and desk_ok(m.section))));
revoke all on public.online_subs from anon, authenticated;
grant select on public.online_subs to authenticated;
grant all on public.online_subs to service_role;

-- income type and request type
do $$ declare c text; d text; begin
  select conname, pg_get_constraintdef(oid) into c, d from pg_constraint where conrelid = 'public.sales'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%personal_training%';
  if d is not null and d not like '%online_coaching%' then
    execute format('alter table public.sales drop constraint %I', c);
    execute format('alter table public.sales add constraint %I %s', c, replace(d, '''personal_training''::text', '''personal_training''::text, ''online_coaching''::text'));
  end if;
  c := null; d := null;
  select conname, pg_get_constraintdef(oid) into c, d from pg_constraint where conrelid = 'public.member_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%renewal%';
  if d is not null and d not like '%''online''%' then
    execute format('alter table public.member_requests drop constraint %I', c);
    execute format('alter table public.member_requests add constraint %I %s', c, replace(d, '''renewal''::text', '''renewal''::text, ''online''::text'));
  end if;
end $$;
alter table public.member_requests add column if not exists package text;

-- ---------- Small changes inside functions that are already there ----------
-- Each one is read as it is now, changed in one place, and saved. Already changed = left alone.
do $$
declare x record; def text; n int;
begin
  for x in select * from (values
    -- no gym number, no "awaiting approval" and no locked details while a client moves in or out
    ('guard_member', 'if new.member_code is null then', 'if new.member_code is null and new.is_online then
      new.member_code := ''ONL-'' || lpad(nextval(''online_no_seq'')::text, 4, ''0'');
    elsif new.member_code is null then'),
    ('guard_member', 'if new.member_code is distinct from old.member_code then raise', 'if new.member_code is distinct from old.member_code and coalesce(current_setting(''gg.online_move'', true), '''') <> ''1'' then raise'),
    ('lock_member_edits', 'if auth.uid() is null or is_owner()', 'if coalesce(current_setting(''gg.online_move'', true), '''') = ''1'' or auth.uid() is null or is_owner()'),
    ('notify_member', '''New member registered'',', 'case when new.is_online then ''New online client'' else ''New member registered'' end,'),
    -- no fingerprint number
    ('bio_id_guard', 'if not is_staff_row and tg_op = ''INSERT'' and new.bio_id is null and', 'if not is_staff_row and tg_op = ''INSERT'' and new.bio_id is null and not coalesce((to_jsonb(new)->>''is_online'')::boolean, false) and'),
    ('bio_member_autonumber', 'and active and bio_id is null', 'and active and not is_online and bio_id is null'),
    -- their plans are part of the package, so they lock when it ends
    ('member_diet', 'if not plus and not m.pt_active then', 'if not plus and (m.is_online or not m.pt_active) then'),
    -- trainers can't ask for them as gym PT members; the administrator gives the client
    ('pt_search', 'm.registration_status = ''approved'' and has_role', 'm.registration_status = ''approved'' and not m.is_online and has_role'),
    ('pt_requestable', 'x.active', 'x.active and not x.is_online'),
    ('clinic_consults', '''plan'', st.plan_name', '''plan'', coalesce(st.plan_name, online_words(m.id))'),
    ('renew_member', 'select * into pl from plans', 'if m.is_online then raise exception ''This is an online client. Use Move to gym membership on their card.''; end if;
  select * into pl from plans'),
    ('plus_sell', 'if p_months is null or', 'if m.is_online then raise exception ''This is an online client. Add a package on their card instead.''; end if;
  if p_months is null or'),
    ('member_notify_due', 'return n;', 'return n + online_notify_due();')
  ) v(fn, old, new) loop
    for def in select pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.fn loop
      if position(x.new in def) > 0 then continue; end if;
      n := (length(def) - length(replace(def, x.old, ''))) / length(x.old);
      if n <> 1 then raise exception 'Could not update % (found % times). Please send this message to Claude.', x.fn, n; end if;
      execute replace(def, x.old, x.new);
    end loop;
  end loop;
end $$;

-- the gym's own lists read member_status: online clients are not in it
do $$ declare d text; o text; begin
  d := pg_get_viewdef('public.member_status'::regclass);
  if d like '%is_online%' then return; end if;
  select array_to_string(reloptions, ', ') into o from pg_class where oid = 'public.member_status'::regclass;
  if d !~ 'WHERE m\.active;\s*$' then raise exception 'Could not update member_status. Please send this message to Claude.'; end if;
  execute 'create or replace view public.member_status ' || case when o <> '' then 'with (' || o || ') ' else '' end || 'as '
    || regexp_replace(d, 'WHERE m\.active;\s*$', 'WHERE m.active AND NOT m.is_online;');
end $$;

-- only the functions below may turn a member into an online client or back
create or replace function public.guard_member_online() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('gg.online_move', true), '') <> '1'
     and new.is_online is distinct from (case when tg_op = 'UPDATE' then old.is_online else false end) then
    raise exception 'Use Online clients to add or move an online client' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_online on public.members;
create trigger members_guard_online before insert or update of is_online on public.members for each row execute function public.guard_member_online();

-- ---------- What a client has now ----------
create or replace function public.online_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select x.*, (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date as today from members x join gyms g on g.id = x.gym_id
              where x.id = p_member and x.is_online and (x.gym_id = my_gym_id() or x.user_id = auth.uid() or auth.uid() is null)),
       cur as (select s.* from online_subs s, m where s.member_id = m.id and m.today between s.start_date and s.end_date order by s.created_at desc limit 1),
       lst as (select s.* from online_subs s, m where s.member_id = m.id order by s.end_date desc, s.created_at desc limit 1),
       k as (select coalesce((select package from cur), m.online_package, (select package from lst), 'coach') as key from m),
       p as (select o.* from online_packages o, m, k where o.gym_id = m.gym_id and o.key = k.key)
  select jsonb_build_object(
    'online', true, 'package', p.key, 'name', p.name, 'price', coalesce(p.price, 0), 'free', false, 'free_until', null, 'blocked', null, 'off', false,
    'videos', true, 'workout', true, 'consult', true, 'nutrition', true, 'lifts', true, 'diet', true, 'coach', true, 'desk', true,
    'no', (select coalesce(jsonb_agg(b), '[]'::jsonb) from unnest(array['videos','workout','consult','nutrition','lifts','diet','coach','desk']) b where not b = any(p.has)),
    'on', exists (select 1 from cur),
    'start', (select start_date from cur), 'paid_until', (select end_date from cur), 'last_until', (select end_date from lst),
    'packages', (select jsonb_agg(jsonb_build_object('key', o.key, 'name', o.name, 'about', o.about, 'price', coalesce(o.price, 0), 'has', to_jsonb(o.has)) order by o.sort)
                   from online_packages o where o.gym_id = m.gym_id and (o.active or o.key = p.key)))
  from m, p
$$;
revoke all on function public.online_state(uuid) from public, anon;
grant execute on function public.online_state(uuid) to authenticated;

-- "Online coaching, until 5 Feb" for the clinic
create or replace function public.online_words(p_member uuid) returns text
language sql stable security definer set search_path = public as $$
  select 'Online client: ' || o.name || case when max(s.end_date) is not null then ' (until ' || to_char(max(s.end_date), 'DD Mon') || ')' else '' end
    from members m join online_packages o on o.gym_id = m.gym_id and o.key = coalesce(m.online_package, 'coach') left join online_subs s on s.member_id = m.id
   where m.id = p_member and m.is_online group by o.name
$$;
revoke all on function public.online_words(uuid) from public, anon, authenticated;

-- Giants Plus answers for gym members; the package answers for online clients
do $$ declare d text := pg_get_functiondef('public.plus_state(uuid)'::regprocedure); begin
  if d not like '%online_state(%' then
    execute replace(d, 'FUNCTION public.plus_state(', 'FUNCTION public.plus_state_gym(');
    revoke all on function public.plus_state_gym(uuid) from public, anon, authenticated;
  end if;
end $$;
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(online_state(p_member), plus_state_gym(p_member))
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

create or replace function public.plus_allows(p_member uuid, p_benefit text) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce(s->'no' ? p_benefit, false) and (not coalesce((s->>p_benefit)::boolean, false) or (s->>'on')::boolean)
  from (select plus_state(p_member) s) x
$$;
revoke all on function public.plus_allows(uuid, text) from public, anon, authenticated;

-- ---------- Member app home ----------
create or replace function public.member_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare h jsonb; m members; s jsonb; d date; dl int;
begin
  h := member_home_base();
  select * into m from members where user_id = auth.uid() and active and app_login;
  s := plus_state(m.id);
  if (s->>'workout')::boolean and not (s->>'on')::boolean and (m.is_online or not coalesce(m.pt_active, false)) then
    h := h - 'workout' || jsonb_build_object('workout_locked', true);
  end if;
  if m.is_online and (not (s->>'on')::boolean or s->'no' ? 'diet') then h := h - 'diet'; end if;
  if m.is_online then
    d := (h->'member'->>'today')::date;
    dl := (s->>'last_until')::date - d;
    h := h || jsonb_build_object('online', true, 'plans', '[]'::jsonb,
      'membership', jsonb_build_object('status', case when dl is null then 'no_plan' when not (s->>'on')::boolean and dl < 0 then 'expired' when dl <= 7 then 'expiring_soon' else 'active' end,
        'plan', case when dl is not null then s->>'name' end, 'start', s->>'start', 'end', s->>'last_until', 'days_left', dl,
        'total_days', (select max(end_date) - min(start_date) + 1 from online_subs where member_id = m.id and end_date >= coalesce((s->>'start')::date, (s->>'last_until')::date)),
        'balance', 0, 'owed', 0),
      'payments', (h->'payments') || (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'receipt_no', 'S' || x.receipt_no, 'amount', x.amount, 'method', x.method, 'paid_at', x.sold_at,
                        'txn_ref', x.txn_ref, 'verified', x.verified_at is not null, 'plan', split_part(x.description, ' · ', 1), 'start_date', o.start_date, 'end_date', o.end_date) order by x.sold_at desc), '[]'::jsonb)
                      from sales x left join online_subs o on o.sale_id = x.id where x.member_id = m.id and x.kind = 'online_coaching'));
  end if;
  return h || jsonb_build_object('plus', s);
end $$;
revoke all on function public.member_home() from public, anon;
grant execute on function public.member_home() to authenticated;

-- the client asks for a package (or more months) from the app
create or replace function public.online_request(p_package text, p_months integer, p_method text default 'jazzcash', p_txn text default null, p_proof text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare m members; o online_packages; v_id uuid;
begin
  select * into m from members where user_id = auth.uid() and active and app_login and is_online;
  if not found then raise exception 'Your login is switched off. Please contact the gym.'; end if;
  select * into o from online_packages where gym_id = m.gym_id and key = p_package and active;
  if not found then raise exception 'Choose a package'; end if;
  if p_months is null or p_months not in (1, 3, 6, 12) then raise exception 'Choose how many months'; end if;
  if p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer') then raise exception 'Choose how you are paying'; end if;
  if p_proof is not null and p_proof not like m.gym_id::text || '/' || m.id::text || '/%' then raise exception 'Upload the screenshot again'; end if;
  if exists (select 1 from member_requests where member_id = m.id and kind = 'online' and status = 'new') then raise exception 'You already have a request waiting. We will get back to you soon.'; end if;
  insert into member_requests (gym_id, member_id, section, kind, package, months, amount, method, txn_ref, proof_path, note)
  values (m.gym_id, m.id, m.section, 'online', o.key, p_months, o.price * p_months, p_method, left(nullif(trim(coalesce(p_txn, '')), ''), 60), p_proof, left(nullif(trim(coalesce(p_note, '')), ''), 500))
  returning id into v_id;
  perform notify(m.gym_id, 'member_request', 'Online package request', format('%s · %s · %s month%s%s', m.full_name, o.name, p_months, case when p_months = 1 then '' else 's' end,
    case when p_proof is not null then ' · screenshot attached' else '' end), 'requests', 'mreq:' || v_id, null, m.section::text);
  return v_id;
end $$;
revoke all on function public.online_request(text, integer, text, text, text, text) from public, anon;
grant execute on function public.online_request(text, integer, text, text, text, text) to authenticated;

-- package ending: tell the client, once each time
create or replace function public.online_notify_due() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select x.*, x.until - x.today as left_days from (
      select m.id, (select max(end_date) from online_subs s where s.member_id = m.id) as until, (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date as today, o.name
        from members m join gyms g on g.id = m.gym_id left join online_packages o on o.gym_id = m.gym_id and o.key = m.online_package
       where m.is_online and m.active and m.app_login and m.user_id is not null
         and extract(hour from now() at time zone coalesce(g.timezone, 'Asia/Karachi')) between 10 and 19) x
     where x.until - x.today in (3, 0, -1)
  loop
    perform member_notify(r.id, 'plan_end', case r.left_days when 3 then 'Your package ends in 3 days' when 0 then 'Your package ends today' else 'Your package has ended' end,
      format('%s. Renew in the app to keep your plan%s.', coalesce(r.name, 'Online coaching'), case when r.left_days < 0 then ' and open it again' else ' without a break' end),
      'home', 'onl' || r.left_days || ':' || r.id || ':' || r.until);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.online_notify_due() from public, anon, authenticated;

-- ---------- Staff: the list ----------
create or replace function public.online_list(p_member uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id();
begin
  if g is null or not (is_boss() or has_role('{front_desk}')) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'name', m.full_name, 'code', m.member_code, 'phone', m.phone, 'section', m.section, 'active', m.active, 'joined', m.join_date,
      'test', m.is_test, 'login', coalesce(m.app_login, false), 'seen', m.app_last_seen, 'trainer_id', m.pt_trainer, 'trainer', t.full_name,
      'state', online_state(m.id) - 'packages',
      'health', exists (select 1 from health_screening h where h.member_id = m.id and coalesce(h.conditions, h.injuries, h.medications, h.blood_pressure) is not null),
      'plan', (select w.status from workout_plans w where w.member_id = m.id and w.status <> 'archived' order by (w.status = 'approved' and w.active) desc, w.updated_at desc limit 1),
      'request', exists (select 1 from member_requests r where r.member_id = m.id and r.kind = 'online' and r.status = 'new')) order by m.full_name), '[]'::jsonb)
    from members m left join staff t on t.id = m.pt_trainer
   where m.gym_id = g and m.is_online and (p_member is null or m.id = p_member) and (is_boss() or desk_ok(m.section)));
end $$;
revoke all on function public.online_list(uuid) from public, anon;
grant execute on function public.online_list(uuid) to authenticated;

-- trainers see their clients in My members, with the package in place of a gym plan
create or replace function public.my_trainees() returns table (
  member_id uuid, full_name text, member_code text, phone text, section text, gender text, date_of_birth date,
  join_date date, plan_name text, start_date date, end_date date, status text, days_left int, pt_active boolean, requested boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.full_name, m.member_code, case when m.pt_trainer = auth.uid() then m.phone end, m.section::text, m.gender, m.date_of_birth, m.join_date,
         s.name, s.start_date, s.end_date,
         case when s.end_date is null then 'no_plan' when s.end_date < current_date then 'expired'
              when s.end_date <= current_date + 7 then 'expiring_soon' else 'active' end,
         (s.end_date - current_date)::int, m.pt_active and m.pt_trainer = auth.uid(),
         m.pt_trainer is distinct from auth.uid()
    from members m
    left join lateral (
      (select p.name, x.start_date, x.end_date from subscriptions x left join plans p on p.id = x.plan_id where not m.is_online and x.member_id = m.id and not x.cancelled order by x.end_date desc limit 1)
      union all
      (select 'Online: ' || o.name, x.start_date, x.end_date from online_packages o left join online_subs x on x.member_id = m.id and x.package = o.key
        where m.is_online and o.gym_id = m.gym_id and o.key = coalesce((select package from online_subs where member_id = m.id order by end_date desc limit 1), m.online_package, 'coach') order by x.end_date desc nulls last limit 1)
    ) s on true
   where m.gym_id = my_gym_id() and m.active and has_role('{trainer}')
     and (m.pt_trainer = auth.uid() or exists (select 1 from pt_requests r where r.member_id = m.id and r.trainer_id = auth.uid() and r.status = 'requested'))
   order by m.full_name
$$;
revoke all on function public.my_trainees() from public, anon;
grant execute on function public.my_trainees() to authenticated;

-- ---------- Staff: add, sell, trainer, move ----------
create or replace function public.online_register(
  p_name text, p_phone text, p_section gym_section, p_package text, p_dob date default null, p_goal text default null,
  p_bp text default null, p_conditions text default null, p_injuries text default null, p_medications text default null, p_trainer uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); m members; d text := gg_phone_digits(p_phone); x members;
begin
  if g is null or not (is_boss() or desk_ok(p_section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the client''s name'; end if;
  if length(coalesce(d, '')) < 10 then raise exception 'Enter their mobile number: they sign in to the app with it'; end if;
  if not exists (select 1 from online_packages where gym_id = g and key = p_package) then raise exception 'Choose a package'; end if;
  if coalesce(trim(p_conditions), '') = '' then raise exception 'Fill in the health question, or tick No health problems'; end if;
  if p_dob is not null and p_dob > current_date - 365 * 16 then raise exception 'Online clients must be 16 or older'; end if;
  select * into x from members where gym_id = g and gg_phone_digits(phone) = d and (active or user_id is not null) order by active desc limit 1;
  if found then
    raise exception '%', case when x.is_online then format('%s (%s) is already an online client with this number', x.full_name, x.member_code)
      else format('This number belongs to %s (%s), a gym member. Each app login needs its own number. If it is the same person, open their card in Members and tap Move to online coaching.', x.full_name, x.member_code) end;
  end if;
  if p_trainer is not null and (not is_owner() or not exists (select 1 from staff where id = p_trainer and gym_id = g and active)) then raise exception 'Only the administrator chooses the trainer'; end if;
  perform set_config('gg.online_move', '1', true);
  insert into members (gym_id, full_name, phone, section, date_of_birth, notes, is_online, online_package, pt_active, pt_trainer, app_access)
  values (g, p_name, trim(p_phone), p_section, p_dob, left(nullif(trim(coalesce(p_goal, '')), ''), 500), true, p_package, true, p_trainer, '{"workout": true, "diet": true, "progress": true}')
  returning * into m;
  if m.registration_status = 'pending' then update members set registration_status = 'approved' where id = m.id and is_boss(); end if;
  perform set_config('gg.online_move', '', true);
  insert into health_screening (member_id, gym_id, blood_pressure, conditions, injuries, medications, updated_by)
  values (m.id, g, nullif(trim(p_bp), ''), trim(p_conditions), nullif(trim(p_injuries), ''), nullif(trim(p_medications), ''), auth.uid());
  if p_trainer is not null then perform online_tell_trainer(m, p_trainer); end if;
  return jsonb_build_object('id', m.id, 'code', m.member_code, 'name', m.full_name);
end $$;

create or replace function public.online_tell_trainer(m members, p_trainer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_trainer = auth.uid() then return; end if;
  perform notify(m.gym_id, 'pt_decided', 'New online client for you', format('%s · %s. Make their plan and send it for approval.', m.full_name, m.member_code), 'members', 'onl_tr:' || m.id || ':' || p_trainer, p_trainer);
end $$;
revoke all on function public.online_tell_trainer(members, uuid) from public, anon, authenticated;

create or replace function public.online_sell(p_member uuid, p_package text, p_months integer, p_amount numeric, p_method text default 'cash', p_txn text default null, p_now boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; o online_packages; d date; lst date; st date; en date; sid uuid; rno bigint;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and is_online and active;
  if not found then raise exception 'Online client not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into o from online_packages where gym_id = m.gym_id and key = p_package and active;
  if not found then raise exception 'Choose a package'; end if;
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'Choose 1 to 24 months'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Enter the amount'; end if;
  if p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how they paid'; end if;
  if not is_boss() then
    if o.price is null then raise exception 'The price of % isn''t set yet. Ask the administrator.', o.name; end if;
    if p_amount <> o.price * p_months then raise exception 'The amount for % month% is Rs %. Only the administrator or a manager can change it.', p_months, case when p_months = 1 then '' else 's' end, to_char(o.price * p_months, 'FM999,999,990'); end if;
  end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  if p_now then     -- a different package from today: the running one stops, one waiting to start is dropped only if it was free
    if exists (select 1 from online_subs where member_id = m.id and start_date >= d and amount > 0) then raise exception 'A paid package that starts today or later is already there. Remove it first, or let this one follow it.'; end if;
    delete from online_subs where member_id = m.id and start_date >= d;
    update online_subs set end_date = d - 1 where member_id = m.id and end_date >= d;
  end if;
  select max(end_date) into lst from online_subs where member_id = m.id;
  st := greatest(d, coalesce(lst + 1, d)); en := (st + make_interval(months => p_months))::date - 1;
  if p_amount > 0 then
    insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by)
    values (m.gym_id, 'online_coaching', format('%s · %s month%s · %s', o.name, p_months, case when p_months = 1 then '' else 's' end, m.full_name),
            p_amount, p_method::payment_method, m.id, m.section, nullif(trim(coalesce(p_txn, '')), ''), auth.uid())
    returning id, receipt_no into sid, rno;
  end if;
  insert into online_subs (gym_id, member_id, package, start_date, end_date, months, amount, sale_id) values (m.gym_id, m.id, o.key, st, en, p_months, p_amount, sid);
  update members set online_package = o.key where id = m.id;
  return jsonb_build_object('name', o.name, 'start', st, 'end', en, 'receipt_no', rno, 'amount', p_amount);
end $$;

create or replace function public.online_set_trainer(p_member uuid, p_trainer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  if not is_owner() then raise exception 'Only the administrator chooses the trainer' using errcode = '42501'; end if;
  select * into m from members where id = p_member and gym_id = my_gym_id() and is_online;
  if not found then raise exception 'Online client not found'; end if;
  if p_trainer is not null and not exists (select 1 from staff where id = p_trainer and gym_id = m.gym_id and active) then raise exception 'Choose a trainer'; end if;
  if p_trainer is not distinct from m.pt_trainer then return; end if;
  update members set pt_trainer = p_trainer, pt_active = true where id = m.id;
  if p_trainer is not null then perform online_tell_trainer(m, p_trainer); end if;
end $$;

create or replace function public.online_package_save(p_key text, p_name text, p_about text, p_price numeric, p_active boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or a manager can change the packages' using errcode = '42501'; end if;
  if coalesce(p_price, 1) <= 0 then raise exception 'Enter a price above zero, or leave it empty'; end if;
  update online_packages set name = trim(p_name), about = nullif(trim(coalesce(p_about, '')), ''), price = p_price, active = coalesce(p_active, true) where gym_id = my_gym_id() and key = p_key;
  if not found then raise exception 'Package not found'; end if;
end $$;

-- a package entered by mistake: takes out the package and its receipt
create or replace function public.online_remove(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s online_subs;
begin
  if not is_owner() then raise exception 'Only the administrator can remove a package' using errcode = '42501'; end if;
  select * into s from online_subs where id = p_id and gym_id = my_gym_id();
  if not found then raise exception 'Package not found'; end if;
  delete from online_subs where id = s.id;
  if s.sale_id is not null then delete from sales where id = s.sale_id; end if;
end $$;

-- the client joins the gym: gym number, fingerprint ID, plan and admission fee in one step.
-- Days left on the online package carry on as Giants Plus, so nothing they paid for is lost.
create or replace function public.online_join_gym(p_member uuid, p_plan uuid, p_start date default null, p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method payment_method default 'cash', p_discount numeric default 0, p_due_by date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g gyms; m members; pl plans; sub subscriptions; pay payments; v_price numeric; v_adm numeric; v_disc numeric; v_start date := coalesce(p_start, current_date); en date; code text;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and is_online for update;
  if not found then raise exception 'Online client not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into g from gyms where id = m.gym_id;
  select * into pl from plans where id = p_plan and gym_id = g.id and active and (section is null or section = m.section);
  if not found then raise exception 'Choose a membership plan'; end if;
  v_adm   := case when m.section = 'ladies' then coalesce(g.admission_fee_ladies, g.admission_fee) else g.admission_fee end;
  v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
  v_adm   := coalesce(case when is_boss() then coalesce(p_admission, v_adm) else v_adm end, 0);
  v_disc  := check_discount(p_discount, v_price);
  if coalesce(p_amount, 0) > v_price - v_disc + v_adm then raise exception 'The amount received is more than the total'; end if;
  code := m.member_code;
  if code is null or code like 'ONL-%' then
    update gyms set next_member_no = next_member_no + 1 where id = g.id returning next_member_no - 1 into g.next_member_no;
    code := g.member_prefix || '-' || lpad(g.next_member_no::text, 4, '0');
  end if;
  select max(end_date) into en from online_subs where member_id = m.id and end_date >= current_date;
  perform set_config('gg.online_move', '1', true);
  update members set is_online = false, active = true, member_code = code, join_date = case when m.member_code like 'ONL-%' then current_date else m.join_date end,
         bio_id = coalesce(bio_id, bio_next_member_id(g.id)) where id = m.id returning * into m;
  perform set_config('gg.online_move', '', true);
  if en is not null then
    insert into member_plus (gym_id, member_id, start_date, end_date, months, amount) values (g.id, m.id, current_date, en, greatest(1, least(24, ceil((en - current_date + 1) / 31.0)::int)), 0);
  end if;
  insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
  values (g.id, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, v_adm, auth.uid(), v_disc, case when coalesce(p_amount, 0) < v_price - v_disc + v_adm then p_due_by end)
  returning * into sub;
  if coalesce(p_amount, 0) > 0 then
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
    values (g.id, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Registration') returning * into pay;
  end if;
  return jsonb_build_object('member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section, 'registration_status', m.registration_status, 'bio_id', m.bio_id,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date, 'price', sub.price, 'admission_fee', sub.admission_fee, 'discount', sub.discount, 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no, 'balance', sub.price + sub.admission_fee - coalesce(pay.amount, 0));
end $$;

-- a past member trains online from now on (keeps their member number, history and login)
create or replace function public.online_from_member(p_member uuid, p_package text) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id() and not is_online for update;
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if m.is_self or m.is_test or m.registration_status <> 'approved' then raise exception 'This member can''t be moved'; end if;
  if m.phone is null then raise exception 'Add their mobile number first: they sign in to the app with it'; end if;
  if not exists (select 1 from online_packages where gym_id = m.gym_id and key = p_package) then raise exception 'Choose a package'; end if;
  if exists (select 1 from subscriptions where member_id = m.id and not cancelled and end_date >= current_date) then raise exception 'Their gym membership is still running. They already have the app; move them after it ends.'; end if;
  if exists (select 1 from subscriptions a where a.member_id = m.id and not a.cancelled and a.price + a.admission_fee > (select coalesce(sum(amount), 0) from payments x where x.subscription_id = a.id)) then
    raise exception 'They still owe a gym fee. Collect it first.'; end if;
  if exists (select 1 from locker_uses where member_id = m.id and ended_at is null) then raise exception 'They still have a locker. Give it back first.'; end if;
  perform set_config('gg.online_move', '1', true);
  update members set is_online = true, active = true, bio_id = null, online_package = p_package where id = m.id;
  perform set_config('gg.online_move', '', true);
  perform notify(m.gym_id, 'new_member', 'New online client', format('%s · %s · was a gym member', m.full_name, m.member_code), 'member:' || m.id, 'onl:' || m.id || ':' || current_date, null, m.section::text);
end $$;

do $$ declare f text; begin
  foreach f in array array['online_register(text,text,gym_section,text,date,text,text,text,text,text,uuid)', 'online_sell(uuid,text,integer,numeric,text,text,boolean)', 'online_set_trainer(uuid,uuid)',
    'online_package_save(text,text,text,numeric,boolean)', 'online_remove(uuid)', 'online_join_gym(uuid,uuid,date,numeric,numeric,numeric,payment_method,numeric,date)', 'online_from_member(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
notify pgrst, 'reload schema';
