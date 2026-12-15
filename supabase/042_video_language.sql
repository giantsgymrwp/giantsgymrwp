-- 042: English and Urdu exercise videos
--   • Every exercise video is marked English, Urdu, or "Both / no speech" (captions only, or both languages).
--   • Members choose English or اردو in the Training tab; an exercise can have one video in each language.
-- Run after 041. Safe to run more than once.

alter table public.member_videos add column if not exists language text not null default 'en';
do $$ begin
  alter table public.member_videos add constraint member_videos_language_chk check (language in ('en', 'ur', 'both'));
exception when duplicate_object then null; end $$;

create or replace function public.member_videos_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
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

notify pgrst, 'reload schema';
