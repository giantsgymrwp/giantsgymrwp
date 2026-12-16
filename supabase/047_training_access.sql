-- 047: Training access for receptionists
--   • A switch on a receptionist's staff page (Staff > People > their name).
--   • While it is ON, their app works outside their section's hours (their own section only),
--     so you can train them. It stays on until you switch it OFF.
--   • Only the administrator or a manager can switch it. The receptionist is told when it changes.
-- Run after 033. Safe to run more than once.

alter table public.staff add column if not exists training_access boolean not null default false;
alter table public.staff add column if not exists training_access_at timestamptz;
alter table public.staff add column if not exists training_access_by uuid;

-- Receptionist access to their section: during its hours, or any time while training access is on
create or replace function public.desk_ok(p_sec public.gym_section) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff s
     where s.id = auth.uid() and s.active and s.role = 'front_desk'
       and (s.section is null or s.section = p_sec)
       and (s.training_access or section_open(s.gym_id, p_sec)))
$$;

create or replace function public.desk_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', s.role, 'section', s.section, 'active', s.active,
    'open', case when s.role = 'front_desk' and s.section is not null then s.training_access or section_open(s.gym_id, s.section) else true end,
    'hours_open', case when s.section is not null then section_open(s.gym_id, s.section) else true end,
    'training', s.role = 'front_desk' and s.training_access,
    'opens',  case when s.section is not null then section_slots(s.gym_id, s.section) -> 0 ->> 0 end,
    'closes', case when s.section is not null then section_slots(s.gym_id, s.section) -> -1 ->> 1 end,
    'slots',  case when s.section is not null then section_slots(s.gym_id, s.section) end,
    'season', gym_season(s.gym_id))
  from staff s join gyms g on g.id = s.gym_id
  where s.id = auth.uid()
$$;

insert into public.notification_kinds (kind, default_roles, personal)
values ('training_access', '{}', true)
on conflict (kind) do update set personal = true;

create or replace function public.staff_set_training(p_staff uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where id = p_staff;
  if not found or not manages_staff(p_staff) then raise exception 'Only the administrator or a manager can do this' using errcode = '42501'; end if;
  if s.role::text <> 'front_desk' then raise exception 'Training access is for receptionists'; end if;
  update staff set training_access = coalesce(p_on, false),
                   training_access_at = case when p_on then now() else null end,
                   training_access_by = case when p_on then auth.uid() else null end
   where id = p_staff;
  perform notify(s.gym_id, 'training_access',
    case when p_on then 'Training access is on' else 'Training access is off' end,
    case when p_on then 'You can use the app outside your section''s hours until it is switched off.'
         else 'The app follows your section''s hours again.' end,
    'dashboard', 'training:' || p_staff || ':' || extract(epoch from now())::bigint, p_staff, null, false);
  return coalesce(p_on, false);
end $$;
revoke all on function public.staff_set_training(uuid, boolean) from public, anon;
grant execute on function public.staff_set_training(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
