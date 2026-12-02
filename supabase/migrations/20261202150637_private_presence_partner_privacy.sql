-- Evaluate both participants' activity-status choices without exposing the
-- other student's preference row through the browser API.
begin;

create or replace function public.can_read_private_conversation_presence(target_conversation_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.can_read_private_conversation(target_conversation_id)
    and coalesce((
      select own.show_activity_status
      from public.account_preferences own
      where own.user_id = auth.uid()
    ), true)
    and exists (
      select 1
      from public.private_conversation_members partner
      where partner.conversation_id = target_conversation_id
        and partner.user_id <> auth.uid()
        and coalesce((
          select partner_preferences.show_activity_status
          from public.account_preferences partner_preferences
          where partner_preferences.user_id = partner.user_id
        ), true)
    );
$$;
revoke all on function public.can_read_private_conversation_presence(uuid) from public, anon;
grant execute on function public.can_read_private_conversation_presence(uuid) to authenticated;

drop policy "read authorized private conversation realtime" on realtime.messages;
create policy "read authorized private conversation realtime"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.topic = realtime.topic()
    and case
      when realtime.messages.extension = 'broadcast'
        and realtime.topic() ~* '^runsecrets:typing:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_read_private_conversation((split_part(realtime.topic(), ':', 3))::uuid)
      when realtime.messages.extension in ('presence', 'broadcast')
        and realtime.topic() ~* '^runsecrets:presence:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_read_private_conversation_presence((split_part(realtime.topic(), ':', 3))::uuid)
      else false
    end
  );

commit;
