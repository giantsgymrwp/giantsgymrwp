-- 075: a locker's own period (separate from the membership). Run after 070 and 071. Safe to run again.
-- Give or renew a locker for whole months, or for chosen dates (from … to …). The fee is taken as before.

-- fee check against the list fee for the period (whole months: fee x months; chosen dates: fee x days / 30)
create or replace function public.locker_take_rent2(me staff, l lockers, u locker_uses, p_list numeric, p_amount numeric, p_method public.payment_method,
  p_ref text, p_recv uuid, p_what text) returns sales
language plpgsql security definer set search_path = public as $$
declare s sales; recv staff; mem members; list numeric := coalesce(p_list, 0);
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
revoke all on function public.locker_take_rent2(staff, lockers, locker_uses, numeric, numeric, public.payment_method, text, uuid, text) from public, anon, authenticated;

drop function if exists public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid);
create or replace function public.locker_assign(p_locker uuid, p_member uuid default null, p_name text default null, p_months int default 1,
  p_amount numeric default null, p_method public.payment_method default 'cash', p_ref text default null, p_deposit numeric default 0,
  p_note text default null, p_recv uuid default null, p_staff uuid default null, p_start date default null, p_until date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; mem members; st staff; today date := gym_today();
  mo int := greatest(coalesce(p_months, 0), 0); d0 date := coalesce(p_start, gym_today()); d1 date; what text; lst numeric;
begin
  select * into l from lockers where id = p_locker and gym_id = me.gym_id for update;
  perform locker_check(me, l);
  if not l.active then raise exception 'Locker % has been removed', l.number; end if;
  if l.out_of_order then raise exception 'Locker % is marked out of order', l.number; end if;
  if exists (select 1 from locker_uses where locker_id = l.id and ended_at is null) then raise exception 'Locker % is already taken', l.number; end if;
  if d0 < today - 62 or d0 > today + 62 then raise exception 'The locker start date must be within two months of today'; end if;

  if p_staff is not null then                        -- staff: free, no receipt
    select * into st from staff where id = p_staff and gym_id = me.gym_id and active;
    if not found then raise exception 'Staff member not found'; end if;
    insert into locker_uses (gym_id, locker_id, staff_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
    values (me.gym_id, l.id, st.id, st.full_name, d0, null, greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
    returning * into u;
    return jsonb_build_object('use', to_jsonb(u), 'sale', null);
  end if;

  if p_member is not null then
    select * into mem from members where id = p_member and gym_id = me.gym_id;
    if not found then raise exception 'Member not found'; end if;
  elsif nullif(trim(p_name), '') is null then
    raise exception 'Choose a member or a staff member';
  end if;
  if p_until is not null then
    if p_until < d0 then raise exception 'The locker end date is before its start date'; end if;
    if p_until > d0 + 400 then raise exception 'Give a locker for at most about a year at a time'; end if;
    d1 := p_until; what := to_char(d0, 'FMDD Mon') || ' – ' || to_char(d1, 'FMDD Mon YYYY');
  elsif mo > 0 then
    d1 := (d0 + make_interval(months => mo))::date - 1; what := mo || ' month' || case when mo = 1 then '' else 's' end;
  end if;
  if l.rent > 0 and d1 is null then raise exception 'Locker % has a fee of Rs % a month: choose how long', l.number, to_char(l.rent, 'FM999,999,990'); end if;
  lst := case when p_until is not null then round(l.rent * (d1 - d0 + 1) / 30.0) else l.rent * mo end;
  insert into locker_uses (gym_id, locker_id, member_id, holder_name, start_date, paid_until, deposit, note, assigned_by)
  values (me.gym_id, l.id, p_member, case when p_member is null then trim(p_name) end, d0, d1,
          greatest(coalesce(p_deposit, 0), 0), nullif(trim(p_note), ''), me.id)
  returning * into u;
  s := locker_take_rent2(me, l, u, lst, coalesce(p_amount, lst), p_method, p_ref, p_recv, coalesce(what, 'locker'));
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;
grant execute on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid, date, date) to authenticated;
revoke all on function public.locker_assign(uuid, uuid, text, int, numeric, public.payment_method, text, numeric, text, uuid, uuid, date, date) from anon;

drop function if exists public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid);
create or replace function public.locker_renew(p_use uuid, p_months int default 1, p_amount numeric default null, p_method public.payment_method default 'cash',
  p_ref text default null, p_recv uuid default null, p_until date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me staff := locker_me(); l lockers; u locker_uses; s sales; today date := gym_today(); mo int := greatest(coalesce(p_months, 0), 1); fromd date; d1 date; what text; lst numeric;
begin
  select * into u from locker_uses where id = p_use and gym_id = me.gym_id and ended_at is null for update;
  if not found then raise exception 'This locker is no longer given to anyone'; end if;
  if u.staff_id is not null then raise exception 'Staff lockers have no fee'; end if;
  select * into l from lockers where id = u.locker_id;
  perform locker_check(me, l);
  fromd := case when u.paid_until is not null and u.paid_until >= today - 1 then u.paid_until + 1 else today end;   -- late: counts from today
  if p_until is not null then
    if p_until < fromd then raise exception 'Choose an end date after %', to_char(fromd - 1, 'FMDD Mon YYYY'); end if;
    if p_until > fromd + 400 then raise exception 'Renew a locker for at most about a year at a time'; end if;
    d1 := p_until; what := 'till ' || to_char(d1, 'FMDD Mon YYYY');
  else
    d1 := (fromd + make_interval(months => mo))::date - 1; what := mo || ' more month' || case when mo = 1 then '' else 's' end;
  end if;
  lst := case when p_until is not null then round(l.rent * (d1 - fromd + 1) / 30.0) else l.rent * mo end;
  update locker_uses set paid_until = d1 where id = u.id returning * into u;
  s := locker_take_rent2(me, l, u, lst, coalesce(p_amount, lst), p_method, p_ref, p_recv, what);
  return jsonb_build_object('use', to_jsonb(u), 'sale', to_jsonb(s));
end $$;
grant execute on function public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid, date) to authenticated;
revoke all on function public.locker_renew(uuid, int, numeric, public.payment_method, text, uuid, date) from anon;

notify pgrst, 'reload schema';
