-- =====================================================================
-- Giants Gym: bell notification for online payments to verify
--   When a fee, day pass or other income is paid by JazzCash, Easypaisa,
--   bank transfer or card, the administrator and manager get a notification
--   to check the money arrived (Payments → Online check).
--   Who gets it can be changed in Settings → Notifications.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 012 and 015 first. Safe to run again.)
-- =====================================================================

insert into public.notification_kinds (kind, default_roles, personal) values ('payment_to_verify', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.notify_to_verify() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; what text; sec text; m record;
begin
  if new.method = 'cash' then return new; end if;
  if tg_table_name = 'payments' then
    select full_name, section::text as section into m from members where id = new.member_id;
    who := coalesce(m.full_name, 'Member'); sec := m.section; what := 'receipt ' || new.receipt_no;
  else
    who := coalesce(nullif(new.description, ''), 'Other income'); sec := new.section::text; what := 'receipt S' || new.receipt_no;
  end if;
  perform notify(new.gym_id, 'payment_to_verify', 'Online payment to verify',
    format('Rs %s · %s · %s · %s%s · taken by %s',
      to_char(new.amount, 'FM999,999,990'), case new.method::text when 'jazzcash' then 'JazzCash' when 'easypaisa' then 'Easypaisa' when 'bank_transfer' then 'Bank transfer' when 'card' then 'Card' else initcap(new.method::text) end, who, what,
      coalesce(' · ID ' || nullif(new.txn_ref, ''), ' · no transaction ID yet'),
      coalesce((select full_name from staff where id = new.received_by), 'staff')),
    'payments:online', 'verify:' || tg_table_name || ':' || new.id, null, sec);
  return new;
end $$;

drop trigger if exists payments_verify_notify on public.payments;
create trigger payments_verify_notify after insert on public.payments for each row execute function public.notify_to_verify();
drop trigger if exists sales_verify_notify on public.sales;
create trigger sales_verify_notify after insert on public.sales for each row execute function public.notify_to_verify();

-- Done. You should see "Success. No rows returned".
