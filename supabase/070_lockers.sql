-- 070: Lockers (Front desk > Lockers)
-- Safe to run again.
--
-- lockers       one row per locker: number, section (gents / ladies / both), monthly rent (0 = free), out of order
-- locker_uses   who has a locker: from when, paid until (empty = free locker), key deposit, ended (key back)
-- Rent is taken as a sale (kind 'locker'), so it shows in Payments with a receipt, like the Shop.
-- Receptionists see and use their own section's lockers; the administrator and manager add and edit lockers.

create table if not exists public.lockers (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  section      public.gym_section,
  number       text not null check (length(trim(number)) between 1 and 12),
  rent         numeric(10,2) not null default 0 check (rent >= 0),
  note         text,
  out_of_order boolean not null default false,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create unique index if not exists lockers_number_uq on public.lockers (gym_id, section, lower(trim(number))) nulls not distinct;

create table if not exists public.locker_uses (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  locker_id    uuid not null references public.lockers(id) on delete cascade,
  member_id    uuid references public.members(id) on delete set null,
  holder_name  text,
  start_date   date not null default current_date,
  paid_until   date,
  deposit      numeric(10,2) not null default 0 check (deposit >= 0),
  note         text,
  assigned_by  uuid references public.staff(id) on delete set null,
  created_at   timestamptz not null default now(),
  ended_at     timestamptz,
  ended_by     uuid references public.staff(id) on delete set null,
  end_note     text,
  deposit_back boolean
);
create unique index if not exists locker_uses_open_uq on public.locker_uses (locker_id) where ended_at is null;
create index if not exists locker_uses_member_idx on public.locker_uses (member_id) where ended_at is null;

alter table public.lockers enable row level security;
alter table public.locker_uses enable row level security;
grant select on public.lockers, public.locker_uses to authenticated;
grant all on public.lockers, public.locker_uses to service_role;

create or replace function public.locker_sees(p_section public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff s where s.id = auth.uid() and s.active and s.role in ('owner', 'manager', 'front_desk')
                  and (s.role <> 'front_desk' or s.section is null or p_section is null or p_section = s.section))
$$;
grant execute on function public.locker_sees(public.gym_section) to authenticated;

drop policy if exists lockers_read on public.lockers;
create policy lockers_read on public.lockers for select to authenticated using (gym_id = my_gym_id() and locker_sees(section));
drop policy if exists locker_uses_read on public.locker_uses;
create policy locker_uses_read on public.locker_uses for select to authenticated
  using (gym_id = my_gym_id() and exists (select 1 from lockers l where l.id = locker_id and locker_sees(l.section)));

insert into public.notification_kinds (kind, default_roles, personal)
values ('locker_price', '{owner,manager}', false)
on conflict (kind) do nothing;

-- ---------- who may do what ----------
create or replace function public.locker_me() returns staff
language plpgsql stable security definer set search_path = public as $$
declare me staff;
begin
  select * into me from staff where id = auth.uid() and active and gym_id = my_gym_id();
  if not found or me.role not in ('owner', 'manager', 'front_desk') then raise exception 'Only the front desk, manager or administrator can manage lockers'; end if;
  return me;
end $$;

create or replace function public.locker_check(me staff, l lockers) returns void
language plpgsql stable as $$
begin
  if l.id is null or l.gym_id <> me.gym_id then raise exception 'Locker not found'; end if;
  if me.role = 'front_desk' and me.section is not null and l.section is not null and l.section <> me.section then
    raise exception 'Locker % is in the % section', l.number, l.section;
  end if;
end $$;

-- ---------- add / edit lockers (administrator, manager) ----------
create or replace function public.locker_save(p_id uuid, p_number text, p_section public.gym_section default null, p_rent numeric default 0,
  p_note text default null, p_out boolean default false, p_active boolean default true)
returns lockers language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers;
begin
  if me.role not in ('owner', 'manager') then raise exception 'Only the administrator or manager can add or change lockers'; end if;
  if p_id is null then
    insert into lockers (gym_id, section, number, rent, note, out_of_order, active)
    values (me.gym_id, p_section, trim(p_number), greatest(coalesce(p_rent, 0), 0), nullif(trim(p_note), ''), coalesce(p_out, false), coalesce(p_active, true))
    returning * into l;
  else
    update lockers set section = p_section, number = trim(p_number), rent = greatest(coalesce(p_rent, 0), 0), note = nullif(trim(p_note), ''),
           out_of_order = coalesce(p_out, false), active = coalesce(p_active, true)
     where id = p_id and gym_id = me.gym_id returning * into l;
    if not found then raise exception 'Locker not found'; end if;
    if not l.active and exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then
      raise exception 'Locker % is in use. Free it first, then remove it.', l.number;
    end if;
  end if;
  return l;
exception when unique_violation then
  raise exception 'There is already a locker % in this section', trim(p_number);
end $$;

create or replace function public.locker_add_range(p_from int, p_to int, p_section public.gym_section default null, p_rent numeric default 0, p_prefix text default '')
returns int language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); n int := 0; k int;
begin
  if me.role not in ('owner', 'manager') then raise exception 'Only the administrator or manager can add lockers'; end if;
  if p_from is null or p_to is null or p_from < 0 or p_to < p_from then raise exception 'Give a range like 1 to 40'; end if;
  if p_to - p_from >= 500 then raise exception 'Add at most 500 lockers at a time'; end if;
  for k in p_from .. p_to loop
    begin
      insert into lockers (gym_id, section, number, rent) values (me.gym_id, p_section, coalesce(trim(p_prefix), '') || k, greatest(coalesce(p_rent, 0), 0));
      n := n + 1;
    exception when unique_violation then null;   -- already there: skip
    end;
  end loop;
  return n;
end $$;

-- ---------- rent as a sale ----------
create or replace function public.locker_take_rent(me staff, l lockers, u locker_uses, p_months int, p_amount numeric, p_method public.payment_method,
  p_ref text, p_recv uuid, p_what text) returns sales
language plpgsql security definer set search_path = public as $$
declare s sales; recv staff; mem members; list numeric := l.rent * greatest(coalesce(p_months, 0), 0);
begin
  if coalesce(p_amount, 0) <= 0 then return null; end if;
  select * into recv from staff where id = coalesce(p_recv, auth.uid()) and gym_id = me.gym_id;
  if not found then recv := me; end if;
  if u.member_id is not null then select * into mem from members where id = u.member_id; end if;
  insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by)
  values (me.gym_id, 'locker',
          format('Locker %s · %s · %s', l.number, p_what, coalesce(mem.full_name, u.holder_name, 'holder')),
          p_amount, coalesce(p_method, 'cash'), u.member_id, coalesce(l.section, mem.section), nullif(trim(p_ref), ''), recv.id)
  returning * into s;
  if me.role = 'front_desk' and list > 0 and p_amount <> list then
    perform notify(me.gym_id, 'locker_price', format('Locker rent changed on receipt S%s', s.receipt_no),
      format('Locker %s: Rs %s instead of Rs %s · by %s', l.number, to_char(p_amount, 'FM999,999,990'), to_char(list, 'FM999,999,990'), me.full_name),
      'lockers', 'lockerprice:' || s.id, null, coalesce(l.section, mem.section)::text);
  end if;
  return s;
end $$;
revoke all on function public.locker_take_rent(staff, lockers, locker_uses, int, numeric, public.payment_method, text, uuid, text) from public, anon, authenticated;

-- ---------- give a locker ----------
create or replace function public.locker_assign(p_locker uuid, p_member uuid default null, p_name text default null, p_months int default 1,
  p_amount numeric default null, p_method public.payment_method default 'cash', p_ref text default null, p_deposit numeric default 0,
  p_note text default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; mem members; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 0);
begin
  select * into l from lockers where id = p_locker and gym_id = me.gym_id for update;
  perform locker_check(me, l);
  if not l.active then raise exception 'Locker % has been removed', l.number; end if;
  if l.out_of_order then raise exception 'Locker % is marked out of order', l.number; end if;
  if exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then raise exception 'Locker % is already taken', l.number; end if;
  if p_member is not null then
    select * into mem from members where id = p_member and gym_id = me.gym_id;
    if not found then raise exception 'Member not found'; end if;
  elsif nullif(trim(p_name), '') is null then
    raise exception 'Choose a member or type the name of the person';
  end if;
  if l.rent > 0 and mo = 0 then raise exception 'Locker % has rent of Rs % a month: choose how many months', l.number, to_char(l.rent, 'FM999,999,990'); end if;
  insert into locker_uses (gym_id, locker_id, member_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
  values (me.gym_id, l.id, p_member, case when p_member is null then trim(p_name) end, today,
          case when mo > 0 then (today + make_interval(months => mo))::date - 1 end,
          greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
  returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;

-- ---------- more months ----------
create or replace function public.locker_renew(p_use uuid, p_months int default 1, p_amount numeric default null, p_method public.payment_method default 'cash',
  p_ref text default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 1); fromd date;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  fromd := case when u.paid_until is not null and u.paid_until >= today - 1 then u.paid_until + 1 else today end;   -- late: counts from today
  update locker_uses set paid_until = (fromd + make_interval(months => mo))::date - 1 where id = u.id returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' more month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;

-- ---------- key back ----------
create or replace function public.locker_release(p_use uuid, p_note text default null, p_deposit_back boolean default null)
returns locker_uses language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is already free'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  update locker_uses set ended_at = now(), ended_by = me.id, end_note = nullif(trim(p_note), ''),
         deposit_back = case when u.deposit > 0 then coalesce(p_deposit_back, true) end
   where id = u.id returning * into u;
  return u;
end $$;

-- ---------- move to another locker (same paid-until) ----------
create or replace function public.locker_move(p_use uuid, p_to uuid)
returns locker_uses language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); a lockers; b lockers; u locker_uses;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  select * into a from lockers where id = u.locker_id; perform locker_check(me, a);
  select * into b from lockers where id = p_to and gym_id = me.gym_id for update; perform locker_check(me, b);
  if not b.active or b.out_of_order then raise exception 'Locker % cannot be used', b.number; end if;
  if exists (select 1 from locker_uses where locker_id = b.id and ended_at is null) then raise exception 'Locker % is already taken', b.number; end if;
  update locker_uses set locker_id = b.id, note = concat_ws(' · ', note, format('moved from locker %s on %s', a.number, to_char(gym_today(), 'DD Mon')))
   where id = u.id returning * into u;
  return u;
end $$;

revoke all on function public.locker_me(), public.locker_check(staff, lockers) from public, anon;
grant execute on function public.locker_save(uuid, text, public.gym_section, numeric, text, boolean, boolean), public.locker_add_range(int, int, public.gym_section, numeric, text),
  public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid),
  public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid), public.locker_release(uuid, text, boolean), public.locker_move(uuid, uuid) to authenticated;
revoke all on function public.locker_save(uuid, text, public.gym_section, numeric, text, boolean, boolean), public.locker_add_range(int, int, public.gym_section, numeric, text),
  public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid),
  public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid), public.locker_release(uuid, text, boolean), public.locker_move(uuid, uuid) from anon;
