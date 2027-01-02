-- 112: Train with me
--   • Exercise videos get a kind: "Learn it first" (the full lesson) or "Train with me" (the member does the set along with it).
--   • After the first set of an exercise the member can say how it was and where they felt it. The app gives a tip for the
--     next set. Only the member, their trainer, the managers and the administrator can see the answers. Reception can't.
--   • Form check: a member can send a short video of one set in the chat with their trainer (no sound, up to 40 seconds).
--     The same people who can open that chat can see it. The member's app removes these videos after 30 days to save space.
-- Run after 111. Safe to run more than once.

-- ---------- videos ----------
alter table public.member_videos add column if not exists kind text not null default 'lesson';
do $$ begin
  alter table public.member_videos add constraint member_videos_kind_chk check (kind in ('lesson', 'train'));
exception when duplicate_object then null; end $$;
do $$ declare d text; begin
  select pg_get_functiondef('public.member_videos_list()'::regprocedure) into d;
  if position('v.kind' in d) = 0 then
    if position('''language'', v.language' in d) = 0 then raise exception 'Run 042 and 048 first, then this file.'; end if;
    execute replace(d, '''language'', v.language', '''language'', v.language, ''kind'', v.kind');
  end if;
end $$;

-- ---------- how was that set? ----------
create table if not exists public.workout_feel (
  member_id   uuid not null references public.members(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  logged_on   date not null,
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  feel        text not null check (feel in ('easy', 'right', 'hard')),
  felt        text check (felt is null or felt in ('target', 'other', 'unsure', 'pain')),
  place       text check (place is null or length(place) <= 60),
  created_at  timestamptz not null default now(),
  primary key (member_id, exercise_id, logged_on)
);
create index if not exists workout_feel_gym on public.workout_feel (gym_id, logged_on desc);
alter table public.workout_feel enable row level security;
revoke all on public.workout_feel from anon, authenticated;
grant select on public.workout_feel to authenticated;
grant all on public.workout_feel to service_role;
drop policy if exists wfeel_read on public.workout_feel;
create policy wfeel_read on public.workout_feel for select to authenticated
  using (gym_id = public.my_gym_id() and public.is_coach() and public.can_coach(member_id)
         -- only members this person can open, so the administrator's own private workout profile stays private
         and exists (select 1 from public.members m where m.id = member_id));

create or replace function public.member_feel_save(p_exercise uuid, p_day date, p_feel text, p_felt text default null, p_place text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members; t date;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  if not plus_allows(m.id, 'lifts') then raise exception 'The workout log is part of Giants Plus' using errcode = '42501'; end if;
  t := (select (now() at time zone timezone)::date from gyms where id = m.gym_id);
  if p_day is null or p_day > t or p_day < t - 7 then raise exception 'You can log today or the last 7 days'; end if;
  if not exists (select 1 from exercises where id = p_exercise and (gym_id is null or gym_id = m.gym_id)) then raise exception 'Exercise not found'; end if;
  insert into workout_feel (member_id, exercise_id, logged_on, gym_id, feel, felt, place)
  values (m.id, p_exercise, p_day, m.gym_id, p_feel, p_felt, case when p_felt = 'other' then left(nullif(trim(p_place), ''), 60) end)
  on conflict (member_id, exercise_id, logged_on) do update set feel = excluded.feel, felt = excluded.felt, place = excluded.place, created_at = now();
end $$;
-- the member's own answers of the last 60 days
create or replace function public.member_feels() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('e', f.exercise_id, 'd', f.logged_on, 'feel', f.feel, 'felt', f.felt, 'place', f.place) order by f.logged_on desc), '[]'::jsonb)
    from workout_feel f join members m on m.id = f.member_id
   where m.user_id = auth.uid() and m.active and m.app_login and f.logged_on >= current_date - 60
$$;
revoke all on function public.member_feel_save(uuid, date, text, text, text), public.member_feels() from public, anon;
grant execute on function public.member_feel_save(uuid, date, text, text, text), public.member_feels() to authenticated;

-- ---------- form check: a short video in the chat with the trainer ----------
-- the same private place as the photos. The file's name ends in _023v.mp4: 23 seconds.
update storage.buckets set file_size_limit = greatest(coalesce(file_size_limit, 0), 15728640),
  allowed_mime_types = (select array_agg(distinct x) from unnest(allowed_mime_types || array['video/mp4', 'video/webm']) x) where id = 'chat-photos' and allowed_mime_types is not null;
do $$ declare d text; begin
  select pg_get_functiondef('public.chat_photo_see(text)'::regprocedure) into d;
  if position('v\.(mp4' in d) = 0 then
    if position('(\.jpg|' in d) = 0 then raise exception 'Run 103_chat_tools.sql first, then this file.'; end if;
    execute replace(d, '(\.jpg|', '(\.jpg|_[0-9]{3}v\.(mp4|webm)|');
  end if;
  select pg_get_functiondef('public.chat_words(text, text)'::regprocedure) into d;
  if position('🎥' in d) = 0 then
    if position('when p_photo ~ ''\.pdf$''' in d) = 0 then raise exception 'Run 103_chat_tools.sql first, then this file.'; end if;
    execute replace(d, 'when p_photo ~ ''\.pdf$''', 'when p_photo ~ ''v\.(mp4|webm)$'' then ''🎥 '' || coalesce(nullif(trim(p_body), ''''), ''Video'')
    when p_photo ~ ''\.pdf$''');
  end if;
end $$;
-- the app shows "Send to my trainer" only when this answers yes: this member has a trainer chat
create or replace function public.form_check_on() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', coalesce(my_chat_ok() and coach_has_plan(m.id), false), 'folder', m.gym_id::text || '/' || m.id::text)
    from members m where m.id = my_member_id()
$$;
revoke all on function public.form_check_on() from public, anon;
grant execute on function public.form_check_on() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
