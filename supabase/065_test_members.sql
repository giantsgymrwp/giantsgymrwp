-- =====================================================================
-- 065: Test members (e.g. Dummy1, Dummy2).
--   A member marked "test" still works everywhere (renew, receipts, check-in, member app),
--   but their payments, shop sales and check-ins are left out of the totals: today's cash,
--   Close my day, statements, Analysis, dashboard and member counts. Switch it off and
--   everything counts again (nothing is deleted).
--   Only the administrator or manager can switch it.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

alter table public.members add column if not exists is_test boolean not null default false;
create index if not exists members_test_idx on public.members (gym_id) where is_test;

create or replace function public.guard_member_test() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_test is distinct from old.is_test and auth.uid() is not null and not is_boss() then
    raise exception 'Only the administrator or manager can mark a test member';
  end if;
  return new;
end $$;
drop trigger if exists members_guard_test on public.members;
create trigger members_guard_test before update of is_test on public.members for each row execute function public.guard_member_test();

create or replace function public.set_member_test(p_member uuid, p_test boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_boss() then raise exception 'Only the administrator or manager can mark a test member'; end if;
  update members set is_test = coalesce(p_test, false) where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
end $$;
revoke all on function public.set_member_test(uuid, boolean) from public, anon;
grant execute on function public.set_member_test(uuid, boolean) to authenticated;

-- Close my day: test members' payments and sales don't count in the drawer
create or replace function public.shift_summary(p_staff uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := coalesce(p_staff, auth.uid()); g uuid := my_gym_id(); tz text; since timestamptz; last shift_closings; r jsonb;
begin
  if p_staff is not null and p_staff <> auth.uid() and not is_boss() then raise exception 'Not allowed'; end if;
  tz := coalesce((select timezone from gyms where id = g), 'Asia/Karachi');
  select * into last from shift_closings where staff_id = me and gym_id = g order by closed_at desc limit 1;
  since := greatest(coalesce(last.closed_at, '-infinity'), (gym_today() :: timestamp) at time zone tz);
  with p as (select p.* from payments p left join members m on m.id = p.member_id
              where p.gym_id = g and p.received_by = me and p.paid_at >= since and not coalesce(m.is_test, false)),
       s as (select s.* from sales s left join members m on m.id = s.member_id
              where s.gym_id = g and s.received_by = me and s.sold_at >= since and not coalesce(m.is_test, false))
  select jsonb_build_object(
    'since', since,
    'last_closed', last.closed_at,
    'last_handover', case when last.closed_at is not null then coalesce(last.cash_counted, 0) - coalesce(last.handed_over, 0) end,
    'cash_fees',    coalesce((select sum(amount) from p where method = 'cash'), 0),
    'cash_sales',   coalesce((select sum(amount) from s where method = 'cash'), 0),
    'online_in',    coalesce((select sum(amount) from p where method <> 'cash'), 0) + coalesce((select sum(amount) from s where method <> 'cash'), 0),
    'cash_out',     coalesce((select sum(amount) from expenses where gym_id = g and created_by = me and created_at >= since and from_drawer and method = 'cash'), 0),
    'receipts',     (select count(*) from p) + (select count(*) from s)
  ) into r;
  return r;
end $$;

notify pgrst, 'reload schema';
