-- =====================================================================
-- Giants Gym: live messages between members and trainers
--   * New messages and "Seen" reach the other side at once (Supabase Realtime).
--   * The member's bell also updates at once.
--   * Who may see a message doesn't change: a member sees only their own chat (with Giants Plus),
--     a trainer only the members they train, the administrator and managers everyone.
--     Messages can still only be written through the app's own functions.
--
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- (Run 087 first. Safe to run again. If you ever run 087 again, run this one after it.)
-- =====================================================================
-- is the signed-in member allowed to use messages? (false for staff)
create or replace function public.my_chat_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_member_id() is not null and plus_allows(my_member_id(), 'coach'), false)
$$;
revoke all on function public.my_chat_ok() from public, anon;
grant execute on function public.my_chat_ok() to authenticated;

grant select on public.coach_messages to authenticated;
drop policy if exists cm_staff on public.coach_messages;
drop policy if exists cm_member on public.coach_messages;
create policy cm_staff on public.coach_messages for select to authenticated
  using (gym_id = my_gym_id() and is_coach() and can_coach(member_id));
create policy cm_member on public.coach_messages for select to authenticated
  using (member_id = my_member_id() and my_chat_ok());

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['coach_messages', 'member_notifications'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- the member's chat, now with whether each message was seen
create or replace function public.member_chat() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m members; ok boolean; hp boolean;
begin
  select * into m from members where user_id = auth.uid() and active and app_login;
  if not found then raise exception 'Your member login is switched off. Please ask at reception.' using errcode = '28000'; end if;
  ok := plus_allows(m.id, 'coach'); hp := coach_has_plan(m.id);
  if ok then update coach_messages set read_at = now() where member_id = m.id and not from_member and read_at is null; end if;
  return jsonb_build_object('on', ok, 'can', hp, 'trainer', (select full_name from staff where id = m.pt_trainer and active),
    'items', case when ok then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_member, 'by', s.full_name, 'topic', x.topic, 'body', x.body, 'at', x.created_at, 'read', x.read_at is not null) order by x.created_at), '[]'::jsonb)
                from (select * from coach_messages where member_id = m.id order by created_at desc limit 200) x left join staff s on s.id = x.staff_id) else '[]'::jsonb end);
end $$;
revoke all on function public.member_chat() from public, anon;
grant execute on function public.member_chat() to authenticated;

notify pgrst, 'reload schema';
-- Done. You should see "Success. No rows returned".
