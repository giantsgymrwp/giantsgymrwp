-- =====================================================================
-- Giants Gym: WhatsApp message log
-- Records each message sent from the WhatsApp screen (who it went to,
-- what it said, who sent it), so you can see recent messages.
-- Administrator and managers see all; receptionists see their own.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- =====================================================================

create table if not exists public.whatsapp_messages (
  id          uuid primary key default gen_random_uuid(),
  gym_id      uuid not null default public.my_gym_id() references public.gyms(id) on delete cascade,
  campaign_id uuid not null,
  member_id   uuid references public.members(id) on delete cascade,
  phone       text not null,
  body        text not null,
  sent_by     uuid default auth.uid() references auth.users(id),
  sent_at     timestamptz not null default now()
);
create index if not exists whatsapp_messages_gym_idx    on public.whatsapp_messages (gym_id, sent_at desc);
create index if not exists whatsapp_messages_member_idx on public.whatsapp_messages (member_id);

alter table public.whatsapp_messages enable row level security;

drop policy if exists wa_read on public.whatsapp_messages;
create policy wa_read on public.whatsapp_messages for select to authenticated
  using (gym_id = my_gym_id() and (is_boss() or sent_by = auth.uid()));

drop policy if exists wa_log on public.whatsapp_messages;
create policy wa_log on public.whatsapp_messages for insert to authenticated
  with check (gym_id = my_gym_id() and is_staff() and sent_by = auth.uid());

grant select, insert on public.whatsapp_messages to authenticated;
grant all on public.whatsapp_messages to service_role;

-- Done. You should see "Success. No rows returned".
