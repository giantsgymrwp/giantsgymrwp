-- =====================================================================
-- Giants Gym: a separate admission fee for gents and for ladies
--   * Set both in Plans & Fees -> Admission fee. Until the ladies' fee is set, ladies pay the same as now.
--   * Used at registration (typed or scanned) by the member's own section, and shown on the website when fees are shown.
--   * Members who already registered are not changed.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 022, 034 and 056 first. Safe to run again; if one of those is ever run again, run this one after it.)
-- =====================================================================
alter table public.gyms add column if not exists admission_fee_ladies numeric(10,2) check (admission_fee_ladies >= 0);

-- managers may change it too, like the admission fee
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
declare free text[] := array['gents_open', 'gents_close', 'ladies_open', 'ladies_close', 'section_hours', 'admission_fee', 'admission_fee_ladies', 'next_member_no', 'day_pass_price', 'day_pass_price_ladies', 'day_pass_types'];
begin
  if auth.uid() is not null and not is_owner()
     and (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'Only the administrator can change the gym details and these settings';
  end if;
  return new;
end $$;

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
  -- each section has its own admission fee; ladies pay the gents' one until theirs is set
  if p_section = 'ladies' then g.admission_fee := coalesce(g.admission_fee_ladies, g.admission_fee); end if;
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

create or replace function public.public_gym_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', g.name, 'address', g.address, 'phone', g.phone,
    'gents_open', to_char(g.gents_open, 'HH24:MI'), 'gents_close', to_char(g.gents_close, 'HH24:MI'),
    'ladies_open', to_char(g.ladies_open, 'HH24:MI'), 'ladies_close', to_char(g.ladies_close, 'HH24:MI'),
    'season', gym_season(g.id),
    'slots', jsonb_build_object('gents', section_slots(g.id, 'gents'), 'ladies', section_slots(g.id, 'ladies')),
    'seasons', g.section_hours - 'mode',
    'timezone', g.timezone,
    'community', case when coalesce((g.public_info ->> 'show_community')::boolean, true) then g.whatsapp_community_url end,
    'info', g.public_info - 'show_prices',
    'supervisor', jsonb_build_object('name', g.supervisor ->> 'name', 'title', g.supervisor ->> 'title', 'credentials', g.supervisor ->> 'credentials'),
    'admission_fee', case when (g.public_info ->> 'show_prices')::boolean then g.admission_fee end,
    'admission', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.admission_fee, 'ladies', coalesce(g.admission_fee_ladies, g.admission_fee)) end,
    'day_pass', case when (g.public_info ->> 'show_prices')::boolean then jsonb_build_object('gents', g.day_pass_price, 'ladies', coalesce(g.day_pass_price_ladies, g.day_pass_price)) end,
    'plans', case when (g.public_info ->> 'show_prices')::boolean then
      (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'days', p.duration_days, 'months', p.duration_months,
                                                    'section', p.section, 'pt', p.includes_pt) order by p.section nulls first, p.price), '[]'::jsonb)
         from plans p where p.gym_id = g.id and p.active) end)
  from gyms g order by g.created_at limit 1
$$;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
