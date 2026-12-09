-- =====================================================================
-- Giants Gym: register with just a name (administrator only)
--   • The administrator can register someone with only their name; the
--     phone, plan etc. are filled in later. Everyone else still needs a phone.
--   • Such members are marked "Needs details" in Members and listed under
--     Needs attention on the dashboard until the details are filled in.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 020 first. Safe to run again.)
-- =====================================================================

alter table public.members add column if not exists details_pending boolean not null default false;

create or replace function public.register_member(
  p_full_name text, p_phone text, p_section public.gym_section,
  p_date_of_birth date default null,
  p_emergency_name text default null, p_emergency_phone text default null, p_notes text default null,
  p_blood_pressure text default null, p_conditions text default null, p_injuries text default null, p_medications text default null,
  p_plan uuid default null, p_start date default null,
  p_price numeric default null, p_admission numeric default null,
  p_amount numeric default null, p_method public.payment_method default 'cash',
  p_discount numeric default 0, p_due_by date default null,
  p_waive_admission boolean default false
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  gid uuid := my_gym_id();
  g gyms; m members; pl plans; sub subscriptions; pay payments;
  v_price numeric; v_adm numeric; v_disc numeric := 0; v_start date := coalesce(p_start, current_date); w admission_waivers;
begin
  if gid is null then raise exception 'Your login isn''t linked to a gym'; end if;
  select * into g from gyms where id = gid;
  -- only the administrator may register with just a name; the rest is filled in later
  if coalesce(trim(p_phone), '') = '' and not is_owner() then raise exception 'Enter a phone number'; end if;

  insert into members (gym_id, full_name, phone, section, date_of_birth, emergency_contact_name, emergency_contact_phone, notes, details_pending)
  values (gid, p_full_name, nullif(trim(p_phone), ''), p_section, p_date_of_birth, nullif(trim(p_emergency_name), ''), nullif(trim(p_emergency_phone), ''), nullif(trim(p_notes), ''),
          coalesce(trim(p_phone), '') = '' or p_plan is null)
  returning * into m;

  if coalesce(p_blood_pressure, p_conditions, p_injuries, p_medications) is not null then
    insert into health_screening (member_id, gym_id, blood_pressure, conditions, injuries, medications, updated_by)
    values (m.id, gid, nullif(trim(p_blood_pressure), ''), nullif(trim(p_conditions), ''), nullif(trim(p_injuries), ''), nullif(trim(p_medications), ''), auth.uid());
  end if;

  if p_plan is not null then
    select * into pl from plans where id = p_plan and gym_id = gid and active;
    if not found then raise exception 'Choose a membership plan'; end if;
    v_price := case when is_boss() then coalesce(p_price, pl.price) else pl.price end;
    v_adm   := case when is_boss() then coalesce(p_admission, g.admission_fee) else g.admission_fee end;
    -- the administrator switches the admission fee off straight away; anyone else asks for it
    if p_waive_admission and is_owner() then v_adm := 0; end if;
    v_disc  := check_discount(p_discount, v_price);
    if coalesce(p_amount, 0) > v_price - v_disc + v_adm then raise exception 'The amount received is more than the total'; end if;
    insert into subscriptions (gym_id, member_id, plan_id, start_date, end_date, price, admission_fee, created_by, discount, balance_due_date)
    values (gid, m.id, pl.id, v_start, plan_end(pl, v_start), v_price - v_disc, v_adm, auth.uid(), v_disc,
            case when coalesce(p_amount, 0) < v_price - v_disc + v_adm then p_due_by end)
    returning * into sub;

    if coalesce(p_amount, 0) > 0 then
      insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, note)
      values (gid, m.id, sub.id, p_amount, coalesce(p_method, 'cash'), auth.uid(), 'Registration')
      returning * into pay;
    end if;

    if p_waive_admission and not is_owner() and v_adm > 0 then
      insert into admission_waivers (gym_id, member_id, subscription_id, amount, section)
      values (gid, m.id, sub.id, v_adm, m.section) returning * into w;
    end if;
  end if;

  return jsonb_build_object(
    'member_id', m.id, 'member_code', m.member_code, 'full_name', m.full_name, 'section', m.section,
    'registration_status', m.registration_status,
    'plan_name', pl.name, 'start_date', sub.start_date, 'end_date', sub.end_date,
    'price', sub.price, 'admission_fee', sub.admission_fee, 'discount', coalesce(sub.discount, 0), 'due_by', sub.balance_due_date,
    'paid', coalesce(pay.amount, 0), 'method', pay.method, 'receipt_no', pay.receipt_no,
    'balance', coalesce(sub.price + sub.admission_fee, 0) - coalesce(pay.amount, 0),
    'waiver', case when w.id is not null then 'requested' when p_waive_admission and is_owner() then 'approved' end);
end $$;


grant execute on function public.register_member(text, text, public.gym_section, date, text, text, text, text, text, text, text, uuid, date, numeric, numeric, numeric, public.payment_method, numeric, date, boolean) to authenticated;

create or replace view public.member_status with (security_invoker = true) as
select m.id as member_id, m.gym_id, m.section, m.full_name, m.member_code, m.phone, m.gender,
       m.registration_status, m.join_date, m.created_at,
       s.id as subscription_id, p.name as plan_name, s.start_date, s.end_date,
       case
         when m.registration_status = 'pending'  then 'pending'
         when m.registration_status = 'rejected' then 'rejected'
         when s.id is null                       then 'no_plan'
         when s.end_date < current_date          then 'expired'
         when s.end_date <= current_date + 7     then 'expiring_soon'
         else 'active'
       end as status,
       (s.end_date - current_date) as days_left,
       coalesce(s.price + s.admission_fee - (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = s.id), 0) as balance,
       coalesce((select sum(greatest(0, a.price + a.admission_fee - (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = a.id)))
                   from public.subscriptions a where a.member_id = m.id and not a.cancelled), 0) as total_owed,
       (select min(a.balance_due_date) from public.subscriptions a
         where a.member_id = m.id and not a.cancelled and a.balance_due_date is not null
           and a.price + a.admission_fee > (select coalesce(sum(amount), 0) from public.payments x where x.subscription_id = a.id)) as balance_due_date,
       s.discount,
       m.details_pending
from public.members m
left join lateral (
  select * from public.subscriptions s
   where s.member_id = m.id and not s.cancelled
   order by s.end_date desc limit 1
) s on true
left join public.plans p on p.id = s.plan_id
where m.active;

grant select on public.member_status to authenticated;

-- Done. You should see "Success. No rows returned".
