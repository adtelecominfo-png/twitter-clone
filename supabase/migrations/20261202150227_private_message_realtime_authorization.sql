-- Realtime checks may use the channel's extension while authorizing a private
-- presence subscription. Keep the presence topic constrained by conversation
-- membership and both students' activity-status choices.
begin;

drop policy "read authorized private conversation realtime" on realtime.messages;
drop policy "send authorized private conversation realtime" on realtime.messages;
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
      then
        public.can_read_private_conversation((split_part(realtime.topic(), ':', 3))::uuid)
        and coalesce((select own.show_activity_status from public.account_preferences own where own.user_id = auth.uid()), true)
        and coalesce((
          select partner_preferences.show_activity_status
          from public.private_conversation_members partner
          left join public.account_preferences partner_preferences on partner_preferences.user_id = partner.user_id
          where partner.conversation_id = (split_part(realtime.topic(), ':', 3))::uuid
            and partner.user_id <> auth.uid()
          limit 1
        ), true)
      else false
    end
  );

create policy "send authorized private conversation realtime"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.topic = realtime.topic()
    and case
      when realtime.messages.extension = 'broadcast'
        and realtime.topic() ~* '^runsecrets:typing:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_read_private_conversation((split_part(realtime.topic(), ':', 3))::uuid)
      when realtime.messages.extension = 'presence'
        and realtime.topic() ~* '^runsecrets:presence:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then
        public.can_read_private_conversation((split_part(realtime.topic(), ':', 3))::uuid)
        and coalesce((select own.show_activity_status from public.account_preferences own where own.user_id = auth.uid()), true)
      else false
    end
  );

commit;
