-- =====================================================================
-- 068: Member app launch
--   1. "Request my login" on the member login screen: the member types their mobile number and
--      the desk gets the request in Member requests (and a notification). The answer is always
--      the same, so nobody can use it to find out who is a member.
--   2. Notifications for members on their phones (needs 052 and the gym-push function, updated):
--        • plan ends in 3 days / plan ends today / plan has ended  (10 am – 8 pm only)
--        • payment received (with the receipt number), shop purchase
--        • new exercise video
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================

-- ---------- 1. login requests ----------
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.member_requests'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%renewal%' and pg_get_constraintdef(oid) like '%plus%';
  if c is not null and not exists (select 1 from pg_constraint where conname = c and pg_get_constraintdef(oid) like '%login%') then
    execute format('alter table public.member_requests drop constraint %I', c);
    alter table public.member_requests add constraint member_requests_kind_check check (kind in ('renewal', 'pt', 'consult', 'plus', 'login'));
  end if;
end $$;

-- same rule as the member app and gym-member-admin: 0300 1234567 -> 923001234567
create or replace function public.gg_phone_digits(p text) returns text
language sql immutable as $$
  select case
    when d like '0092%' then substr(d, 3)
    when d like '03%' and length(d) = 11 then '92' || substr(d, 2)
    when d like '3%' and length(d) = 10 then '92' || d
    else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create or replace function public.member_login_request(p_phone text) returns boolean
language plpgsql security definer set search_path = public as $$
declare d text := gg_phone_digits(p_phone); m members; v_id uuid;
begin
  if length(d) < 10 then raise exception 'Enter your mobile number, e.g. 0300 1234567'; end if;
  -- no flooding: at most 60 requests an hour across the gym
  if (select count(*) from member_requests where kind = 'login' and created_at > now() - interval '1 hour') >= 60 then return true; end if;
  select * into m from members
   where active and coalesce(registration_status::text, 'approved') <> 'rejected' and gg_phone_digits(phone) = d
   order by app_login desc, created_at desc limit 1;
  if not found then return true; end if;                           -- same answer either way
  if exists (select 1 from member_requests where member_id = m.id and kind = 'login' and (status = 'new' or created_at > now() - interval '6 hours')) then return true; end if;
  insert into member_requests (gym_id, member_id, section, kind, note)
  values (m.gym_id, m.id, m.section, 'login', case when m.app_login then 'Already has a login: forgot the PIN?' else 'Wants the member app' end)
  returning id into v_id;
  perform notify(m.gym_id, 'member_request', case when m.app_login then 'PIN reset request' else 'App login request' end,
    format('%s · %s', m.full_name, m.phone), 'requests', 'mreq:' || v_id, null, m.section::text);
  return true;
end $$;
revoke all on function public.member_login_request(text) from public;
grant execute on function public.member_login_request(text) to anon, authenticated;

-- the desk sees login requests for its section
create or replace function public.sees_member_request(r public.member_requests) returns boolean
language sql stable security definer set search_path = public as $$
  select r.gym_id = my_gym_id() and (
       is_boss()
    or (r.kind in ('renewal', 'plus', 'login') and has_role('{front_desk}') and (my_section() is null or r.section is null or r.section = my_section()))
    or (r.kind = 'pt' and has_role('{trainer}') and (my_section() is null or r.section is null or r.section = my_section())))
$$;

-- ---------- 2. notifications for members ----------
create table if not exists public.member_notifications (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  member_id  uuid not null references public.members(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text,
  link       text,                 -- member app tab: home, training, receipts, more
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  unique (member_id, dedupe_key)
);
create index if not exists member_notifications_user_idx on public.member_notifications (user_id, created_at desc);
alter table public.member_notifications enable row level security;
drop policy if exists mnote_own on public.member_notifications;
create policy mnote_own on public.member_notifications for select to authenticated using (user_id = auth.uid());
grant select on public.member_notifications to authenticated;

create or replace function public.member_notify(p_member uuid, p_kind text, p_title text, p_body text, p_link text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_member;
  if not found or not m.active or not coalesce(m.app_login, false) or m.user_id is null then return; end if;
  insert into member_notifications (gym_id, member_id, user_id, kind, title, body, link, dedupe_key)
  values (m.gym_id, m.id, m.user_id, p_kind, p_title, p_body, p_link, p_key)
  on conflict (member_id, dedupe_key) do nothing;
end $$;
revoke all on function public.member_notify(uuid, text, text, text, text, text) from public, anon, authenticated;

-- the member reads them
create or replace function public.member_notes_read() returns void
language sql security definer set search_path = public as $$
  update member_notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;
revoke all on function public.member_notes_read() from public, anon;
grant execute on function public.member_notes_read() to authenticated;

-- this phone wants the member's notifications
create or replace function public.member_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then raise exception 'Not a push address'; end if;
  insert into push_subscriptions (user_id, gym_id, endpoint, p256dh, auth, device)
  values (auth.uid(), m.gym_id, p_endpoint, p_p256dh, p_auth, left(p_device, 200))
  on conflict (endpoint) do update set user_id = excluded.user_id, gym_id = excluded.gym_id, p256dh = excluded.p256dh,
    auth = excluded.auth, device = excluded.device, fails = 0;
end $$;
revoke all on function public.member_push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.member_push_subscribe(text, text, text, text) to authenticated;

create or replace function public.member_push_test() returns integer
language plpgsql security definer set search_path = public as $$
declare m members; n integer;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Please sign in again'; end if;
  select count(*) into n from push_subscriptions where user_id = auth.uid();
  insert into member_notifications (gym_id, member_id, user_id, kind, title, body, link, dedupe_key)
  values (m.gym_id, m.id, auth.uid(), 'push_test', 'Notifications are on', 'We’ll tell you before your plan ends, when a payment is received and when new videos are added.', 'home',
          'pushtest:' || extract(epoch from clock_timestamp()));
  return n;
end $$;
revoke all on function public.member_push_test() from public, anon;
grant execute on function public.member_push_test() to authenticated;

-- every new member notification -> the gym-push function sends it to the member's phones
create or replace function public.member_push_on_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare c push_config;
begin
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then return new; end if;
  select * into c from push_config where id = 1;
  perform net.http_post(url := c.function_url, body := jsonb_build_object('id', new.id, 'member', true),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-gg-push', c.secret), timeout_milliseconds := 10000);
  return new;
exception when others then return new;
end $$;
drop trigger if exists member_notifications_push on public.member_notifications;
create trigger member_notifications_push after insert on public.member_notifications for each row execute function public.member_push_on_insert();

-- payment received
create or replace function public.member_note_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.member_id is not null then
    perform member_notify(new.member_id, 'payment', 'Payment received: thank you!',
      format('Rs %s received · receipt No. %s. See it in Receipts.', to_char(new.amount, 'FM999,999,990'), new.receipt_no), 'receipts', 'pay:' || new.id);
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists payments_member_note on public.payments;
create trigger payments_member_note after insert on public.payments for each row execute function public.member_note_payment();

-- shop purchase (or other income) linked to a member
create or replace function public.member_note_sale() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.member_id is not null then
    perform member_notify(new.member_id, 'sale', 'Thank you for your purchase',
      format('Rs %s · receipt S%s · %s', to_char(new.amount, 'FM999,999,990'), new.receipt_no, left(coalesce(new.description, ''), 80)), 'receipts', 'sale:' || new.id);
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists sales_member_note on public.sales;
create trigger sales_member_note after insert on public.sales for each row execute function public.member_note_sale();

-- new exercise video
create or replace function public.member_note_video() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status <> 'live' or (tg_op = 'UPDATE' and old.status = 'live') then return new; end if;
  for r in select id from members
            where gym_id = new.gym_id and active and app_login and user_id is not null
              and (new.section is null or section is null or section = new.section)
              and (new.audience = 'all' or pt_active) loop
    perform member_notify(r.id, 'video', 'New video: ' || new.title, 'Watch it in Training → Exercises.', 'training', 'video:' || new.id);
  end loop;
  return new;
exception when others then return new;
end $$;
drop trigger if exists member_videos_note on public.member_videos;
create trigger member_videos_note after insert or update of status on public.member_videos for each row execute function public.member_note_video();

-- plan ending: checked every hour, sent between 10 am and 8 pm gym time
create or replace function public.member_notify_due() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select s.member_id, s.subscription_id, s.end_date, s.days_left, s.plan_name
      from member_status s join members m on m.id = s.member_id join gyms g on g.id = m.gym_id
     where m.active and m.app_login and m.user_id is not null and s.subscription_id is not null
       and s.days_left in (3, 0, -1)
       and extract(hour from now() at time zone coalesce(g.timezone, 'Asia/Karachi')) between 10 and 19
  loop
    if r.days_left = 3 then
      perform member_notify(r.member_id, 'plan_end', 'Your plan ends in 3 days',
        format('%s ends on %s. Renew in the app or at reception so there’s no break.', coalesce(r.plan_name, 'Your plan'), to_char(r.end_date, 'DD Mon')), 'home', 'end3:' || r.subscription_id);
    elsif r.days_left = 0 then
      perform member_notify(r.member_id, 'plan_end', 'Your plan ends today',
        'Renew today to keep training without a break.', 'home', 'end0:' || r.subscription_id);
    else
      perform member_notify(r.member_id, 'plan_end', 'Your plan has ended',
        'Renew in the app or at reception. We’d love to see you back!', 'home', 'exp:' || r.subscription_id);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.member_notify_due() from public, anon, authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-member-due';
  perform cron.schedule('gg-member-due', '7 * * * *', 'select public.member_notify_due()');
exception when others then
  raise notice 'Plan reminders could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';
