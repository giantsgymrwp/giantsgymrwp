-- =====================================================================
-- 039: Member app (member.html)
--   • Members sign in with their phone + a 6-digit PIN. Only members you switch on get a login
--     (member card → Member app login; done through the gym-member-admin function).
--   • A member sees only their own membership, receipts, visits, approved plans and progress.
--   • They can ask to renew (with a payment screenshot), ask for personal training,
--     log weight / measurements and send feedback. Requests arrive in "Member requests".
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run again.
-- =====================================================================

/* ---------- Security first: staff-only helpers never treat a member as staff ---------- */
-- Before member logins existed, my_gym_id() also returned a member's gym. Now it is staff-only,
-- so every "same gym" rule in the app stays closed to members.
create or replace function public.my_gym_id() returns uuid
language sql stable security definer set search_path = public as $$
  select gym_id from staff where id = auth.uid() and active
$$;

alter table public.members add column if not exists app_login     boolean not null default false;
alter table public.members add column if not exists app_last_seen timestamptz;

-- The signed-in member (only while their login is switched on)
create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from members where user_id = auth.uid() and active and app_login
$$;
create or replace function public.my_access(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (app_access ->> k)::boolean from members where user_id = auth.uid() and active and app_login), false)
$$;

-- Old member self-read rules from 001 are replaced by member_home(); drop the ones that showed
-- everything (approved-only workout rules from 027 stay).
drop policy if exists members_self_read on public.members;
drop policy if exists subs_self_read on public.subscriptions;
drop policy if exists att_self_read on public.attendance;
drop policy if exists log_self_all on public.workout_logs;
drop policy if exists health_self on public.health_screening;
drop policy if exists pay_self    on public.payments;
drop policy if exists meas_self   on public.measurements;
drop policy if exists diet_self   on public.diet_plans;

/* ---------- Requests from the member app ---------- */
create table if not exists public.member_requests (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  section     public.gym_section,
  kind        text not null check (kind in ('renewal', 'pt')),
  plan_id     uuid references public.plans(id) on delete set null,
  amount      numeric(10,2) check (amount is null or amount >= 0),
  method      text check (method in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other')),
  txn_ref     text check (length(txn_ref) <= 60),
  proof_path  text,
  note        text check (length(note) <= 500),
  status      text not null default 'new' check (status in ('new', 'done', 'declined')),
  reply       text check (length(reply) <= 300),
  handled_by  uuid,
  handled_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists member_requests_gym on public.member_requests (gym_id, status, created_at desc);
alter table public.member_requests enable row level security;

create or replace function public.sees_member_request(r public.member_requests) returns boolean
language sql stable security definer set search_path = public as $$
  select r.gym_id = my_gym_id() and (
       is_boss()
    or (r.kind = 'renewal' and has_role('{front_desk}') and (my_section() is null or r.section is null or r.section = my_section()))
    or (r.kind = 'pt' and has_role('{trainer}') and (my_section() is null or r.section is null or r.section = my_section())))
$$;
drop policy if exists mreq_read on public.member_requests;
create policy mreq_read on public.member_requests for select to authenticated using (public.sees_member_request(member_requests));
grant select on public.member_requests to authenticated;
grant all on public.member_requests to service_role;

insert into public.notification_kinds (kind, default_roles, personal)
values ('member_request', '{owner,manager,front_desk}', false), ('member_pt_request', '{owner,manager,trainer}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

-- Staff: mark a request done / declined
create or replace function public.member_request_handle(p_id uuid, p_status text, p_reply text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r member_requests;
begin
  select * into r from member_requests where id = p_id;
  if not found or not sees_member_request(r) then raise exception 'Request not found'; end if;
  if p_status not in ('new', 'done', 'declined') then raise exception 'Unknown status'; end if;
  update member_requests set status = p_status, reply = nullif(trim(coalesce(p_reply, '')), ''),
         handled_by = case when p_status = 'new' then null else auth.uid() end,
         handled_at = case when p_status = 'new' then null else now() end
   where id = p_id;
end $$;
revoke all on function public.member_request_handle(uuid, text, text) from public, anon;
grant execute on function public.member_request_handle(uuid, text, text) to authenticated;

/* ---------- Payment screenshots: private bucket, one folder per gym / member ---------- */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-proofs', 'member-proofs', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.my_member_folder() returns text
language sql stable security definer set search_path = public as $$
  select gym_id::text || '/' || id::text from members where user_id = auth.uid() and active and app_login
$$;
grant execute on function public.my_member_folder() to authenticated;

drop policy if exists "member proofs upload" on storage.objects;
drop policy if exists "member proofs read"   on storage.objects;
create policy "member proofs upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'member-proofs' and public.my_member_folder() is not null
              and name like public.my_member_folder() || '/%');
create policy "member proofs read" on storage.objects for select to authenticated
  using (bucket_id = 'member-proofs' and (
         (public.my_member_folder() is not null and name like public.my_member_folder() || '/%')
      or ((storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff())));

/* ---------- Everything the member's home screen needs, in one call ---------- */
create or replace function public.member_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; g gyms; s record; tz text; today date; v_balance numeric; v_owed numeric; v_due date;
        v_status text; v_wk jsonb; v_diet jsonb; v_trainer text;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  select * into g from gyms where id = m.gym_id;
  tz := coalesce(g.timezone, 'Asia/Karachi');
  today := (now() at time zone tz)::date;
  update members set app_last_seen = now() where id = m.id;

  select sb.*, p.name as plan_name, p.duration_days, p.includes_pt into s
    from subscriptions sb left join plans p on p.id = sb.plan_id
   where sb.member_id = m.id and not sb.cancelled order by sb.end_date desc limit 1;
  if s.id is not null then
    v_balance := greatest(0, s.price + coalesce(s.admission_fee, 0) - (select coalesce(sum(amount), 0) from payments x where x.subscription_id = s.id));
  end if;
  select coalesce(sum(greatest(0, a.price + coalesce(a.admission_fee, 0) - (select coalesce(sum(amount), 0) from payments x where x.subscription_id = a.id))), 0),
         min(a.balance_due_date) filter (where a.price + coalesce(a.admission_fee, 0) > (select coalesce(sum(amount), 0) from payments x where x.subscription_id = a.id))
    into v_owed, v_due
    from subscriptions a where a.member_id = m.id and not a.cancelled;
  v_status := case when m.registration_status = 'pending' then 'pending'
                   when s.id is null then 'no_plan'
                   when s.end_date < today then 'expired'
                   when s.end_date <= today + 7 then 'expiring_soon'
                   else 'active' end;
  select full_name into v_trainer from staff where id = coalesce(m.pt_trainer, s.trainer_id);

  if coalesce((m.app_access ->> 'workout')::boolean, false) then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', w.id, 'name', w.name, 'goal', w.goal, 'level', w.level, 'split', w.split, 'weeks', w.weeks,
             'days_per_week', w.days_per_week, 'day_names', to_jsonb(w.day_names), 'notes', w.notes, 'precautions', w.precautions,
             'start_date', w.start_date, 'approved_at', w.reviewed_at,
             'items', (select coalesce(jsonb_agg(jsonb_build_object('day', i.day_number, 'exercise', e.name, 'muscle', e.muscle_group,
                         'sets', i.sets, 'reps', i.reps, 'kg', i.weight_kg, 'rest', i.rest_seconds, 'notes', i.notes, 'video', e.video_url)
                         order by i.day_number, i.sort_order), '[]'::jsonb)
                       from workout_plan_items i join exercises e on e.id = i.exercise_id where i.plan_id = w.id))
           order by w.reviewed_at desc nulls last), '[]'::jsonb) into v_wk
      from workout_plans w where w.member_id = m.id and w.status = 'approved' and w.active;
  end if;
  if coalesce((m.app_access ->> 'diet')::boolean, false) then
    select coalesce(jsonb_agg(jsonb_build_object('title', d.title, 'content', d.content, 'date', d.created_at) order by d.created_at desc), '[]'::jsonb)
      into v_diet from diet_plans d where d.member_id = m.id and d.active;
  end if;

  return jsonb_build_object(
    'member', jsonb_build_object('id', m.id, 'name', m.full_name, 'code', m.member_code, 'section', m.section, 'phone', m.phone,
                                 'joined', m.join_date, 'pt', m.pt_active, 'trainer', v_trainer, 'today', today),
    'membership', jsonb_build_object('status', v_status, 'plan', s.plan_name, 'start', s.start_date, 'end', s.end_date,
                                     'days_left', case when s.id is not null then s.end_date - today end,
                                     'total_days', case when s.id is not null then greatest(1, s.end_date - s.start_date) end,
                                     'balance', coalesce(v_balance, 0), 'owed', coalesce(v_owed, 0), 'due_date', v_due, 'includes_pt', s.includes_pt),
    'gym', jsonb_build_object('name', g.name, 'phone', g.phone, 'address', g.address, 'community', g.whatsapp_community_url,
                              'season', gym_season(g.id), 'slots', jsonb_build_object('gents', section_slots(g.id, 'gents'), 'ladies', section_slots(g.id, 'ladies')),
                              'info', g.public_info - 'show_prices'),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'days', p.duration_days,
                                                           'months', p.duration_months, 'pt', p.includes_pt) order by p.price), '[]'::jsonb)
                from plans p where p.gym_id = m.gym_id and p.active and (p.section is null or m.section is null or p.section = m.section)),
    'payments', (select coalesce(jsonb_agg(x order by x.paid_at desc), '[]'::jsonb) from (
                   select py.id, py.receipt_no, py.amount, py.method, py.paid_at, py.note, py.txn_ref, py.verified_at is not null as verified,
                          pl.name as plan, sb.start_date, sb.end_date
                     from payments py left join subscriptions sb on sb.id = py.subscription_id left join plans pl on pl.id = sb.plan_id
                    where py.member_id = m.id order by py.paid_at desc limit 40) x),
    'visits', jsonb_build_object(
                'month', (select count(*) from attendance a where a.member_id = m.id and (a.checked_in_at at time zone tz)::date >= date_trunc('month', today)::date),
                'last30', (select count(*) from attendance a where a.member_id = m.id and a.checked_in_at > now() - interval '30 days'),
                'recent', (select coalesce(jsonb_agg(t order by t desc), '[]'::jsonb) from (select a.checked_in_at as t from attendance a where a.member_id = m.id order by a.checked_in_at desc limit 14) z)),
    'workout', v_wk, 'diet', v_diet,
    'progress', (select coalesce(jsonb_agg(jsonb_build_object('date', me.measured_on, 'weight', me.weight_kg, 'height', me.height_cm, 'fat', me.body_fat_pct,
                                                              'chest', me.chest_cm, 'waist', me.waist_cm, 'arms', me.arms_cm, 'thighs', me.thighs_cm) order by me.measured_on), '[]'::jsonb)
                   from (select * from measurements where member_id = m.id order by measured_on desc limit 60) me),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'reply', r.reply, 'plan', p.name,
                                                              'amount', r.amount, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from member_requests where member_id = m.id order by created_at desc limit 20) r left join plans p on p.id = r.plan_id)
  );
end $$;
revoke all on function public.member_home() from public, anon;
grant execute on function public.member_home() to authenticated;

/* ---------- Member actions ---------- */
create or replace function public.member_request(p_kind text, p_plan uuid default null, p_method text default null,
                                                 p_txn text default null, p_proof text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare m members; v_amount numeric; v_id uuid; v_plan text;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if p_kind not in ('renewal', 'pt') then raise exception 'Unknown request'; end if;
  if exists (select 1 from member_requests where member_id = m.id and kind = p_kind and status = 'new') then
    raise exception 'You already have a % request waiting. Reception will get back to you soon.', case when p_kind = 'pt' then 'personal training' else 'renewal' end;
  end if;
  if p_kind = 'renewal' then
    select price, name into v_amount, v_plan from plans where id = p_plan and gym_id = m.gym_id and active;
    if v_plan is null then raise exception 'Choose a plan'; end if;
    if p_method is not null and p_method not in ('cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'card', 'other') then raise exception 'Choose how you are paying'; end if;
    if p_proof is not null and p_proof not like m.gym_id::text || '/' || m.id::text || '/%' then raise exception 'Upload the screenshot again'; end if;
  end if;
  insert into member_requests (gym_id, member_id, section, kind, plan_id, amount, method, txn_ref, proof_path, note)
  values (m.gym_id, m.id, m.section, p_kind, case when p_kind = 'renewal' then p_plan end, v_amount,
          case when p_kind = 'renewal' then coalesce(p_method, 'cash') end, left(nullif(trim(coalesce(p_txn, '')), ''), 60),
          case when p_kind = 'renewal' then p_proof end, left(nullif(trim(coalesce(p_note, '')), ''), 500))
  returning id into v_id;
  perform notify(m.gym_id, case when p_kind = 'pt' then 'member_pt_request' else 'member_request' end,
    case when p_kind = 'pt' then 'Personal training request' else 'Renewal request' end,
    format('%s%s', m.full_name, case when p_kind = 'renewal' then format(' · %s · Rs %s%s', v_plan, to_char(v_amount, 'FM999,999,990'),
                                                                     case when p_proof is not null then ' · screenshot attached' else '' end) else '' end),
    'requests', 'mreq:' || v_id, null, m.section::text);
  return v_id;
end $$;
revoke all on function public.member_request(text, uuid, text, text, text, text) from public, anon;
grant execute on function public.member_request(text, uuid, text, text, text, text) to authenticated;

create or replace function public.member_log_measure(p_date date, p_weight numeric, p_waist numeric default null, p_chest numeric default null,
                                                     p_arms numeric default null, p_thighs numeric default null, p_fat numeric default null,
                                                     p_height numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if (m.app_access ->> 'progress') = 'false' then raise exception 'Progress logging is not switched on for you'; end if;
  if p_weight is null and p_waist is null and p_chest is null and p_arms is null and p_thighs is null and p_fat is null then
    raise exception 'Enter at least your weight';
  end if;
  if p_weight is not null and (p_weight < 20 or p_weight > 350) then raise exception 'Check the weight (kg)'; end if;
  if p_fat is not null and (p_fat < 2 or p_fat > 70) then raise exception 'Check the body fat %%'; end if;
  if coalesce(p_date, current_date) > current_date + 1 or coalesce(p_date, current_date) < current_date - 400 then raise exception 'Check the date'; end if;
  delete from measurements where member_id = m.id and measured_on = coalesce(p_date, current_date) and recorded_by = auth.uid();
  insert into measurements (gym_id, member_id, measured_on, weight_kg, height_cm, body_fat_pct, chest_cm, waist_cm, arms_cm, thighs_cm, recorded_by)
  values (m.gym_id, m.id, coalesce(p_date, current_date), p_weight, p_height, p_fat, p_chest, p_waist, p_arms, p_thighs, auth.uid());
end $$;
revoke all on function public.member_log_measure(date, numeric, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.member_log_measure(date, numeric, numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

create or replace function public.member_feedback(p_kind text, p_rating int, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.'; end if;
  if p_kind not in ('feedback', 'complaint', 'suggestion', 'compliment') then raise exception 'Choose a type'; end if;
  if (select count(*) from gym_feedback where gym_id = m.gym_id and member_code is not distinct from m.member_code and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have sent several messages today. Please try again tomorrow or speak to reception.';
  end if;
  insert into gym_feedback (gym_id, kind, rating, message, section, name, phone, member_code)
  values (m.gym_id, p_kind, case when p_rating between 1 and 5 then p_rating end, trim(p_message), m.section, left(m.full_name, 80), left(m.phone, 30), m.member_code);
end $$;
revoke all on function public.member_feedback(text, int, text) from public, anon;
grant execute on function public.member_feedback(text, int, text) to authenticated;

-- Staff can see a member's app status on the member card
create or replace function public.member_app_status(p_member uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', m.app_login, 'has_login', m.user_id is not null, 'last_seen', m.app_last_seen)
    from members m where m.id = p_member and m.gym_id = my_gym_id() and is_staff()
$$;
grant execute on function public.member_app_status(uuid) to authenticated;

-- Done. You should see "Success. No rows returned".
