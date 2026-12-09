-- =====================================================================
-- Giants Gym: trainers ask for members (personal training requests)
--   • A trainer searches members of their section (name and member no.
--     only) and asks for one to be put on personal training with them.
--   • While the request waits, the trainer can already draft a workout
--     plan for that member and send it for approval.
--   • Once sent, the trainer can't open the plan again until the
--     administrator approves it.
--   • Approving the plan (or the request) puts the member on personal
--     training with that trainer. Declining removes the trainer's access.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 027 and 029 first. Safe to run again.)
-- =====================================================================

create table if not exists public.pt_requests (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  trainer_id  uuid not null default auth.uid() references public.staff(id) on delete cascade,
  note        text,
  status      text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'withdrawn')),
  decided_by  uuid,
  decided_at  timestamptz,
  decision_note text,
  created_at  timestamptz not null default now()
);
create unique index if not exists pt_requests_open on public.pt_requests (member_id, trainer_id) where status = 'requested';
alter table public.pt_requests enable row level security;

-- A member of my section that a trainer may ask for (the trainer can't read the members table for them yet)
create or replace function public.pt_requestable(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members x where x.id = m and x.gym_id = my_gym_id() and x.active
                   and (my_section() is null or x.section = my_section()))
$$;
grant execute on function public.pt_requestable(uuid) to authenticated;
drop policy if exists ptr_read on public.pt_requests;   drop policy if exists ptr_insert on public.pt_requests;
drop policy if exists ptr_update on public.pt_requests;
create policy ptr_read on public.pt_requests for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or trainer_id = auth.uid()));
create policy ptr_insert on public.pt_requests for insert to authenticated
  with check (gym_id = my_gym_id() and has_role('{trainer}') and trainer_id = auth.uid() and status = 'requested' and pt_requestable(member_id));
-- the trainer can withdraw their own request; deciding is done by pt_decide()
create policy ptr_update on public.pt_requests for update to authenticated
  using (gym_id = my_gym_id() and trainer_id = auth.uid() and status = 'requested')
  with check (status = 'withdrawn');
grant select, insert, update on public.pt_requests to authenticated;

create or replace function public.has_pt_request(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pt_requests r where r.member_id = m and r.trainer_id = auth.uid() and r.status = 'requested')
$$;
grant execute on function public.has_pt_request(uuid) to authenticated;

-- Trainer may work on: their own members, and members they've asked for
create or replace function public.can_coach(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner() or is_manager() or (has_role('{trainer}') and (is_my_pt(m) or has_pt_request(m)))
$$;

-- Members: the trainer also sees a member they've asked for (no money is on the members table)
drop policy if exists members_staff_read on public.members;
create policy members_staff_read on public.members for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or desk_ok(section) or (has_role('{trainer}') and (pt_trainer = auth.uid() or has_pt_request(id)))));

-- Plans: a trainer can draft for a member they've asked for (no PT switch needed yet)
drop policy if exists wp_insert on public.workout_plans;
create policy wp_insert on public.workout_plans for insert to authenticated
  with check (gym_id = my_gym_id() and is_coach() and can_coach(member_id));

-- Once sent for approval, the trainer can't open the plan's exercises until it's approved
drop policy if exists wpi_read on public.workout_plan_items;
create policy wpi_read on public.workout_plan_items for select to authenticated
  using (gym_id = my_gym_id() and is_coach() and exists (select 1 from workout_plans w where w.id = plan_id and can_coach(w.member_id)
           and (not has_role('{trainer}') or w.status <> 'submitted')));

-- The trainer can't pull a sent plan back any more (it stays with the administrator)
create or replace function public.guard_workout_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare review text[] := array['status', 'reviewed_by', 'reviewed_at', 'review_note', 'submitted_at', 'updated_at'];
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if auth.uid() is not null and not is_owner() then
      new.status := 'draft'; new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
    end if;
    return new;
  end if;
  new.updated_at := now();
  if auth.uid() is null or is_owner() then
    if new.status = 'submitted' and old.status is distinct from 'submitted' then new.submitted_at := now(); end if;
    return new;
  end if;
  if (new.reviewed_by, new.reviewed_at, new.review_note) is distinct from (old.reviewed_by, old.reviewed_at, old.review_note) then
    raise exception 'Only the administrator reviews plans';
  end if;
  if new.status is distinct from old.status then
    if (old.status in ('draft', 'changes') and new.status = 'submitted') then new.submitted_at := now();
    else raise exception 'Only the administrator can approve a plan';
    end if;
  end if;
  if old.status not in ('draft', 'changes') and (to_jsonb(new) - review) is distinct from (to_jsonb(old) - review) then
    raise exception 'This plan is with the administrator or already approved. Make a new version to change it';
  end if;
  return new;
end $$;

-- Search members of my section to ask for (name and member no. only)
create or replace function public.pt_search(q text) returns table (member_id uuid, full_name text, member_code text, section text, mine boolean, requested boolean, has_trainer boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.full_name, m.member_code, m.section::text, coalesce(m.pt_trainer = auth.uid(), false),
         exists (select 1 from pt_requests r where r.member_id = m.id and r.trainer_id = auth.uid() and r.status = 'requested'),
         m.pt_trainer is not null and m.pt_trainer <> auth.uid()
    from members m
   where m.gym_id = my_gym_id() and m.active and m.registration_status = 'approved' and has_role('{trainer}')
     and (my_section() is null or m.section = my_section())
     and length(trim(coalesce(q, ''))) >= 2
     and (m.full_name ilike '%' || trim(q) || '%' or m.member_code ilike '%' || trim(q) || '%')
   order by m.full_name limit 20
$$;
grant execute on function public.pt_search(text) to authenticated;

-- Administrator: approve / decline a request
create or replace function public.pt_decide(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r pt_requests; mname text;
begin
  if not is_owner() then raise exception 'Only the administrator decides personal training'; end if;
  select * into r from pt_requests where id = p_id and gym_id = my_gym_id();
  if r.id is null or r.status <> 'requested' then raise exception 'Request not found'; end if;
  update pt_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(trim(p_note), '') where id = r.id;
  if p_approve then
    update members set pt_active = true, pt_trainer = r.trainer_id,
           app_access = coalesce(app_access, '{}'::jsonb) || '{"workout": true}'::jsonb where id = r.member_id;
    update pt_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(), decision_note = 'Given to another trainer'
     where member_id = r.member_id and status = 'requested' and id <> r.id;
  end if;
  select full_name into mname from members where id = r.member_id;
  perform notify(r.gym_id, 'pt_decided', case when p_approve then 'Personal training approved' else 'Personal training request declined' end,
    format('%s%s', coalesce(mname, 'Member'), case when coalesce(trim(p_note), '') <> '' then ' · “' || trim(p_note) || '”' else '' end),
    'members', 'pt_dec:' || r.id, r.trainer_id);
end $$;
grant execute on function public.pt_decide(uuid, boolean, text) to authenticated;

-- Approving a plan for a member someone asked for also approves that request
create or replace function public.review_plan(p_plan uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w workout_plans; mname text; req uuid;
begin
  if not is_owner() then raise exception 'Only the administrator reviews plans'; end if;
  select * into w from workout_plans where id = p_plan and gym_id = my_gym_id();
  if w.id is null then raise exception 'Plan not found'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Write what needs changing'; end if;
  select full_name into mname from members where id = w.member_id;
  if p_approve then
    select id into req from pt_requests where member_id = w.member_id and trainer_id = w.created_by and status = 'requested' limit 1;
    if req is not null then perform pt_decide(req, true, null); end if;
    update workout_plans set status = 'archived', active = false where member_id = w.member_id and status = 'approved' and id <> w.id;
    update workout_plans set status = 'approved', active = true, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '') where id = w.id;
  else
    update workout_plans set status = 'changes', reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note) where id = w.id;
  end if;
  if w.created_by is not null and w.created_by <> auth.uid() then
    perform notify(w.gym_id, 'plan_reviewed', case when p_approve then 'Plan approved' else 'Plan sent back' end,
      format('%s · %s%s', coalesce(mname, 'Member'), w.name, case when coalesce(trim(p_note), '') <> '' then ' · “' || trim(p_note) || '”' else '' end),
      'workouts:' || w.id, 'plan_rev:' || w.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint, w.created_by);
  end if;
end $$;

-- The trainer's list: their members, plus the ones they've asked for
drop function if exists public.my_trainees();
create or replace function public.my_trainees() returns table (
  member_id uuid, full_name text, member_code text, phone text, section text, gender text, date_of_birth date,
  join_date date, plan_name text, start_date date, end_date date, status text, days_left int, pt_active boolean, requested boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.full_name, m.member_code, case when m.pt_trainer = auth.uid() then m.phone end, m.section::text, m.gender, m.date_of_birth, m.join_date,
         p.name, s.start_date, s.end_date,
         case when s.id is null then 'no_plan' when s.end_date < current_date then 'expired'
              when s.end_date <= current_date + 7 then 'expiring_soon' else 'active' end,
         (s.end_date - current_date)::int, m.pt_active and m.pt_trainer = auth.uid(),
         m.pt_trainer is distinct from auth.uid()
    from members m
    left join lateral (select * from subscriptions s where s.member_id = m.id and not s.cancelled order by s.end_date desc limit 1) s on true
    left join plans p on p.id = s.plan_id
   where m.gym_id = my_gym_id() and m.active and has_role('{trainer}')
     and (m.pt_trainer = auth.uid() or exists (select 1 from pt_requests r where r.member_id = m.id and r.trainer_id = auth.uid() and r.status = 'requested'))
   order by m.full_name
$$;
grant execute on function public.my_trainees() to authenticated;

/* ---------------- notifications ---------------- */
insert into public.notification_kinds (kind, default_roles, personal) values
  ('pt_request', '{owner}', false),
  ('pt_decided', '{}', true)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

create or replace function public.notify_pt_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare mname text; who text;
begin
  select full_name into mname from members where id = new.member_id;
  select full_name into who from staff where id = new.trainer_id;
  perform notify(new.gym_id, 'pt_request', 'Personal training request',
    format('%s asks for %s%s', coalesce(who, 'A trainer'), coalesce(mname, 'a member'), coalesce(' · “' || nullif(trim(new.note), '') || '”', '')),
    'workouts:requests', 'ptr:' || new.id);
  return new;
end $$;
drop trigger if exists pt_requests_notify on public.pt_requests;
create trigger pt_requests_notify after insert on public.pt_requests for each row execute function public.notify_pt_request();

-- Done. You should see "Success. No rows returned".
