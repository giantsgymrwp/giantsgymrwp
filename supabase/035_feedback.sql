-- =====================================================================
-- Giants Gym: feedback & complaints from the public page
--   • Anyone who scans the receipt QR can leave feedback, a complaint,
--     a suggestion or a compliment on gym.html, without signing in.
--   • The public page can only SEND feedback through submit_gym_feedback();
--     it can't read anything.
--   • The administrator and managers read it in the app (Feedback),
--     mark it in progress or resolved, and add notes. A bell notification
--     arrives with each new message.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 012 first. Safe to run again.)
-- =====================================================================

create table if not exists public.gym_feedback (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  kind        text not null check (kind in ('feedback', 'complaint', 'suggestion', 'compliment')),
  rating      int check (rating between 1 and 5),
  message     text not null check (length(trim(message)) between 2 and 2000),
  tags        text[] not null default '{}',
  section     text check (section in ('gents', 'ladies')),
  name        text check (length(name) <= 80),
  phone       text check (length(phone) <= 30),
  member_code text check (length(member_code) <= 20),
  status      text not null default 'new' check (status in ('new', 'in_progress', 'resolved')),
  note        text,
  handled_by  uuid,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists gym_feedback_created_idx on public.gym_feedback (gym_id, created_at desc);
alter table public.gym_feedback enable row level security;
drop policy if exists gfb_read on public.gym_feedback;  drop policy if exists gfb_update on public.gym_feedback;
drop policy if exists gfb_delete on public.gym_feedback;
create policy gfb_read   on public.gym_feedback for select to authenticated using (gym_id = my_gym_id() and is_boss());
create policy gfb_update on public.gym_feedback for update to authenticated using (gym_id = my_gym_id() and is_boss()) with check (gym_id = my_gym_id());
create policy gfb_delete on public.gym_feedback for delete to authenticated using (gym_id = my_gym_id() and is_owner());
grant select, update, delete on public.gym_feedback to authenticated;

-- What was written can't be changed; only status and notes
create or replace function public.stamp_gym_feedback() returns trigger
language plpgsql as $$
begin
  if new.status = 'resolved' and old.status <> 'resolved' then new.resolved_at := now(); end if;
  if new.status <> 'resolved' then new.resolved_at := null; end if;
  new.handled_by := auth.uid();
  new.created_at := old.created_at; new.message := old.message; new.kind := old.kind; new.rating := old.rating; new.tags := old.tags;
  new.name := old.name; new.phone := old.phone; new.member_code := old.member_code; new.section := old.section; new.gym_id := old.gym_id;
  return new;
end $$;
drop trigger if exists gym_feedback_stamp on public.gym_feedback;
create trigger gym_feedback_stamp before update on public.gym_feedback for each row execute function public.stamp_gym_feedback();

-- Sending feedback from the public page (with simple limits against spam)
create or replace function public.submit_gym_feedback(p_kind text, p_rating int, p_message text, p_tags text[] default '{}',
                                                      p_section text default null, p_name text default null,
                                                      p_phone text default null, p_member text default null)
returns text language plpgsql security definer set search_path = public as $$
declare g uuid := (select id from gyms order by created_at limit 1);
        msg text := left(trim(coalesce(p_message, '')), 2000);
        tg text[] := coalesce((select array_agg(distinct left(trim(x), 40)) from unnest(coalesce(p_tags, '{}')) x where length(trim(x)) > 0), '{}');
begin
  if g is null then raise exception 'Gym not found'; end if;
  if array_length(tg, 1) > 12 then tg := tg[1:12]; end if;
  if length(msg) < 2 and array_length(tg, 1) > 0 then msg := array_to_string(tg, ', '); end if;   -- only topics tapped
  if p_kind not in ('feedback', 'complaint', 'suggestion', 'compliment') then raise exception 'Please choose what this is about'; end if;
  if length(msg) < 2 then raise exception 'Please write a few words'; end if;
  if p_rating is not null and p_rating not between 1 and 5 then raise exception 'Rating must be 1 to 5'; end if;
  if (select count(*) from gym_feedback where gym_id = g and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many messages right now. Please try again in a few minutes.';
  end if;
  if exists (select 1 from gym_feedback where gym_id = g and message = msg and created_at > now() - interval '1 hour') then
    return 'duplicate';   -- same text sent twice (double tap): keep one
  end if;
  insert into gym_feedback (gym_id, kind, rating, message, tags, section, name, phone, member_code)
  values (g, p_kind, p_rating, msg, tg, case when p_section in ('gents', 'ladies') then p_section end,
          nullif(left(trim(p_name), 80), ''), nullif(left(trim(p_phone), 30), ''), nullif(upper(left(trim(p_member), 20)), ''));
  return 'ok';
end $$;
revoke all on function public.submit_gym_feedback(text, int, text, text[], text, text, text, text) from public;
grant execute on function public.submit_gym_feedback(text, int, text, text[], text, text, text, text) to anon, authenticated;

-- Bell notification for the administrator and managers
insert into public.notification_kinds (kind, default_roles, personal) values ('feedback', '{owner,manager}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.notify_gym_feedback() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify(new.gym_id, 'feedback',
    case new.kind when 'complaint' then 'New complaint' when 'compliment' then 'New compliment' when 'suggestion' then 'New suggestion' else 'New feedback' end,
    coalesce(repeat('★', new.rating) || ' · ', '') || left(new.message, 90) || coalesce(' · ' || new.name, ''),
    'feedback', 'gfb:' || new.id);
  return new;
end $$;
drop trigger if exists gym_feedback_notify on public.gym_feedback;
create trigger gym_feedback_notify after insert on public.gym_feedback for each row execute function public.notify_gym_feedback();

-- Done. You should see "Success. No rows returned".
