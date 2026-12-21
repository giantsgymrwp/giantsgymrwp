-- 058: Receptionists can give any discount ("Other"), and you hear about it
--   • Before: receptionists could only give Rs 100, 200 or 300 off.
--   • Now they can also choose Other and type an amount (up to the fee).
--   • Any discount other than Rs 100, 200 or 300 given by a receptionist (or a trainer)
--     sends a notification to the administrator and the manager:
--     "Rs 700 discount · Ali Raza · Monthly (Rs 3,000) · given by Ahmed".
--     Switch it on or off, or choose who gets it, in Settings → Notifications ("Other discount given").
-- Run after 014 and 012. Safe to run more than once.

create or replace function public.check_discount(p_discount numeric, p_price numeric) returns numeric
language plpgsql stable set search_path = public as $$
declare d numeric := coalesce(p_discount, 0);
begin
  if d < 0 then raise exception 'The discount can''t be negative'; end if;
  if d > p_price then raise exception 'The discount is more than the fee'; end if;
  return d;
end $$;

insert into public.notification_kinds (kind, default_roles, personal)
values ('discount_other', '{owner,manager}', false)
on conflict (kind) do nothing;

create or replace function public.notify_discount() returns trigger
language plpgsql security definer set search_path = public as $$
declare who staff; m members; pl plans;
begin
  if coalesce(new.discount, 0) <= 0 or new.discount in (100, 200, 300) then return new; end if;
  select * into who from staff where id = new.created_by;
  if not found or who.role in ('owner', 'manager') then return new; end if;
  select * into m from members where id = new.member_id;
  select * into pl from plans where id = new.plan_id;
  perform notify(new.gym_id, 'discount_other',
    format('Rs %s discount given', to_char(new.discount, 'FM999,999,990')),
    format('%s · %s (Rs %s) · given by %s', coalesce(m.full_name, 'Member'), coalesce(pl.name, 'plan'),
           to_char(new.price + new.discount, 'FM999,999,990'), coalesce(who.full_name, 'staff')),
    'member:' || new.member_id, 'disc:' || new.id, null, m.section::text);
  return new;
end $$;
drop trigger if exists subscriptions_notify_discount on public.subscriptions;
create trigger subscriptions_notify_discount after insert on public.subscriptions
  for each row execute function public.notify_discount();
