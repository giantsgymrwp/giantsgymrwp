-- 071: lockers for staff (and the administrator). Run after 070. Safe to run again.
-- A locker can be given to a staff member instead of a member: no fee, no receipt, never "overdue".

alter table public.locker_uses add column if not exists staff_id uuid references public.staff(id) on delete set null;
create index if not exists locker_uses_staff_idx on public.locker_uses (staff_id) where ended_at is null;

-- staff the desk can pick from (names only)
create or replace function public.locker_staff_list() returns table (id uuid, full_name text, role text, section public.gym_section)
language plpgsql stable security definer set search_path = public as $$
declare me staff := locker_me();
begin
  return query select s.id, s.full_name, s.role::text, s.section from staff s where s.gym_id = me.gym_id and s.active order by s.full_name;
end $$;
grant execute on function public.locker_staff_list() to authenticated;
revoke all on function public.locker_staff_list() from anon;

drop function if exists public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid);
create or replace function public.locker_assign(p_locker uuid, p_member uuid default null, p_name text default null, p_months int default 1,
  p_amount numeric default null, p_method public.payment_method default 'cash', p_ref text default null, p_deposit numeric default 0,
  p_note text default null, p_recv uuid default null, p_staff uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; mem members; st staff; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 0);
begin
  select * into l from lockers where id = p_locker and gym_id = me.gym_id for update;
  perform locker_check(me, l);
  if not l.active then raise exception 'Locker % has been removed', l.number; end if;
  if l.out_of_order then raise exception 'Locker % is marked out of order', l.number; end if;
  if exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then raise exception 'Locker % is already taken', l.number; end if;

  if p_staff is not null then                        -- staff: free, no receipt
    select * into st from staff where id = p_staff and gym_id = me.gym_id and active;
    if not found then raise exception 'Staff member not found'; end if;
    insert into locker_uses (gym_id, locker_id, staff_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
    values (me.gym_id, l.id, st.id, st.full_name, today, null, greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
    returning * into u;
    return jsonb_build_object('use', to_jsonb(u), 'sale', null);
  end if;

  if p_member is not null then
    select * into mem from members where id = p_member and gym_id = me.gym_id;
    if not found then raise exception 'Member not found'; end if;
  elsif nullif(trim(p_name), '') is null then
    raise exception 'Choose a member or a staff member';
  end if;
  if l.rent > 0 and mo = 0 then raise exception 'Locker % has a fee of Rs % a month: choose how many months', l.number, to_char(l.rent, 'FM999,999,990'); end if;
  insert into locker_uses (gym_id, locker_id, member_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
  values (me.gym_id, l.id, p_member, case when p_member is null then trim(p_name) end, today,
          case when mo > 0 then (today + make_interval(months => mo))::date - 1 end,
          greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
  returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;
grant execute on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid) to authenticated;
revoke all on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid) from anon;

-- staff lockers never take a fee
create or replace function public.locker_renew(p_use uuid, p_months int default 1, p_amount numeric default null, p_method public.payment_method default 'cash',
  p_ref text default null, p_recv uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 1); fromd date;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  if u.staff_id is not null then raise exception 'Staff lockers have no fee'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  fromd := case when u.paid_until is not null and u.paid_until >= today - 1 then u.paid_until + 1 else today end;
  update locker_uses set paid_until = (fromd + make_interval(months => mo))::date - 1 where id = u.id returning * into u;
  s := locker_take_rent(me, l, u, mo, coalesce(p_amount, l.rent * mo), p_method, p_ref, p_recv, mo || ' more month' || case when mo = 1 then '' else 's' end);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;
