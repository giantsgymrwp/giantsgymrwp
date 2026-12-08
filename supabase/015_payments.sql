-- =====================================================================
-- Giants Gym: Payments section
--   • Online payments (JazzCash, Easypaisa, bank, card): transaction ID,
--     screenshot, and a "verified" tick by the administrator / manager.
--   • Cancelling a wrong receipt: staff ask with a reason, the administrator
--     (or the manager, for someone else's request) approves. The receipt is
--     kept in a cancelled list, never just lost.
--   • Other income: personal training, supplements, day passes, lockers …
--   • Expenses: rent, bills, repairs …, paid from the desk cash or by the owner.
--   • Closing the day: each receptionist counts the cash drawer; the app
--     works out what should be there and records any shortage or extra.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 001-014 first. Safe to run again.)
-- =====================================================================

/* ---------- online payment details on receipts ---------- */
alter table public.payments add column if not exists txn_ref     text;
alter table public.payments add column if not exists proof_path  text;          -- screenshot in the private 'paper-forms' bucket
alter table public.payments add column if not exists verified_at timestamptz;
alter table public.payments add column if not exists verified_by uuid references public.staff(id) on delete set null;

-- Staff add the transaction ID / screenshot to a receipt they took (within 3 days); bosses any time
create or replace function public.set_payment_proof(p_payment uuid, p_ref text, p_proof text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  select * into p from payments where id = p_payment and gym_id = my_gym_id();
  if not found then raise exception 'Receipt not found'; end if;
  if not (is_boss() or (p.received_by = auth.uid() and p.paid_at > now() - interval '3 days')) then
    raise exception 'Only the person who took this payment (within 3 days) or the administrator can change it';
  end if;
  update payments set txn_ref = coalesce(nullif(trim(p_ref), ''), txn_ref), proof_path = coalesce(p_proof, proof_path) where id = p.id;
end $$;

/* ---------- other income ---------- */
create table if not exists public.sales (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  receipt_no  bigint generated always as identity,
  kind        text not null default 'other' check (kind in ('personal_training', 'supplement', 'day_pass', 'locker', 'merchandise', 'other')),
  description text,
  amount      numeric(10,2) not null check (amount > 0),
  method      public.payment_method not null default 'cash',
  member_id   uuid references public.members(id) on delete set null,
  section     public.gym_section,
  txn_ref     text,
  proof_path  text,
  verified_at timestamptz,
  verified_by uuid references public.staff(id) on delete set null,
  received_by uuid default auth.uid() references public.staff(id) on delete set null,
  sold_at     timestamptz not null default now()
);
create index if not exists sales_gym_idx on public.sales (gym_id, sold_at desc);

/* ---------- expenses ---------- */
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  spent_on    date not null default public.gym_today(),
  category    text not null check (category in ('rent', 'electricity', 'gas', 'water', 'internet', 'equipment', 'repairs', 'cleaning', 'supplies', 'stock', 'marketing', 'staff_food', 'other')),
  amount      numeric(10,2) not null check (amount > 0),
  method      public.payment_method not null default 'cash',
  from_drawer boolean not null default true,       -- paid out of the desk cash (counts in closing the day)
  note        text,
  bill_path   text,                                -- photo of the bill
  section     public.gym_section,
  created_by  uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists expenses_gym_idx on public.expenses (gym_id, spent_on desc);

/* ---------- cancelled receipts ---------- */
create table if not exists public.payment_cancels (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  payment_id   uuid,                               -- the receipt (gone once the cancel is approved)
  receipt_no   bigint,
  member_id    uuid references public.members(id) on delete set null,
  member_name  text,
  section      public.gym_section,
  amount       numeric(10,2) not null,
  method       public.payment_method,
  paid_at      timestamptz,
  received_by  uuid references public.staff(id) on delete set null,
  reason       text not null,
  snapshot     jsonb,                              -- the whole receipt as it was
  status       text not null default 'requested' check (status in ('requested', 'approved', 'declined')),
  requested_by uuid default auth.uid() references public.staff(id) on delete set null,
  requested_at timestamptz not null default now(),
  decided_by   uuid references public.staff(id) on delete set null,
  decided_at   timestamptz,
  decision_note text
);
create index if not exists payment_cancels_gym_idx on public.payment_cancels (gym_id, requested_at desc);
create unique index if not exists payment_cancels_open_idx on public.payment_cancels (payment_id) where status = 'requested';

create or replace function public.request_cancel(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p payments; m members; c payment_cancels;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write why this receipt is wrong'; end if;
  select * into p from payments where id = p_payment and gym_id = my_gym_id();
  if not found then raise exception 'Receipt not found'; end if;
  select * into m from members where id = p.member_id;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'You can''t cancel this receipt'; end if;
  if exists (select 1 from payment_cancels where payment_id = p.id and status = 'requested') then raise exception 'A cancel request for this receipt is already waiting'; end if;
  insert into payment_cancels (gym_id, payment_id, receipt_no, member_id, member_name, section, amount, method, paid_at, received_by, reason, snapshot)
  values (p.gym_id, p.id, p.receipt_no, p.member_id, m.full_name, m.section, p.amount, p.method, p.paid_at, p.received_by, trim(p_reason), to_jsonb(p))
  returning * into c;
  if is_owner() then perform decide_cancel(c.id, true, null); select * into c from payment_cancels where id = c.id; end if;
  return to_jsonb(c);
end $$;

create or replace function public.decide_cancel(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c payment_cancels;
begin
  select * into c from payment_cancels where id = p_id and gym_id = my_gym_id() and status = 'requested';
  if not found then raise exception 'This request was already decided'; end if;
  if not (is_owner() or (is_manager() and c.requested_by is distinct from auth.uid())) then
    raise exception 'Only the administrator (or the manager, for someone else''s request) can decide this';
  end if;
  update payment_cancels set status = case when p_approve then 'approved' else 'declined' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = c.id;
  if p_approve then delete from payments where id = c.payment_id; end if;
end $$;

/* ---------- closing the day ---------- */
create table if not exists public.shift_closings (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  staff_id      uuid not null default auth.uid() references public.staff(id) on delete cascade,
  section       public.gym_section,
  period_from   timestamptz not null,
  closed_at     timestamptz not null default now(),
  opening_cash  numeric(10,2) not null default 0,
  cash_in       numeric(10,2) not null default 0,   -- cash fees + cash other income
  cash_out      numeric(10,2) not null default 0,   -- expenses paid from the drawer
  online_in     numeric(10,2) not null default 0,   -- JazzCash / Easypaisa / bank / card (not in the drawer)
  receipts      int not null default 0,
  cash_expected numeric(10,2) not null,
  cash_counted  numeric(10,2) not null,
  difference    numeric(10,2) generated always as (cash_counted - cash_expected) stored,
  handed_over   numeric(10,2),                       -- cash given to the administrator / bank
  note          text,
  checked_by    uuid references public.staff(id) on delete set null,
  checked_at    timestamptz
);
create index if not exists shift_closings_gym_idx on public.shift_closings (gym_id, closed_at desc);

-- What I've taken since my last closing (or since the start of today)
create or replace function public.shift_summary(p_staff uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := coalesce(p_staff, auth.uid()); g uuid := my_gym_id(); tz text; since timestamptz; last shift_closings; r jsonb;
begin
  if p_staff is not null and p_staff <> auth.uid() and not is_boss() then raise exception 'Not allowed'; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  select * into last from shift_closings where staff_id = me and gym_id = g order by closed_at desc limit 1;
  since := greatest(coalesce(last.closed_at, '-infinity'), (gym_today() :: timestamp) at time zone tz);
  select jsonb_build_object(
    'since', since,
    'last_closed', last.closed_at,
    'last_handover', case when last.closed_at is not null then coalesce(last.cash_counted, 0) - coalesce(last.handed_over, 0) end,
    'cash_fees',    coalesce((select sum(amount) from payments where gym_id = g and received_by = me and paid_at >= since and method = 'cash'), 0),
    'cash_sales',   coalesce((select sum(amount) from sales where gym_id = g and received_by = me and sold_at >= since and method = 'cash'), 0),
    'online_in',    coalesce((select sum(amount) from payments where gym_id = g and received_by = me and paid_at >= since and method <> 'cash'), 0)
                  + coalesce((select sum(amount) from sales where gym_id = g and received_by = me and sold_at >= since and method <> 'cash'), 0),
    'cash_out',     coalesce((select sum(amount) from expenses where gym_id = g and created_by = me and created_at >= since and from_drawer and method = 'cash'), 0),
    'receipts',     (select count(*) from payments where gym_id = g and received_by = me and paid_at >= since)
                  + (select count(*) from sales where gym_id = g and received_by = me and sold_at >= since)
  ) into r;
  return r;
end $$;

create or replace function public.close_shift(p_counted numeric, p_opening numeric default 0, p_handed numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s jsonb := shift_summary(null); c shift_closings; cin numeric; cout numeric;
begin
  if not is_staff() then raise exception 'Not allowed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the cash you counted'; end if;
  cin := (s->>'cash_fees')::numeric + (s->>'cash_sales')::numeric;
  cout := (s->>'cash_out')::numeric;
  insert into shift_closings (gym_id, staff_id, section, period_from, opening_cash, cash_in, cash_out, online_in, receipts, cash_expected, cash_counted, handed_over, note)
  values (my_gym_id(), auth.uid(), my_section(), (s->>'since')::timestamptz, coalesce(p_opening, 0), cin, cout, (s->>'online_in')::numeric,
          (s->>'receipts')::int, coalesce(p_opening, 0) + cin - cout, p_counted, p_handed, nullif(trim(p_note), ''))
  returning * into c;
  return to_jsonb(c);
end $$;

/* ---------- access rules ---------- */
alter table public.sales           enable row level security;
alter table public.expenses        enable row level security;
alter table public.payment_cancels enable row level security;
alter table public.shift_closings  enable row level security;

drop policy if exists sales_read on public.sales;    drop policy if exists sales_insert on public.sales;
drop policy if exists sales_update on public.sales;  drop policy if exists sales_delete on public.sales;
create policy sales_read on public.sales for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or received_by = auth.uid() or (section is not null and desk_ok(section))));
create policy sales_insert on public.sales for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and received_by = auth.uid());
create policy sales_update on public.sales for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or (received_by = auth.uid() and sold_at > now() - interval '3 days'))) with check (gym_id = my_gym_id());
create policy sales_delete on public.sales for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or (received_by = auth.uid() and sold_at > now() - interval '12 hours')));

drop policy if exists exp_read on public.expenses;   drop policy if exists exp_insert on public.expenses;
drop policy if exists exp_update on public.expenses; drop policy if exists exp_delete on public.expenses;
create policy exp_read on public.expenses for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or created_by = auth.uid()));
create policy exp_insert on public.expenses for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and created_by = auth.uid());
create policy exp_update on public.expenses for update to authenticated
  using (gym_id = my_gym_id() and (is_boss() or (created_by = auth.uid() and created_at > now() - interval '12 hours'))) with check (gym_id = my_gym_id());
create policy exp_delete on public.expenses for delete to authenticated
  using (gym_id = my_gym_id() and (is_owner() or (created_by = auth.uid() and created_at > now() - interval '12 hours')));

drop policy if exists pc_read on public.payment_cancels;
create policy pc_read on public.payment_cancels for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or requested_by = auth.uid() or (section is not null and desk_ok(section))));

drop policy if exists sc_read on public.shift_closings; drop policy if exists sc_check on public.shift_closings;
create policy sc_read on public.shift_closings for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or staff_id = auth.uid()));
create policy sc_check on public.shift_closings for update to authenticated
  using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id());

-- a boss ticking a closing as checked can't change its numbers
create or replace function public.guard_closing() returns trigger language plpgsql as $$
begin
  new.staff_id := old.staff_id; new.period_from := old.period_from; new.closed_at := old.closed_at; new.opening_cash := old.opening_cash;
  new.cash_in := old.cash_in; new.cash_out := old.cash_out; new.online_in := old.online_in; new.receipts := old.receipts;
  new.cash_expected := old.cash_expected; new.cash_counted := old.cash_counted; new.gym_id := old.gym_id;
  return new;
end $$;
drop trigger if exists shift_closings_guard on public.shift_closings;
create trigger shift_closings_guard before update on public.shift_closings for each row execute function public.guard_closing();

grant select, insert, update, delete on public.sales, public.expenses to authenticated;
grant select on public.payment_cancels to authenticated;
grant select, update on public.shift_closings to authenticated;
grant all on public.sales, public.expenses, public.payment_cancels, public.shift_closings to service_role;
revoke all on function public.set_payment_proof(uuid, text, text), public.request_cancel(uuid, text), public.decide_cancel(uuid, boolean, text),
  public.shift_summary(uuid), public.close_shift(numeric, numeric, numeric, text) from public, anon;
grant execute on function public.set_payment_proof(uuid, text, text), public.request_cancel(uuid, text), public.decide_cancel(uuid, boolean, text),
  public.shift_summary(uuid), public.close_shift(numeric, numeric, numeric, text) to authenticated;

/* ---------- notifications (if 012 was run) ---------- */
do $do$ begin
  if to_regclass('public.notification_kinds') is null then return; end if;
  insert into public.notification_kinds (kind, default_roles, personal) values
    ('cancel_request', '{owner}', false), ('cancel_decided', '{}', true), ('shift_closed', '{owner}', false), ('expense_added', '{}', false)
  on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

  create or replace function public.notify_cancel() returns trigger
  language plpgsql security definer set search_path = public as $f$
  begin
    if tg_op = 'INSERT' and new.status = 'requested' then
      perform notify(new.gym_id, 'cancel_request', 'Receipt cancel request',
        format('Receipt %s · Rs %s · %s · "%s" · asked by %s', new.receipt_no, to_char(new.amount, 'FM999,999,990'), new.member_name, new.reason,
               coalesce((select full_name from staff where id = new.requested_by), 'staff')), 'payments:cancels', 'cancel:' || new.id, null, new.section::text);
    elsif tg_op = 'UPDATE' and new.status <> old.status and new.requested_by is not null then
      perform notify(new.gym_id, 'cancel_decided', 'Receipt cancel ' || new.status,
        format('Receipt %s · Rs %s · %s', new.receipt_no, to_char(new.amount, 'FM999,999,990'), new.member_name), 'payments:cancels', 'canceldone:' || new.id, new.requested_by);
    end if;
    return new;
  end $f$;
  drop trigger if exists payment_cancels_notify on public.payment_cancels;
  create trigger payment_cancels_notify after insert or update of status on public.payment_cancels for each row execute function public.notify_cancel();

  create or replace function public.notify_closing() returns trigger
  language plpgsql security definer set search_path = public as $f$
  begin
    perform notify(new.gym_id, 'shift_closed',
      case when new.difference < 0 then 'Day closed: cash SHORT' when new.difference > 0 then 'Day closed: extra cash' else 'Day closed' end,
      format('%s · cash Rs %s counted (Rs %s expected)%s · online Rs %s',
             coalesce((select full_name from staff where id = new.staff_id), 'staff'), to_char(new.cash_counted, 'FM999,999,990'), to_char(new.cash_expected, 'FM999,999,990'),
             case when new.difference <> 0 then format(' · %s Rs %s', case when new.difference < 0 then 'short' else 'extra' end, to_char(abs(new.difference), 'FM999,999,990')) else '' end,
             to_char(new.online_in, 'FM999,999,990')),
      'payments:closings', 'close:' || new.id, null, new.section::text);
    return new;
  end $f$;
  drop trigger if exists shift_closings_notify on public.shift_closings;
  create trigger shift_closings_notify after insert on public.shift_closings for each row execute function public.notify_closing();

  create or replace function public.notify_expense() returns trigger
  language plpgsql security definer set search_path = public as $f$
  begin
    perform notify(new.gym_id, 'expense_added', 'Expense added',
      format('Rs %s · %s%s · by %s', to_char(new.amount, 'FM999,999,990'), initcap(replace(new.category, '_', ' ')), coalesce(' · ' || nullif(new.note, ''), ''),
             coalesce((select full_name from staff where id = new.created_by), 'staff')), 'payments:expenses', 'exp:' || new.id);
    return new;
  end $f$;
  drop trigger if exists expenses_notify on public.expenses;
  create trigger expenses_notify after insert on public.expenses for each row execute function public.notify_expense();
end $do$;

-- Done. You should see "Success. No rows returned".
