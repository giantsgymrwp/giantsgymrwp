-- =====================================================================
-- Giants Gym: notifications on phones and computers even when the app is CLOSED (web push)
--   • Each phone / computer where notifications are allowed registers itself here.
--   • Every new notification is sent at once to that person's devices by the
--     Edge Function  gym-push  (deploy it: see the steps in supabase/functions/gym-push/index.ts).
--   • "Not checked in", "memberships ending" and the other timed alerts are now made by the
--     server every 5 minutes, so they arrive even when nobody has the app open.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 012 and 046 first. Safe to run again.)
-- =====================================================================

create extension if not exists pg_net with schema extensions;

-- ---------- devices that receive notifications ----------
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  gym_id     uuid references public.gyms(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  device     text,
  created_at timestamptz not null default now(),
  last_ok    timestamptz,
  fails      integer not null default 0
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for select to authenticated using (user_id = auth.uid());

-- ---------- private settings (only the server can read them) ----------
create table if not exists public.push_config (
  id           integer primary key default 1 check (id = 1),
  secret       text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  function_url text not null default 'https://jvqrkimwvlfqkeopsdbl.supabase.co/functions/v1/gym-push',
  vapid_public text,
  vapid_private jsonb,
  subject      text not null default 'mailto:giantsgym.rwp@gmail.com'
);
alter table public.push_config enable row level security;          -- no policies: app users can't read it
insert into public.push_config (id) values (1) on conflict (id) do nothing;
revoke all on public.push_config from anon, authenticated;

-- this device wants notifications (called by the app after notifications are allowed)
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_staff() then raise exception 'Log in first' using errcode = '42501'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then raise exception 'Not a push address'; end if;
  insert into push_subscriptions (user_id, gym_id, endpoint, p256dh, auth, device)
  values (auth.uid(), my_gym_id(), p_endpoint, p_p256dh, p_auth, left(p_device, 200))
  on conflict (endpoint) do update set user_id = excluded.user_id, gym_id = excluded.gym_id, p256dh = excluded.p256dh,
    auth = excluded.auth, device = excluded.device, fails = 0;
end $$;
revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text) to authenticated;

-- this device should stop (logging out, or notifications switched off)
create or replace function public.push_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.push_unsubscribe(text) from public, anon;
grant execute on function public.push_unsubscribe(text) to authenticated;

-- "Send a test" button
create or replace function public.push_test() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or not is_staff() then raise exception 'Log in first' using errcode = '42501'; end if;
  select count(*) into n from push_subscriptions where user_id = auth.uid();
  insert into notifications (gym_id, user_id, kind, title, body, link, dedupe_key)
  values (my_gym_id(), auth.uid(), 'push_test', 'Test notification',
          'Notifications reach this device even when the app is closed.', '', 'pushtest:' || extract(epoch from clock_timestamp()));
  return n;
end $$;
revoke all on function public.push_test() from public, anon;
grant execute on function public.push_test() to authenticated;

-- ---------- every new notification -> push to the person's devices ----------
create or replace function public.push_on_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare c push_config;
begin
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then return new; end if;
  select * into c from push_config where id = 1;
  perform net.http_post(
    url := c.function_url,
    body := jsonb_build_object('id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-gg-push', c.secret),
    timeout_milliseconds := 10000);
  return new;
exception when others then
  return new;                                   -- a push problem never stops the notification itself
end $$;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications for each row execute function public.push_on_notification();

-- ---------- timed alerts made by the server every 5 minutes ----------
-- Runs the same check the app runs (notify_due) for every gym, as that gym's administrator.
create or replace function public.notify_due_all() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in select distinct on (s.gym_id) s.gym_id, s.id from staff s where s.active and s.role = 'owner' order by s.gym_id, s.created_at loop
    begin
      perform set_config('request.jwt.claim.sub', r.id::text, true);
      perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
      perform notify_due();
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  return n;
end $$;
revoke all on function public.notify_due_all() from public, anon, authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-notify-due';
  perform cron.schedule('gg-notify-due', '*/5 * * * *', 'select public.notify_due_all()');
exception when others then
  raise notice 'Timed alerts could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';
