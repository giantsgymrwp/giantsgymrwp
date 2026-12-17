-- 048: Giants Plus — paid extras in the member app (free for now)
--   • One package with the extras you choose: exercise videos, workout plan in the app,
--     and consultation with the clinic (nutrition / training advice).
--   • "Free for everyone" switch (on to start, for marketing) with an optional end date.
--     When it's off, members need an active Giants Plus to use the extras.
--   • Reception sells it from the member card (price per month × months); the money is
--     "Other income" of type Giants Plus, so it shows in closing the day and the reports.
--   • Members on personal training always see their own workout plan.
--   • New member request: "Clinic consultation" (and "Get Giants Plus" with payment proof).
-- Run after 042. Safe to run more than once.

-- ---------- Settings ----------
alter table public.gyms add column if not exists plus jsonb not null default
  '{"name": "Giants Plus", "free": true, "free_until": null, "price": 0, "videos": true, "workout": true, "consult": true}'::jsonb;

-- ---------- Who has it ----------
create table if not exists public.member_plus (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  start_date  date not null,
  end_date    date not null,
  months      integer not null check (months between 1 and 24),
  amount      numeric(10,2) not null default 0,
  sale_id     uuid references public.sales(id) on delete set null,
  created_by  uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists member_plus_member_idx on public.member_plus (member_id, end_date desc);
alter table public.member_plus enable row level security;
drop policy if exists member_plus_read on public.member_plus;
create policy member_plus_read on public.member_plus for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or exists (select 1 from members m where m.id = member_id and desk_ok(m.section))));
drop policy if exists member_plus_delete on public.member_plus;
create policy member_plus_delete on public.member_plus for delete to authenticated using (gym_id = my_gym_id() and is_owner());
grant select, delete on public.member_plus to authenticated;
grant all on public.member_plus to service_role;

-- Giants Plus is a kind of "other income"
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.sales'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%personal_training%';
  if c is not null and not exists (select 1 from pg_constraint where conname = c and pg_get_constraintdef(oid) like '%member_plus%') then
    execute format('alter table public.sales drop constraint %I', c);
    alter table public.sales add constraint sales_kind_check check (kind in ('personal_training', 'supplement', 'day_pass', 'locker', 'merchandise', 'other', 'member_plus'));
  end if;
end $$;

-- ---------- Status for one member ----------
create or replace function public.plus_state(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (select * from members where id = p_member),
       cfg as (select g.plus as c, (now() at time zone g.timezone)::date as today from gyms g join m on g.id = m.gym_id),
       paid as (select max(end_date) as until from member_plus where member_id = p_member and start_date <= (select today from cfg)),
       next as (select max(end_date) as until from member_plus where member_id = p_member)
  select jsonb_build_object(
    'name', coalesce(cfg.c->>'name', 'Giants Plus'),
    'free', coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today),
    'free_until', nullif(cfg.c->>'free_until', ''),
    'price', coalesce((cfg.c->>'price')::numeric, 0),
    'videos', coalesce((cfg.c->>'videos')::boolean, true),
    'workout', coalesce((cfg.c->>'workout')::boolean, true),
    'consult', coalesce((cfg.c->>'consult')::boolean, true),
    'paid_until', case when paid.until >= cfg.today then paid.until end,
    'last_until', next.until,
    'on', (coalesce((cfg.c->>'free')::boolean, true) and (nullif(cfg.c->>'free_until', '') is null or (cfg.c->>'free_until')::date >= cfg.today))
          or coalesce(paid.until >= cfg.today, false))
  from cfg, paid, next
$$;
revoke all on function public.plus_state(uuid) from public, anon;
grant execute on function public.plus_state(uuid) to authenticated;   -- staff use it on the member card

-- may this member use one extra right now? (benefit not in the package = always allowed)
create or replace function public.plus_allows(p_member uuid, p_benefit text) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((s->>p_benefit)::boolean, false) or (s->>'on')::boolean
  from (select plus_state(p_member) s) x
$$;
revoke all on function public.plus_allows(uuid, text) from public, anon, authenticated;

-- ---------- Settings (owner / manager) ----------
create or replace function public.plus_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g uuid := my_gym_id(); v jsonb;
begin
  if g is null or not is_boss() then raise exception 'Only the administrator or a manager can change this' using errcode = '42501'; end if;
  if coalesce((p->>'price')::numeric, 0) < 0 then raise exception 'The price can''t be below zero'; end if;
  v := jsonb_build_object(
    'name', left(coalesce(nullif(trim(p->>'name'), ''), 'Giants Plus'), 40),
    'free', coalesce((p->>'free')::boolean, true),
    'free_until', nullif(p->>'free_until', ''),
    'price', round(coalesce((p->>'price')::numeric, 0)),
    'videos', coalesce((p->>'videos')::boolean, true),
    'workout', coalesce((p->>'workout')::boolean, true),
    'consult', coalesce((p->>'consult')::boolean, true));
  if v->>'free_until' is not null then perform (v->>'free_until')::date; end if;
  if not (v->>'free')::boolean and (v->>'price')::numeric <= 0 then raise exception 'Set a monthly price before turning off "free for everyone"'; end if;
  update gyms set plus = v where id = g;
  return v;
end $$;
revoke all on function public.plus_settings(jsonb) from public, anon;
grant execute on function public.plus_settings(jsonb) to authenticated;

-- ---------- Reception sells it ----------
create or replace function public.plus_sell(p_member uuid, p_months integer, p_amount numeric, p_method text default 'cash', p_txn text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m members; s jsonb; d date; st date; en date; sid uuid; rno bigint;
begin
  select * into m from members where id = p_member and gym_id = my_gym_id();
  if not found then raise exception 'Member not found'; end if;
  if not (is_boss() or desk_ok(m.section)) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'Choose 1 to 24 months'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Enter the amount'; end if;
  if p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how they paid'; end if;
  s := plus_state(m.id);
  d := (now() at time zone coalesce((select timezone from gyms where id = m.gym_id), 'Asia/Karachi'))::date;
  st := greatest(d, coalesce((s->>'last_until')::date + 1, d));     -- runs on from the current one
  en := (st + make_interval(months => p_months))::date - 1;
  if p_amount > 0 then
    insert into sales (gym_id, kind, description, amount, method, member_id, section, txn_ref, received_by)
    values (m.gym_id, 'member_plus', format('%s · %s month%s · %s', coalesce(s->>'name', 'Giants Plus'), p_months, case when p_months = 1 then '' else 's' end, m.full_name),
            p_amount, p_method::payment_method, m.id, m.section, nullif(trim(coalesce(p_txn, '')), ''), auth.uid())
    returning id, receipt_no into sid, rno;
  end if;
  insert into member_plus (gym_id, member_id, start_date, end_date, months, amount, sale_id)
  values (m.gym_id, m.id, st, en, p_months, p_amount, sid);
  return jsonb_build_object('start', st, 'end', en, 'receipt_no', rno, 'amount', p_amount, 'name', s->>'name');
end $$;
revoke all on function public.plus_sell(uuid, integer, numeric, text, text) from public, anon;
grant execute on function public.plus_sell(uuid, integer, numeric, text, text) to authenticated;

-- ---------- Member app: status + locked extras ----------
-- member_home() from 039 is kept as member_home_base(); the new member_home() adds Giants Plus
-- and leaves out the workout plan when it's a paid extra the member doesn't have (PT members keep theirs).
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'member_home_base' and pronamespace = 'public'::regnamespace) then
    alter function public.member_home() rename to member_home_base;
  end if;
end $$;
revoke all on function public.member_home_base() from public, anon, authenticated;

create or replace function public.member_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare h jsonb; m members; s jsonb;
begin
  h := member_home_base();
  select * into m from members where user_id = auth.uid() and active and app_login;
  s := plus_state(m.id);
  if (s->>'workout')::boolean and not (s->>'on')::boolean and not coalesce(m.pt_active, false) then
    h := h - 'workout' || jsonb_build_object('workout_locked', true);
  end if;
  return h || jsonb_build_object('plus', s);
end $$;
revoke all on function public.member_home() from public, anon;
grant execute on function public.member_home() to authenticated;

-- exercise videos: only with Giants Plus when videos are a paid extra (replaces 042's)
create or replace function public.member_videos_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'videos') then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', v.id, 'title', v.title, 'description', v.description, 'category', v.category,
            'exercise', e.name, 'video_path', v.video_path, 'thumb_path', v.thumb_path, 'video_url', v.video_url,
            'duration', v.duration_s, 'pt', v.audience = 'pt', 'pinned', v.pinned, 'date', v.created_at,
            'language', v.language)
          order by v.pinned desc, v.created_at desc), '[]'::jsonb)
    from member_videos v left join exercises e on e.id = v.exercise_id
   where v.gym_id = m.gym_id and v.status = 'live'
     and (v.section is null or m.section is null or v.section = m.section)
     and (v.audience = 'all' or m.pt_active));
end $$;
revoke all on function public.member_videos_list() from public, anon;
grant execute on function public.member_videos_list() to authenticated;

-- ---------- Requests: clinic consultation, Giants Plus ----------
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.member_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%renewal%' and pg_get_constraintdef(oid) like '%pt%';
  if c is not null and not exists (select 1 from pg_constraint where conname = c and pg_get_constraintdef(oid) like '%consult%') then
    execute format('alter table public.member_requests drop constraint %I', c);
    alter table public.member_requests add constraint member_requests_kind_check check (kind in ('renewal', 'pt', 'consult', 'plus'));
  end if;
end $$;
alter table public.member_requests add column if not exists months integer;

insert into public.notification_kinds (kind, default_roles, personal) values
  ('member_consult', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.member_request(p_kind text, p_plan uuid default null, p_method text default null,
                                                 p_txn text default null, p_proof text default null, p_note text default null,
                                                 p_months integer default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare m members; v_amount numeric; v_id uuid; v_plan text; s jsonb; pay boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if p_kind not in ('renewal', 'pt', 'consult', 'plus') then raise exception 'Unknown request'; end if;
  if exists (select 1 from member_requests where member_id = m.id and kind = p_kind and status = 'new') then
    raise exception 'You already have a % request waiting. We will get back to you soon.',
      case p_kind when 'pt' then 'personal training' when 'consult' then 'consultation' when 'plus' then 'Giants Plus' else 'renewal' end;
  end if;
  s := plus_state(m.id);
  if p_kind = 'consult' and not plus_allows(m.id, 'consult') then
    raise exception 'Clinic consultation is part of %. Ask at reception to add it.', s->>'name';
  end if;
  if p_kind = 'consult' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Tell us briefly what you''d like advice on'; end if;
  if p_kind = 'renewal' then
    select price, name into v_amount, v_plan from plans where id = p_plan and gym_id = m.gym_id and active;
    if v_plan is null then raise exception 'Choose a plan'; end if;
  end if;
  if p_kind = 'plus' then
    if p_months is null or p_months not in (1, 3, 6, 12) then raise exception 'Choose how many months'; end if;
    v_amount := (s->>'price')::numeric * p_months;
    v_plan := format('%s · %s month%s', s->>'name', p_months, case when p_months = 1 then '' else 's' end);
  end if;
  pay := p_kind in ('renewal', 'plus');
  if pay and p_method is not null and p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how you are paying'; end if;
  if pay and p_proof is not null and p_proof not like m.gym_id::text || '/' || m.id::text || '/%' then raise exception 'Upload the screenshot again'; end if;
  insert into member_requests (gym_id, member_id, section, kind, plan_id, amount, method, txn_ref, proof_path, note, months)
  values (m.gym_id, m.id, m.section, p_kind, case when p_kind = 'renewal' then p_plan end, v_amount,
          case when pay then coalesce(p_method, 'cash') end, case when pay then left(nullif(trim(coalesce(p_txn, '')), ''), 60) end,
          case when pay then p_proof end, left(nullif(trim(coalesce(p_note, '')), ''), 500), case when p_kind = 'plus' then p_months end)
  returning id into v_id;
  perform notify(m.gym_id,
    case p_kind when 'pt' then 'member_pt_request' when 'consult' then 'member_consult' else 'member_request' end,
    case p_kind when 'pt' then 'Personal training request' when 'consult' then 'Clinic consultation request'
                when 'plus' then (s->>'name') || ' request' else 'Renewal request' end,
    format('%s%s', m.full_name,
      case when pay then format(' · %s · Rs %s%s', v_plan, to_char(v_amount, 'FM999,999,990'), case when p_proof is not null then ' · screenshot attached' else '' end)
           when p_kind = 'consult' then ' · ' || left(trim(p_note), 80) else '' end),
    'requests', 'mreq:' || v_id, null, case when p_kind = 'consult' then null else m.section::text end);
  return v_id;
end $$;
drop function if exists public.member_request(text, uuid, text, text, text, text);
revoke all on function public.member_request(text, uuid, text, text, text, text, integer) from public, anon;
grant execute on function public.member_request(text, uuid, text, text, text, text, integer) to authenticated;

create or replace function public.sees_member_request(r public.member_requests) returns boolean
language sql stable security definer set search_path = public as $$
  select r.gym_id = my_gym_id() and (
       is_boss()
    or (r.kind in ('renewal', 'plus') and has_role('{front_desk}') and (my_section() is null or r.section is null or r.section = my_section()))
    or (r.kind = 'pt' and has_role('{trainer}') and (my_section() is null or r.section is null or r.section = my_section())))
$$;

notify pgrst, 'reload schema';
