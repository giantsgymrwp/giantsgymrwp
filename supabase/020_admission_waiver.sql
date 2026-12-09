-- =====================================================================
-- Giants Gym: switch off the admission fee at registration
--   • The administrator can switch it off straight away.
--   • A receptionist or the manager can ask; the fee stays owed until the
--     administrator approves (then it is removed from what the member owes)
--     or declines (then it stays owed).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 014 first. Safe to run again.)
-- =====================================================================

create table if not exists public.admission_waivers (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  member_id       uuid not null references public.members(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  amount          numeric(10,2) not null,
  section         public.gym_section,
  reason          text,
  status          text not null default 'requested' check (status in ('requested', 'approved', 'declined')),
  requested_by    uuid default auth.uid() references public.staff(id) on delete set null,
  requested_at    timestamptz not null default now(),
  decided_by      uuid references public.staff(id) on delete set null,
  decided_at      timestamptz,
  decision_note   text
);
create index if not exists admission_waivers_gym_idx on public.admission_waivers (gym_id, status, requested_at desc);

alter table public.admission_waivers enable row level security;
drop policy if exists aw_read on public.admission_waivers;
drop policy if exists aw_insert on public.admission_waivers;
create policy aw_insert on public.admission_waivers for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and requested_by = auth.uid() and status = 'requested');
create policy aw_read on public.admission_waivers for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or requested_by = auth.uid() or (section is not null and desk_ok(section))));
grant select, insert on public.admission_waivers to authenticated;
grant all on public.admission_waivers to service_role;

drop function if exists public.register_member(text, text, public.gym_section, date, text, text, text, text, text, text, text, uuid, date, numeric, numeric, numeric, public.payment_method, numeric, date);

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
  if coalesce(trim(p_phone), '') = '' then raise exception 'Enter a phone number'; end if;

  insert into members (gym_id, full_name, phone, section, date_of_birth, emergency_contact_name, emergency_contact_phone, notes)
  values (gid, p_full_name, p_phone, p_section, p_date_of_birth, nullif(trim(p_emergency_name), ''), nullif(trim(p_emergency_phone), ''), nullif(trim(p_notes), ''))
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

-- Add a reason to a request (the app calls this right after registering)
create or replace function public.waiver_reason(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update admission_waivers set reason = nullif(trim(p_reason), '')
   where id = p_id and gym_id = my_gym_id() and requested_by = auth.uid() and status = 'requested';
end $$;

-- The administrator approves (fee removed from what the member owes) or declines (fee stays owed)
create or replace function public.decide_waiver(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w admission_waivers;
begin
  if not is_owner() then raise exception 'Only the administrator can approve or decline this'; end if;
  select * into w from admission_waivers where id = p_id and gym_id = my_gym_id() and status = 'requested';
  if not found then raise exception 'This request was already decided'; end if;
  update admission_waivers set status = case when p_approve then 'approved' else 'declined' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = w.id;
  if p_approve then update subscriptions set admission_fee = 0 where id = w.subscription_id; end if;
end $$;

revoke all on function public.waiver_reason(uuid, text), public.decide_waiver(uuid, boolean, text) from public, anon;
grant execute on function public.waiver_reason(uuid, text), public.decide_waiver(uuid, boolean, text) to authenticated;

-- Bell (if 012 was run)
do $do$ begin
  if to_regclass('public.notification_kinds') is null then return; end if;
  insert into public.notification_kinds (kind, default_roles, personal) values ('waiver_request', '{owner}', false), ('waiver_decided', '{}', true)
  on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

  create or replace function public.notify_waiver() returns trigger
  language plpgsql security definer set search_path = public as $f$
  declare nm text := (select full_name || coalesce(' · ' || member_code, '') from members where id = new.member_id);
  begin
    if tg_op = 'INSERT' then
      perform notify(new.gym_id, 'waiver_request', 'Admission fee: switch off?',
        format('%s · Rs %s · asked by %s', nm, to_char(new.amount, 'FM999,999,990'), coalesce((select full_name from staff where id = new.requested_by), 'staff')),
        'member:' || new.member_id, 'waiver:' || new.id, null, new.section::text);
    elsif tg_op = 'UPDATE' and new.reason is distinct from old.reason and new.status = 'requested' and new.reason is not null then
      -- the reason arrives a moment after the request: replace the first notification with one that has it
      delete from notifications where dedupe_key = 'waiver:' || new.id and read_at is null;
      perform notify(new.gym_id, 'waiver_request', 'Admission fee: switch off?',
        format('%s · Rs %s · asked by %s · "%s"', nm, to_char(new.amount, 'FM999,999,990'), coalesce((select full_name from staff where id = new.requested_by), 'staff'), new.reason),
        'member:' || new.member_id, 'waiver2:' || new.id, null, new.section::text);
    elsif tg_op = 'UPDATE' and new.status <> old.status and new.requested_by is not null then
      perform notify(new.gym_id, 'waiver_decided', 'Admission fee ' || case when new.status = 'approved' then 'switched off' else 'kept' end,
        format('%s · Rs %s%s', nm, to_char(new.amount, 'FM999,999,990'), coalesce(' · ' || new.decision_note, '')),
        'member:' || new.member_id, 'waiverdone:' || new.id, new.requested_by);
    end if;
    return new;
  end $f$;
  drop trigger if exists admission_waivers_notify on public.admission_waivers;
  create trigger admission_waivers_notify after insert or update on public.admission_waivers for each row execute function public.notify_waiver();
end $do$;

-- Done. You should see "Success. No rows returned".
