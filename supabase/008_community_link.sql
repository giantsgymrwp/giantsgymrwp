-- =====================================================================
-- Giants Gym: WhatsApp community link (Settings -> WhatsApp community)
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- =====================================================================
alter table public.gyms add column if not exists whatsapp_community_url text;
update public.gyms set whatsapp_community_url = 'https://chat.whatsapp.com/KQdZ7ahp98YH2Xs5t7SlWZ'
 where whatsapp_community_url is null;

-- the link is a gym detail: only the administrator changes it
create or replace function public.guard_gym() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_owner() then
    if new.require_approval is distinct from old.require_approval
       or new.name is distinct from old.name or new.address is distinct from old.address or new.phone is distinct from old.phone
       or new.logo_url is distinct from old.logo_url or new.timezone is distinct from old.timezone
       or new.member_prefix is distinct from old.member_prefix
       or new.whatsapp_community_url is distinct from old.whatsapp_community_url then
      raise exception 'Only the administrator can change the gym details and the approval switch';
    end if;
  end if;
  return new;
end $$;
