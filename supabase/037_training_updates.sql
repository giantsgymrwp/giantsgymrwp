-- 037: Training & updates
-- The administrator posts "what's new" notes and training videos; staff see them in Training,
-- get a notification, and the administrator sees who has watched/read each one.
-- Safe to run more than once.

-- ---------- Posts ----------
create table if not exists public.app_updates (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  kind        text not null default 'update' check (kind in ('update', 'training')),
  title       text not null check (length(title) between 1 and 120),
  body        text check (length(body) <= 4000),
  video_path  text,                              -- file in the private 'training' bucket: <gym id>/<file>
  video_url   text check (video_url is null or video_url ~* '^https?://'),   -- or a YouTube / Drive link
  language    text check (language in ('en', 'ur', 'both')),
  roles       text[] not null default '{}',      -- who it is for; empty = all staff
  pinned      boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists app_updates_gym on public.app_updates (gym_id, created_at desc);

create table if not exists public.app_update_seen (
  update_id  uuid not null references public.app_updates(id) on delete cascade,
  user_id    uuid not null default auth.uid(),
  seen_at    timestamptz not null default now(),
  primary key (update_id, user_id)
);

alter table public.app_updates     enable row level security;
alter table public.app_update_seen enable row level security;

-- Is this post meant for me?
create or replace function public.update_for_me(u public.app_updates) returns boolean
language sql stable security definer set search_path = public as $$
  select u.gym_id = my_gym_id() and is_staff()
     and (is_owner() or cardinality(u.roles) = 0 or my_staff_role()::text = any (u.roles))
$$;

drop policy if exists upd_read   on public.app_updates;
drop policy if exists upd_write  on public.app_updates;
create policy upd_read  on public.app_updates for select to authenticated using (public.update_for_me(app_updates));
create policy upd_write on public.app_updates for all to authenticated
  using (gym_id = public.my_gym_id() and public.is_owner())
  with check (gym_id = public.my_gym_id() and public.is_owner());

drop policy if exists seen_mine  on public.app_update_seen;
drop policy if exists seen_owner on public.app_update_seen;
drop policy if exists seen_add   on public.app_update_seen;
create policy seen_mine  on public.app_update_seen for select to authenticated using (user_id = auth.uid());
create policy seen_owner on public.app_update_seen for select to authenticated
  using (public.is_owner() and exists (select 1 from public.app_updates u where u.id = update_id and u.gym_id = public.my_gym_id()));
create policy seen_add   on public.app_update_seen for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.app_updates u where u.id = update_id and public.update_for_me(u)));

grant select, insert, update, delete on public.app_updates to authenticated;
grant select, insert on public.app_update_seen to authenticated;
grant all on public.app_updates, public.app_update_seen to service_role;

-- ---------- Notify the people it is for ----------
insert into public.notification_kinds (kind, default_roles, personal)
values ('app_update', '{manager,front_desk,trainer}', true)
on conflict (kind) do update set default_roles = excluded.default_roles, personal = excluded.personal;

create or replace function public.notify_app_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record;
begin
  for s in select id from staff
           where gym_id = new.gym_id and active and coalesce(has_login, true) and role::text <> 'owner'
             and (cardinality(new.roles) = 0 or role::text = any (new.roles))
  loop
    perform notify(new.gym_id, 'app_update',
      case when new.kind = 'training' then 'New training video' else 'App updated' end,
      new.title, 'training', 'upd:' || new.id, s.id);
  end loop;
  return new;
end $$;
drop trigger if exists app_updates_notify on public.app_updates;
create trigger app_updates_notify after insert on public.app_updates for each row execute function public.notify_app_update();

-- ---------- Private video storage: one folder per gym, 50 MB a file ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('training', 'training', false, 52428800, array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "training read"   on storage.objects;
drop policy if exists "training upload" on storage.objects;
drop policy if exists "training delete" on storage.objects;
create policy "training read" on storage.objects for select to authenticated
  using (bucket_id = 'training' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_staff());
create policy "training upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'training' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_owner());
create policy "training delete" on storage.objects for delete to authenticated
  using (bucket_id = 'training' and (storage.foldername(name))[1] = public.my_gym_id()::text and public.is_owner());

-- Done. You should see "Success. No rows returned".
