-- =====================================================================
-- 110: Giants Plus: 7-day free trial of the workout log, and its own payment accounts
-- A gym member without Giants Plus can try the workout log and best lifts free for 7 days, once.
--   • The member starts it in the app; there is no payment and it stops by itself. What they logged stays saved.
--   • Only the workout log is free. Everything else in Giants Plus stays as it is.
--   • One reminder the day before it ends.
--   • The administrator turns it on or off for gents and ladies, and sees the totals (no names), in Settings > Giants Plus.
-- It does nothing for a section while the launch offer is free for it, for online clients, or for anyone who has paid before.
-- The first run turns it on for gents and ladies where Giants Plus has a price.
-- Payments: Giants Plus has its own JazzCash, Easypaisa and bank account. Only the administrator can change them
-- (Settings > Giants Plus); members see them when they pay, and staff see them when they add Giants Plus.
-- (Run 102 first; safe to run again. If you ever run 101 or 102 again, run this one after.)
-- =====================================================================

create table if not exists public.plus_trials (
  member_id  uuid primary key references public.members(id) on delete cascade,    -- one per member, ever
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  started    date not null,
  ends       date not null,
  created_at timestamptz not null default now()
);
create index if not exists plus_trials_gym_idx on public.plus_trials (gym_id, ends);
alter table public.plus_trials enable row level security;          -- no policies: only the functions below
revoke all on public.plus_trials from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'gyms' and column_name = 'plus_trial') then
    alter table public.gyms add column plus_trial jsonb not null default '{}'::jsonb;
    update public.gyms set plus_trial = '{"gents": true, "ladies": true}'::jsonb where coalesce((plus->>'price')::numeric, 0) > 0;
  end if;
end $$;

-- ---------- where a member stands: {can} or {on, start, ends, left} or {ended, start, ends}; null = nothing to show ----------
create or replace function public.plus_trial_info(p_member uuid, s jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; t plus_trials; d date;
begin
  if s is null or s->>'blocked' is not null or not coalesce((s->>'lifts')::boolean, false)
     or coalesce((s->>'on')::boolean, false) or coalesce((s->>'off')::boolean, false) then return null; end if;
  select * into m from members where id = p_member;
  if not found or coalesce(m.is_online, false) or coalesce(m.is_self, false) then return null; end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  select * into t from plus_trials where member_id = m.id;
  if found then
    return jsonb_build_object('start', t.started, 'ends', t.ends, 'on', d <= t.ends, 'ended', d > t.ends, 'left', greatest(0, t.ends - d));
  end if;
  if exists (select 1 from member_plus where member_id = m.id)
     or not coalesce((select (plus_trial->>(m.section::text))::boolean from gyms where id = m.gym_id), false) then return null; end if;
  return jsonb_build_object('can', true);
end $$;
revoke all on function public.plus_trial_info(uuid, jsonb) from public, anon, authenticated;

-- the status now carries the trial (the rest is as in 102)
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select x.s || jsonb_build_object('home', exists (select 1 from members m join home_programs h on h.gym_id = m.gym_id where m.id = p_member and h.approved and (h.audience = 'all' or m.section = 'ladies')),
                                   'trial', plus_trial_info(p_member, x.s))
  from (select coalesce(online_state(p_member), plus_state_gym(p_member)) s) x where x.s is not null
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;

-- the trial opens the workout log and nothing else
create or replace function public.plus_allows(p_member uuid, p_benefit text) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce(s->'no' ? p_benefit, false)
     and (not coalesce((s->>p_benefit)::boolean, false) or (s->>'on')::boolean or (p_benefit = 'lifts' and coalesce((s->'trial'->>'on')::boolean, false)))
  from (select plus_state(p_member) s) x
$$;
revoke all on function public.plus_allows(uuid, text) from public, anon, authenticated;

-- ---------- members app ----------
create or replace function public.member_trial_start() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; d date;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not coalesce((plus_state(m.id)->'trial'->>'can')::boolean, false) then raise exception 'The free trial is not available on your account'; end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  insert into plus_trials (member_id, gym_id, started, ends) values (m.id, m.gym_id, d, d + 7) on conflict (member_id) do nothing;
  return plus_state(m.id)->'trial';
end $$;
revoke all on function public.member_trial_start() from public, anon;
grant execute on function public.member_trial_start() to authenticated;

-- what the member did in the trial (their own numbers only)
create or replace function public.member_trial_recap() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m members; t plus_trials;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  select * into t from plus_trials where member_id = m.id;
  if not found then return null; end if;
  return (
    with l as (select w.*, e.name, coalesce(n.load_type, e.load_type, ex_default_load(e.equipment, e.category)) as load
                 from workout_logs w join exercises e on e.id = w.exercise_id left join exercise_notes n on n.exercise_id = e.id and n.gym_id = m.gym_id
                where w.member_id = m.id and w.logged_on between t.started - 7 and t.ends),
         d as (select exercise_id, name, load, logged_on, max(case load when 'plate' then plate when 'kg' then weight_kg when 'time' then minutes else reps end) as top
                 from l group by 1, 2, 3, 4),
         p as (select *, max(top) over (partition by exercise_id order by logged_on rows between unbounded preceding and 1 preceding) as prev from d where top is not null),
         x as (select exercise_id, name, load, count(*) as n, max(top) as best, (array_agg(top order by logged_on))[1] as first,
                      to_jsonb((array_agg(top order by logged_on desc))[1:5]) as tops from p group by 1, 2, 3)
    select jsonb_build_object('workouts', (select count(distinct logged_on) from l), 'sets', (select count(*) from l),
      'bests', (select count(*) from p where top > prev),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'load', load, 'first', first, 'best', best, 'tops', tops)), '[]'::jsonb)
                 from (select * from x order by best / nullif(first, 0) desc nulls last, n desc, name limit 3) y)));
end $$;
revoke all on function public.member_trial_recap() from public, anon;
grant execute on function public.member_trial_recap() to authenticated;

-- ---------- one reminder, the day before it ends ----------
create or replace function public.plus_trial_notify() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in
    select t.member_id, (select count(*) from workout_logs w where w.member_id = t.member_id and w.logged_on >= t.started - 7) as sets
      from plus_trials t join members m on m.id = t.member_id join gyms g on g.id = t.gym_id
     where m.active and m.app_login and m.user_id is not null
       and t.ends - (now() at time zone coalesce(g.timezone, 'Asia/Karachi'))::date = 1
       and extract(hour from now() at time zone coalesce(g.timezone, 'Asia/Karachi')) between 10 and 19
  loop
    if not coalesce((plus_state(r.member_id)->'trial'->>'on')::boolean, false) then continue; end if;      -- bought Giants Plus, or it was turned off
    perform member_notify(r.member_id, 'plus_trial', 'Your free trial ends tomorrow',
      case when r.sets > 0 then format('You logged %s set%s. See what you did, and keep going with %s.', r.sets, case when r.sets = 1 then '' else 's' end, coalesce(plus_state(r.member_id)->>'name', 'Giants Plus'))
           else 'You can still log your lifts today and tomorrow. Write down your first set in Training.' end, 'home', 'trial:' || r.member_id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.plus_trial_notify() from public, anon, authenticated;

do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-trial-due';
  perform cron.schedule('gg-trial-due', '17 * * * *', 'select public.plus_trial_notify()');
exception when others then
  raise notice 'The trial reminder could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

-- ---------- administrator only: the switch and the totals ----------
create or replace function public.plus_trial_set(p_gents boolean, p_ladies boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := jsonb_build_object('gents', coalesce(p_gents, false), 'ladies', coalesce(p_ladies, false));
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can change this' using errcode = '42501'; end if;
  update gyms set plus_trial = v where id = my_gym_id();
  return v;
end $$;
revoke all on function public.plus_trial_set(boolean, boolean) from public, anon;
grant execute on function public.plus_trial_set(boolean, boolean) to authenticated;

create or replace function public.plus_trial_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g uuid := my_gym_id(); d date;
begin
  if g is null or not is_owner() then raise exception 'Only the administrator can see this' using errcode = '42501'; end if;
  d := (now() at time zone coalesce((select timezone from gyms where id = g), 'Asia/Karachi'))::date;
  return jsonb_build_object('set', (select plus_trial from gyms where id = g),
    'rows', (select jsonb_object_agg(k, (
      select jsonb_build_object('started', count(*), 'running', count(*) filter (where t.ends >= d and not x.paid), 'logged', count(*) filter (where x.logged), 'paid', count(*) filter (where x.paid))
        from plus_trials t join members m on m.id = t.member_id
        cross join lateral (select exists (select 1 from workout_logs w where w.member_id = m.id and w.logged_on >= t.started - 7) as logged,
                                   exists (select 1 from member_plus p where p.member_id = m.id and p.amount > 0 and p.created_at >= t.created_at) as paid) x
       where t.gym_id = g and m.section::text = k and not coalesce(m.is_test, false) and not coalesce(m.is_self, false)))
      from unnest(array['gents', 'ladies']) k));
end $$;
revoke all on function public.plus_trial_stats() from public, anon;
grant execute on function public.plus_trial_stats() to authenticated;

-- ---------- where Giants Plus payments go ----------
-- {"jazzcash": {"title", "number"}, "easypaisa": {"title", "number"}, "bank_transfer": {"bank", "title", "number"}}
alter table public.gyms add column if not exists plus_pay jsonb not null default '{}'::jsonb;

-- the gym's members and staff read them
create or replace function public.plus_pay_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select g.plus_pay from gyms g
   where g.id = coalesce((select m.gym_id from members m where m.user_id = auth.uid() and m.active and m.app_login limit 1), my_gym_id())
$$;
revoke all on function public.plus_pay_info() from public, anon;
grant execute on function public.plus_pay_info() to authenticated;

create or replace function public.plus_pay_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := '{}'::jsonb; k text; n text; t text;
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can change the payment accounts' using errcode = '42501'; end if;
  foreach k in array array['jazzcash', 'easypaisa', 'bank_transfer'] loop
    n := upper(regexp_replace(coalesce(p->k->>'number', ''), '[^0-9A-Za-z]', '', 'g')); t := left(trim(coalesce(p->k->>'title', '')), 60);
    if n = '' and t = '' then continue; end if;
    if n = '' or t = '' then raise exception 'Write both the account name and the number, or leave both empty'; end if;
    if k <> 'bank_transfer' and n !~ '^03[0-9]{9}$' then raise exception 'The % number should be 11 digits, like 03001234567', case k when 'jazzcash' then 'JazzCash' else 'Easypaisa' end; end if;
    if k = 'bank_transfer' and (length(n) < 8 or length(n) > 30) then raise exception 'Check the bank account number or IBAN'; end if;
    v := v || jsonb_build_object(k, jsonb_build_object('title', t, 'number', n) || case when k = 'bank_transfer' then jsonb_build_object('bank', left(trim(coalesce(p->k->>'bank', '')), 60)) else '{}'::jsonb end);
  end loop;
  update gyms set plus_pay = v where id = my_gym_id();
  return v;
end $$;
revoke all on function public.plus_pay_set(jsonb) from public, anon;
grant execute on function public.plus_pay_set(jsonb) to authenticated;

notify pgrst, 'reload schema';
select 'Done. Members without Giants Plus can now try the workout log free for 7 days. Now add your Giants Plus accounts in Settings > Giants Plus.' as result;
