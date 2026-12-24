-- =====================================================================
-- Giants Gym: receptionists and managers can edit fees and receipts
--   • A membership's fee, admission fee and dates, and a payment's
--     amount, mode, date, plan and "received by" can now be corrected by
--     the administrator, managers and receptionists (their own section).
--   • Anyone other than the administrator must give a reason.
--   • Every edit is kept in fee_edits (before → after, who, why), and the
--     administrator and managers get a notification ("Fee or receipt edited").
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 076 first. Safe to run again.)
-- =====================================================================

create table if not exists public.fee_edits (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  member_id uuid references public.members(id) on delete cascade,
  kind text not null check (kind in ('payment', 'fee')),
  payment_id uuid references public.payments(id) on delete set null,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  receipt_no text,
  edited_by uuid references public.staff(id) on delete set null,
  before jsonb not null,
  after jsonb not null,
  summary text not null,
  reason text,
  edited_at timestamptz not null default now()
);
create index if not exists fee_edits_member on public.fee_edits (member_id, edited_at desc);
alter table public.fee_edits enable row level security;
drop policy if exists fee_edits_read on public.fee_edits;
create policy fee_edits_read on public.fee_edits for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or edited_by = auth.uid()));
revoke insert, update, delete on public.fee_edits from anon, authenticated;
grant select on public.fee_edits to authenticated;

insert into public.notification_kinds (kind, default_roles, personal)
values ('fee_edited', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- The lock from 023 still stops plain updates; these two functions are the way in.
create or replace function public.lock_subscription_edits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_owner() or old.created_at > now() - interval '30 minutes'
     or current_setting('gg.fee_edit', true) = '1' then return new; end if;
  if (new.start_date, new.end_date, new.price, new.admission_fee, new.plan_id)
     is distinct from (old.start_date, old.end_date, old.price, old.admission_fee, old.plan_id) then
    raise exception 'Only the administrator can change a membership''s dates or fees';
  end if;
  return new;
end $$;

-- who may edit this member's money: administrator, manager, or a receptionist of the member's section
create or replace function public.can_edit_fee(p_member uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m where m.id = p_member and m.gym_id = my_gym_id()
                 and (is_boss() or desk_ok(m.section)))
$$;

create or replace function public.fee_edit_log(p_gym uuid, p_member uuid, p_kind text, p_pay uuid, p_sub uuid, p_no text,
                                               p_before jsonb, p_after jsonb, p_summary text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare who staff; m members;
begin
  select * into who from staff where id = auth.uid();
  select * into m from members where id = p_member;
  insert into fee_edits (gym_id, member_id, kind, payment_id, subscription_id, receipt_no, edited_by, before, after, summary, reason)
  values (p_gym, p_member, p_kind, p_pay, p_sub, p_no, auth.uid(), p_before, p_after, p_summary, nullif(trim(p_reason), ''));
  perform notify(p_gym, 'fee_edited',
    format('%s edited %s', coalesce(who.full_name, 'Staff'), case when p_kind = 'payment' then 'receipt ' || coalesce(p_no, '') else 'a fee' end),
    format('%s%s · %s%s', coalesce(m.full_name, 'Member'), coalesce(' (' || m.member_code || ')', ''), p_summary,
           coalesce(' · Reason: ' || nullif(trim(p_reason), ''), '')),
    'member:' || p_member, 'fee_edit:' || gen_random_uuid());
end $$;
revoke all on function public.fee_edit_log(uuid, uuid, text, uuid, uuid, text, jsonb, jsonb, text, text) from public, anon, authenticated;

-- money as "Rs 5,000"
create or replace function public.rs(n numeric) returns text language sql immutable as $$ select 'Rs ' || to_char(coalesce(n, 0), 'FM999,999,990') $$;

/* ---------- a payment (receipt) ---------- */
create or replace function public.edit_payment(p_payment uuid, p_amount numeric, p_method text, p_paid_on date,
                                               p_recv uuid, p_sub uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p payments; n payments; lbl jsonb := '{"cash":"Cash","jazzcash":"JazzCash","easypaisa":"Easypaisa","bank_transfer":"Bank transfer","card":"Card"}';
        parts text[] := '{}'; s text; sub_name text; day0 date; recv_name text;
begin
  select * into p from payments where id = p_payment and gym_id = my_gym_id();
  if not found then raise exception 'Receipt not found'; end if;
  if not can_edit_fee(p.member_id) then raise exception 'You can''t edit this receipt'; end if;
  if not is_owner() and coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason for the change'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount'; end if;
  if not (lbl ? p_method) then raise exception 'Choose the mode of payment'; end if;
  if p_paid_on > (now() at time zone 'Asia/Karachi')::date then raise exception 'The date can''t be in the future'; end if;
  if p_sub is not null and not exists (select 1 from subscriptions where id = p_sub and member_id = p.member_id) then raise exception 'That plan isn''t this member''s'; end if;
  if p_recv is not null and not exists (select 1 from staff where id = p_recv and gym_id = p.gym_id) then raise exception 'Choose who received it'; end if;
  day0 := (p.paid_at at time zone 'Asia/Karachi')::date;

  if p_amount <> p.amount then parts := parts || format('%s → %s', rs(p.amount), rs(p_amount)); end if;
  if p_method <> p.method::text then parts := parts || format('%s → %s', lbl->>p.method::text, lbl->>p_method); end if;
  if p_paid_on is not null and p_paid_on <> day0 then parts := parts || format('date %s → %s', to_char(day0, 'DD Mon YYYY'), to_char(p_paid_on, 'DD Mon YYYY')); end if;
  if p_recv is not null and p_recv is distinct from p.received_by then
    select full_name into recv_name from staff where id = p_recv; parts := parts || format('received by %s', coalesce(recv_name, 'staff')); end if;
  if p_sub is distinct from p.subscription_id then
    select coalesce(pl.name, 'plan') into sub_name from subscriptions su left join plans pl on pl.id = su.plan_id where su.id = p_sub;
    parts := parts || case when p_sub is null then 'no plan' else format('counted towards %s', sub_name) end; end if;
  if array_length(parts, 1) is null then return to_jsonb(p); end if;
  s := array_to_string(parts, ', ');

  update payments set amount = p_amount, method = p_method::payment_method,
         received_by = coalesce(p_recv, received_by), subscription_id = p_sub,
         verified_at = case when p_method <> p.method::text and p_method <> 'cash' then null else verified_at end,
         paid_at = case when p_paid_on is not null and p_paid_on <> day0 then (p_paid_on + time '12:00') at time zone 'Asia/Karachi' else paid_at end,
         time_unknown = case when p_paid_on is not null and p_paid_on <> day0 then true else time_unknown end,
         note = concat_ws(' · ', nullif(note, ''), format('Edited %s: %s%s', to_char(now() at time zone 'Asia/Karachi', 'DD/MM/YYYY'), s,
                          coalesce(' (' || nullif(trim(p_reason), '') || ')', '')))
   where id = p.id returning * into n;
  perform fee_edit_log(p.gym_id, p.member_id, 'payment', p.id, p.subscription_id, p.receipt_no::text,
    jsonb_build_object('amount', p.amount, 'method', p.method, 'paid_at', p.paid_at, 'received_by', p.received_by, 'subscription_id', p.subscription_id),
    jsonb_build_object('amount', n.amount, 'method', n.method, 'paid_at', n.paid_at, 'received_by', n.received_by, 'subscription_id', n.subscription_id),
    s, p_reason);
  return to_jsonb(n) || jsonb_build_object('summary', s);
end $$;
grant execute on function public.edit_payment(uuid, numeric, text, date, uuid, uuid, text) to authenticated;

/* ---------- a membership's fee and dates ---------- */
create or replace function public.edit_fee(p_sub uuid, p_start date, p_end date, p_price numeric, p_adm numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o subscriptions; n subscriptions; parts text[] := '{}'; s text; pl text;
begin
  select * into o from subscriptions where id = p_sub and gym_id = my_gym_id();
  if not found then raise exception 'Membership not found'; end if;
  if not can_edit_fee(o.member_id) then raise exception 'You can''t edit this membership'; end if;
  if not is_owner() and coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason for the change'; end if;
  if p_start is null or p_end is null then raise exception 'Choose the dates'; end if;
  if p_end < p_start then raise exception 'The end date is before the start date'; end if;
  if coalesce(p_price, 0) < 0 or coalesce(p_adm, 0) < 0 then raise exception 'A fee can''t be below zero'; end if;
  select name into pl from plans where id = o.plan_id;

  if p_start <> o.start_date or p_end <> o.end_date then
    parts := parts || format('dates %s – %s → %s – %s', to_char(o.start_date, 'DD Mon'), to_char(o.end_date, 'DD Mon YYYY'),
                             to_char(p_start, 'DD Mon'), to_char(p_end, 'DD Mon YYYY')); end if;
  if coalesce(p_price, o.price) <> o.price then parts := parts || format('plan fee %s → %s', rs(o.price), rs(p_price)); end if;
  if coalesce(p_adm, o.admission_fee, 0) <> coalesce(o.admission_fee, 0) then parts := parts || format('admission %s → %s', rs(o.admission_fee), rs(p_adm)); end if;
  if array_length(parts, 1) is null then return to_jsonb(o); end if;
  s := coalesce(pl, 'Plan') || ': ' || array_to_string(parts, ', ');

  perform set_config('gg.fee_edit', '1', true);
  update subscriptions set start_date = p_start, end_date = p_end,
         price = coalesce(p_price, price), admission_fee = coalesce(p_adm, admission_fee)
   where id = o.id returning * into n;
  perform set_config('gg.fee_edit', '', true);
  perform fee_edit_log(o.gym_id, o.member_id, 'fee', null, o.id, null,
    jsonb_build_object('start_date', o.start_date, 'end_date', o.end_date, 'price', o.price, 'admission_fee', o.admission_fee),
    jsonb_build_object('start_date', n.start_date, 'end_date', n.end_date, 'price', n.price, 'admission_fee', n.admission_fee),
    s, p_reason);
  return to_jsonb(n) || jsonb_build_object('summary', s);
end $$;
grant execute on function public.edit_fee(uuid, date, date, numeric, numeric, text) to authenticated;

-- Done. You should see "Success. No rows returned".
