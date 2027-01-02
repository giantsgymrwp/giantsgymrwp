-- =====================================================================
-- 111: How much space the app uses (Settings > Space used, administrator only).
--   • Two sizes: the database (members, payments, attendance, logs) and the files (photos, videos, voice notes, scans).
--   • What takes the most room, and how fast it grows: one small line a day is kept in space_log.
--   • The administrator gets a notification when either one passes 80% and again at 95% of the plan's limit.
-- Limits are those of Supabase's plans: Free 500 MB database and 1 GB files, Pro 8 GB and 100 GB.
-- Only sizes are read, never anybody's data. Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- =====================================================================
create table if not exists public.space_log (day date primary key, db_bytes bigint not null, file_bytes bigint not null);
alter table public.space_log enable row level security;            -- no policies: only the functions below
revoke all on public.space_log from public, anon, authenticated;
alter table public.gyms add column if not exists space_plan text not null default 'free';
alter table public.gyms drop constraint if exists gyms_space_plan_chk;
alter table public.gyms add constraint gyms_space_plan_chk check (space_plan in ('free', 'pro'));

insert into public.notification_kinds (kind, default_roles, personal) values ('space_low', '{owner}', false) on conflict (kind) do nothing;

create or replace function public.space_files() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when o.metadata->>'size' ~ '^\d+$' then (o.metadata->>'size')::bigint end), 0)::bigint from storage.objects o
$$;
revoke all on function public.space_files() from public, anon, authenticated;

-- once a day: keep the sizes, and warn in good time
create or replace function public.space_check() returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Karachi')::date; db bigint := pg_database_size(current_database()); fl bigint := space_files(); g record; x record; lim bigint; pc int;
begin
  insert into space_log values (d, db, fl) on conflict (day) do update set db_bytes = excluded.db_bytes, file_bytes = excluded.file_bytes;
  for g in select id, space_plan from gyms loop
    for x in select * from (values ('db', 'Database', db), ('files', 'Photos, videos and files', fl)) v(k, label, bytes) loop
      lim := case when x.k = 'db' then case g.space_plan when 'pro' then 8192 else 500 end else case g.space_plan when 'pro' then 102400 else 1024 end end * 1048576::bigint;
      pc := floor(x.bytes * 100.0 / lim);
      continue when pc < 80;
      perform notify(g.id, 'space_low', case when pc >= 100 then 'Space is full: ' else 'Space is almost full: ' end || lower(x.label),
        format('%s%% of the space is used. Open Settings > Space used to see what takes the most.', pc),
        'settings', 'space:' || x.k || ':' || case when pc >= 95 then 95 else 80 end || ':' || to_char(d, 'YYYY-MM'), null, null, true);
    end loop;
  end loop;
end $$;
revoke all on function public.space_check() from public, anon, authenticated;

create or replace function public.space_usage() returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); d date := (now() at time zone 'Asia/Karachi')::date; db bigint; fl bigint;
begin
  if g is null or not is_owner() then raise exception 'Only the administrator can see this' using errcode = '42501'; end if;
  db := pg_database_size(current_database()); fl := space_files();
  insert into space_log values (d, db, fl) on conflict (day) do update set db_bytes = excluded.db_bytes, file_bytes = excluded.file_bytes;
  return jsonb_build_object('db', db, 'files', fl, 'plan', (select space_plan from gyms where id = g),
    'tables', (select jsonb_agg(jsonb_build_object('t', t, 'b', b) order by b desc) from (
      select c.relname::text as t, pg_total_relation_size(c.oid) as b from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p', 'm')) q),
    'buckets', (select coalesce(jsonb_agg(jsonb_build_object('k', k, 'n', n, 'b', b) order by b desc), '[]'::jsonb) from (
      select o.bucket_id as k, count(*) as n, coalesce(sum(case when o.metadata->>'size' ~ '^\d+$' then (o.metadata->>'size')::bigint end), 0)::bigint as b from storage.objects o group by 1) q),
    'log', (select jsonb_agg(jsonb_build_object('d', day, 'db', db_bytes, 'f', file_bytes) order by day) from space_log where day >= d - 90));
end $$;
revoke all on function public.space_usage() from public, anon;
grant execute on function public.space_usage() to authenticated;

create or replace function public.space_plan_set(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_gym_id() is null or not is_owner() then raise exception 'Only the administrator can change this' using errcode = '42501'; end if;
  if p_plan is null or p_plan not in ('free', 'pro') then raise exception 'Choose Free or Pro'; end if;
  update gyms set space_plan = p_plan where id = my_gym_id();
end $$;
revoke all on function public.space_plan_set(text) from public, anon;
grant execute on function public.space_plan_set(text) to authenticated;

do $cron$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'gg-space';
  perform cron.schedule('gg-space', '23 4 * * *', 'select public.space_check()');
exception when others then
  raise notice 'The daily check could not be scheduled (%). Turn on pg_cron in Database > Extensions and run this file again.', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';
select 'Done. Open Settings > Space used.' as result;
