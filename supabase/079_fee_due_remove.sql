-- =====================================================================
-- Giants Gym: take a member off Fees Due when they're there by mistake
--   From a Fees Due card, "Remove…" lets the administrator, a manager or
--   the receptionist of that section say why:
--     • Already paid: enter the payment on the date it was paid (today or earlier)
--     • It's a payment already entered: count that payment towards the plan
--     • Nothing is owed: the fee was entered wrong, so lower it to what was paid
--     • Not renewing / added by mistake: hide them from Fees Due until they renew
--   Anyone but the administrator gives a reason. Each one is kept in
--   fee_edits and the administrator and managers are notified (077).
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 078 first. Safe to run again.)
-- =====================================================================

create table if not exists public.fee_due_hidden (
  gym_id uuid not null references public.gyms(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  end_date date not null,                 -- hidden for this membership end; a renewal brings them back later
  reason text,
  hidden_by uuid references public.staff(id) on delete set null,
  hidden_at timestamptz not null default now(),
  primary key (member_id, end_date)
);
alter table public.fee_due_hidden enable row level security;
drop policy if exists fee_due_hidden_read on public.fee_due_hidden;
create policy fee_due_hidden_read on public.fee_due_hidden for select to authenticated
  using (gym_id = my_gym_id() and is_staff());
revoke insert, update, delete on public.fee_due_hidden from anon, authenticated;
grant select on public.fee_due_hidden to authenticated;

-- notification titles that say what happened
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
    format('%s %s', coalesce(who.full_name, 'Staff'),
           case when p_after ? 'hidden_until_end' then 'took a member off Fees Due'
                when p_kind = 'payment' and p_before = '{}'::jsonb then 'entered an earlier payment, receipt ' || coalesce(p_no, '')
                when p_kind = 'payment' then 'edited receipt ' || coalesce(p_no, '')
                else 'edited a fee' end),
    format('%s%s · %s%s', coalesce(m.full_name, 'Member'), coalesce(' (' || m.member_code || ')', ''), p_summary,
           coalesce(' · Reason: ' || nullif(trim(p_reason), ''), '')),
    'member:' || p_member, 'fee_edit:' || gen_random_uuid());
end $$;

-- what is still owed on one membership
create or replace function public.sub_owed(p_sub uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select greatest(0, s.price + coalesce(s.admission_fee, 0) - coalesce((select sum(amount) from payments x where x.subscription_id = s.id), 0))
    from subscriptions s where s.id = p_sub
$$;

create or replace function public.fee_due_remove(p_member uuid, p_mode text, p_reason text default null,
    p_amount numeric default null, p_method text default 'cash', p_date date default null,
    p_payment uuid default null, p_paper text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m members; sub subscriptions; pay payments; owed numeric; cut numeric; left_ numeric; s text; parts text[] := '{}';
        today date := (now() at time zone 'Asia/Karachi')::date; last_end date;
        lbl jsonb := '{"cash":"Cash","jazzcash":"JazzCash","easypaisa":"Easypaisa","bank_transfer":"Bank transfer","card":"Card"}';
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not can_edit_fee(p_member) then raise exception 'You can''t change this member''s fees'; end if;
  if p_mode <> 'unhide' and not is_owner() and coalesce(trim(p_reason), '') = '' then raise exception 'Write the reason'; end if;

  -- the oldest membership that still has something owed
  select * into sub from subscriptions su where su.member_id = p_member and not su.cancelled and sub_owed(su.id) > 0
   order by su.start_date limit 1;

  if p_mode = 'paid' then
    if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount'; end if;
    if not (lbl ? coalesce(p_method, '')) then raise exception 'Choose the mode of payment'; end if;
    if p_date is null or p_date > today then raise exception 'Choose the date it was paid (today or earlier)'; end if;
    if sub.id is null then select * into sub from subscriptions su where su.member_id = p_member and not su.cancelled order by su.end_date desc limit 1; end if;
    insert into payments (gym_id, member_id, subscription_id, amount, method, received_by, paid_at, time_unknown, paper_receipt_no, note)
    values (m.gym_id, m.id, sub.id, p_amount, p_method::payment_method, auth.uid(),
            case when p_date = today then now() else (p_date + time '12:00') at time zone 'Asia/Karachi' end, p_date <> today,
            nullif(trim(p_paper), ''),
            concat_ws(' · ', 'Paid ' || case when p_date = today then 'today' else 'on ' || to_char(p_date, 'DD Mon YYYY') end || ', entered from Fees Due',
                      nullif(trim(p_reason), '')))
    returning * into pay;
    s := format('Already paid: %s by %s on %s (receipt %s)', rs(p_amount), lbl->>p_method, to_char(p_date, 'DD Mon YYYY'), pay.receipt_no);
    perform fee_edit_log(m.gym_id, m.id, 'payment', pay.id, sub.id, pay.receipt_no::text, '{}'::jsonb,
      jsonb_build_object('amount', pay.amount, 'method', pay.method, 'paid_at', pay.paid_at), s, p_reason);
    return jsonb_build_object('summary', s, 'receipt_no', pay.receipt_no, 'payment_id', pay.id);

  elsif p_mode = 'link' then
    select * into pay from payments where id = p_payment and member_id = p_member;
    if not found then raise exception 'Payment not found'; end if;
    if sub.id is null then raise exception 'Nothing is owed on any plan'; end if;
    update payments set subscription_id = sub.id,
           note = concat_ws(' · ', nullif(note, ''), 'Counted towards the plan from Fees Due' || coalesce(' (' || nullif(trim(p_reason), '') || ')', ''))
     where id = pay.id;
    s := format('Receipt %s (%s, %s) now counts towards %s', pay.receipt_no, rs(pay.amount), to_char(pay.paid_at at time zone 'Asia/Karachi', 'DD Mon YYYY'),
                coalesce((select name from plans where id = sub.plan_id), 'the plan'));
    perform fee_edit_log(m.gym_id, m.id, 'payment', pay.id, sub.id, pay.receipt_no::text,
      jsonb_build_object('subscription_id', pay.subscription_id), jsonb_build_object('subscription_id', sub.id), s, p_reason);
    return jsonb_build_object('summary', s);

  elsif p_mode = 'nothing_owed' then
    if sub.id is null then raise exception 'Nothing is owed'; end if;
    perform set_config('gg.fee_edit', '1', true);
    for sub in select * from subscriptions su where su.member_id = p_member and not su.cancelled and sub_owed(su.id) > 0 order by su.start_date loop
      owed := sub_owed(sub.id);
      cut := least(owed, sub.price); left_ := owed - cut;
      update subscriptions set price = price - cut, admission_fee = greatest(0, coalesce(admission_fee, 0) - left_) where id = sub.id;
      parts := parts || format('%s: %s → %s', coalesce((select name from plans where id = sub.plan_id), 'Plan'),
                               rs(sub.price + coalesce(sub.admission_fee, 0)), rs(sub.price + coalesce(sub.admission_fee, 0) - owed));
      perform fee_edit_log(m.gym_id, m.id, 'fee', null, sub.id, null,
        jsonb_build_object('price', sub.price, 'admission_fee', sub.admission_fee),
        jsonb_build_object('price', sub.price - cut, 'admission_fee', greatest(0, coalesce(sub.admission_fee, 0) - left_)),
        'Nothing owed (fee was entered wrong). ' || parts[array_length(parts, 1)], p_reason);
    end loop;
    perform set_config('gg.fee_edit', '', true);
    return jsonb_build_object('summary', 'Nothing owed: ' || array_to_string(parts, ', '));

  elsif p_mode = 'hide' then
    select max(end_date) into last_end from subscriptions where member_id = p_member and not cancelled;
    if last_end is null then raise exception 'This member has no membership'; end if;
    insert into fee_due_hidden (gym_id, member_id, end_date, reason, hidden_by)
    values (m.gym_id, m.id, last_end, nullif(trim(p_reason), ''), auth.uid())
    on conflict (member_id, end_date) do update set reason = excluded.reason, hidden_by = excluded.hidden_by, hidden_at = now();
    s := format('Removed from Fees Due (membership ends %s)', to_char(last_end, 'DD Mon YYYY'));
    perform fee_edit_log(m.gym_id, m.id, 'fee', null, null, null, '{}'::jsonb, jsonb_build_object('hidden_until_end', last_end), s, p_reason);
    return jsonb_build_object('summary', s);

  elsif p_mode = 'unhide' then
    delete from fee_due_hidden where member_id = p_member;
    return jsonb_build_object('summary', 'Back on Fees Due');
  end if;
  raise exception 'Unknown choice';
end $$;
grant execute on function public.fee_due_remove(uuid, text, text, numeric, text, date, uuid, text) to authenticated;

-- Done. You should see "Success. No rows returned".
