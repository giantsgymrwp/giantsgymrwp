-- 040: Send the receipt on WhatsApp
-- Every payment gets a private, unguessable link (receipt.html?r=…). Reception sends it to the member's
-- WhatsApp straight after registering or renewing; the member opens it to see, save or print the receipt.
-- The link shows only that one receipt. Safe to run more than once.

alter table public.payments add column if not exists share_token uuid not null default gen_random_uuid();
create unique index if not exists payments_share_token on public.payments (share_token);

-- Staff: the link token for a receipt they can see (by receipt number)
create or replace function public.receipt_token(p_receipt bigint) returns uuid
language sql stable security definer set search_path = public as $$
  select p.share_token from payments p
   where p.receipt_no = p_receipt and p.gym_id = my_gym_id() and is_staff() and my_staff_role()::text <> 'trainer'
$$;
revoke all on function public.receipt_token(bigint) from public, anon;
grant execute on function public.receipt_token(bigint) to authenticated;

-- Anyone with the link: just that receipt (no phone number, no other member data)
create or replace function public.public_receipt(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'gym', jsonb_build_object('name', g.name, 'phone', g.phone, 'address', g.address),
    'receipt_no', p.receipt_no, 'paid_at', p.paid_at, 'time_unknown', p.time_unknown,
    'amount', p.amount, 'method', p.method, 'txn_ref', p.txn_ref, 'verified', p.verified_at is not null, 'note', p.note,
    'member', jsonb_build_object('name', m.full_name, 'code', m.member_code, 'section', m.section),
    'plan', pl.name, 'start', s.start_date, 'end', s.end_date,
    'fee', case when s.id is not null then s.price + coalesce(s.discount, 0) end, 'discount', s.discount, 'admission', s.admission_fee,
    'total', case when s.id is not null then s.price + coalesce(s.admission_fee, 0) end,
    'paid_total', case when s.id is not null then (select sum(x.amount) from payments x where x.subscription_id = s.id and x.paid_at <= p.paid_at) end,
    'balance', case when s.id is not null then greatest(0, s.price + coalesce(s.admission_fee, 0) - (select coalesce(sum(x.amount), 0) from payments x where x.subscription_id = s.id and x.paid_at <= p.paid_at)) end,
    'due_by', s.balance_due_date,
    'received_by', (select full_name from staff where id = p.received_by))
  from payments p
  join gyms g on g.id = p.gym_id
  join members m on m.id = p.member_id
  left join subscriptions s on s.id = p.subscription_id
  left join plans pl on pl.id = s.plan_id
  where p.share_token = p_token
$$;
revoke all on function public.public_receipt(uuid) from public;
grant execute on function public.public_receipt(uuid) to anon, authenticated;

-- Done. You should see "Success. No rows returned".
