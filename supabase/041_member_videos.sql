-- 041: Exercise videos for the member app
--   • The administrator, managers and trainers add exercise videos (upload, up to 50 MB, or a YouTube link).
--   • A trainer's video waits for the administrator (medical supervisor) to approve it before members see it.
--   • Each video can be for all members or personal-training members only, and for Gents, Ladies or both.
--   • Members see them in the Training tab of the member app; a video linked to an exercise also
--     plays from that exercise in their workout plan.
-- Run after 039. Safe to run more than once.

create table if not exists public.member_videos (
  id           uuid primary key default gen_random_uuid(),
  gym_id       uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  title        text not null check (length(title) between 1 and 120),
  description  text check (length(description) <= 2000),
  category     text not null default 'Other' check (length(category) <= 40),
  exercise_id  uuid references public.exercises(id) on delete set null,
  section      public.gym_section,                         -- null = both sections
  audience     text not null default 'all' check (audience in ('all', 'pt')),
  video_path   text,                                       -- private 'member-videos' bucket: <gym id>/<file>
  thumb_path   text,
  video_url    text check (video_url is null or video_url ~* '^https?://'),
  duration_s   int check (duration_s is null or duration_s >= 0),
  status       text not null default 'live' check (status in ('live', 'pending', 'hidden')),
  pinned       boolean not null default false,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  approved_by  uuid,
  approved_at  timestamptz,
  check (video_path is not null or video_url is not null)
);
create index if not exists member_videos_gym on public.member_videos (gym_id, status, created_at desc);
alter table public.member_videos enable row level security;

-- Trainers' videos wait for the administrator; only the administrator / a manager can publish or hide
create or replace function public.guard_member_video() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if auth.uid() is not null and not is_boss() then new.status := 'pending'; new.approved_by := null; new.approved_at := null;
    elsif new.status = 'live' then new.approved_by := auth.uid(); new.approved_at := now(); end if;
    return new;
  end if;
  if auth.uid() is not null and not is_boss() then
    if old.status <> 'pending' or old.created_by is distinct from auth.uid() then raise exception 'Only the administrator can change a published video'; end if;
    new.status := 'pending';
  elsif new.status = 'live' and old.status is distinct from 'live' then
    new.approved_by := auth.uid(); new.approved_at := now();
  end if;
  return new;
end $$;
drop trigger if exists member_videos_guard on public.member_videos;
create trigger member_videos_guard before insert or update on public.member_videos for each row execute function public.guard_member_video();

drop policy if exists mv_read   on public.member_videos;
drop policy if exists mv_insert on public.member_videos;
drop policy if exists mv_update on public.member_videos;
drop policy if exists mv_delete on public.member_videos;
create policy mv_read   on public.member_videos for select to authenticated using (gym_id = public.my_gym_id() and public.is_coach());
create policy mv_insert on public.member_videos for insert to authenticated with check (gym_id = public.my_gym_id() and public.is_coach());
create policy mv_update on public.member_videos for update to authenticated
  using (gym_id = public.my_gym_id() and (public.is_boss() or (public.is_coach() and created_by = auth.uid() and status = 'pending')))
  with check (gym_id = public.my_gym_id());
create policy mv_delete on public.member_videos for delete to authenticated
  using (gym_id = public.my_gym_id() and (public.is_boss() or (public.is_coach() and created_by = auth.uid() and status = 'pending')));
grant select, insert, update, delete on public.member_videos to authenticated;
grant all on public.member_videos to service_role;

insert into public.notification_kinds (kind, default_roles, personal)
values ('member_video_pending', '{owner}', false)
on conflict (kind) do update set default_roles = excluded.default_roles;

create or replace function public.notify_member_video() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    perform notify(new.gym_id, 'member_video_pending', 'Exercise video to approve',
      format('%s · by %s', new.title, coalesce((select full_name from staff where id = new.created_by), 'a trainer')),
      'mvideos', 'mvid:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists member_videos_notify on public.member_videos;
create trigger member_videos_notify after insert or update of status on public.member_videos for each row execute function public.notify_member_video();

-- ---------- What the signed-in member can watch ----------
create or replace function public.member_videos_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', v.id, 'title', v.title, 'description', v.description, 'category', v.category,
            'exercise', e.name, 'video_path', v.video_path, 'thumb_path', v.thumb_path, 'video_url', v.video_url,
            'duration', v.duration_s, 'pt', v.audience = 'pt', 'pinned', v.pinned, 'date', v.created_at)
          order by v.pinned desc, v.created_at desc), '[]'::jsonb)
    from member_videos v left join exercises e on e.id = v.exercise_id
   where v.gym_id = m.gym_id and v.status = 'live'
     and (v.section is null or m.section is null or v.section = m.section)
     and (v.audience = 'all' or m.pt_active));
end $$;
revoke all on function public.member_videos_list() from public, anon;
grant execute on function public.member_videos_list() to authenticated;

-- ---------- Private video storage (50 MB a file) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-videos', 'member-videos', false, 52428800, array['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.my_member_gym() returns text
language sql stable security definer set search_path = public as $$
  select gym_id::text from members where user_id = auth.uid() and active and app_login
$$;
grant execute on function public.my_member_gym() to authenticated;

drop policy if exists "member videos read"   on storage.objects;
drop policy if exists "member videos upload" on storage.objects;
drop policy if exists "member videos delete" on storage.objects;
create policy "member videos read" on storage.objects for select to authenticated
  using (bucket_id = 'member-videos' and (
         ((storage.foldername(name))[1] = public.my_gym_id()::text and public.is_coach())
      or (storage.foldername(name))[1] = public.my_member_gym()));
create policy "member videos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'member-videos' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_coach());
create policy "member videos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'member-videos' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_coach());

-- Done. You should see "Success. No rows returned".
