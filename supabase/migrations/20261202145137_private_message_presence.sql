-- Private-chat presence, typing authorization, and delivery receipts.
begin;

alter table public.account_preferences
  add column show_activity_status boolean not null default true;
grant insert(show_activity_status), update(show_activity_status)
  on public.account_preferences to authenticated;

alter table public.private_messages add column delivered_at timestamptz;
create index private_messages_undelivered_idx
  on public.private_messages(conversation_id, created_at)
  where delivered_at is null and deleted_at is null;

create or replace function public.mark_private_conversation_read(target_conversation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to read this conversation.'; end if;
  update public.private_conversation_members set last_read_at = now()
  where conversation_id = target_conversation_id and user_id = auth.uid();
  if not found then raise exception 'This conversation is not available.'; end if;

  update public.private_messages
  set delivered_at = now()
  where conversation_id = target_conversation_id
    and sender_id <> auth.uid()
    and deleted_at is null
    and delivered_at is null;
end;
$$;
revoke all on function public.mark_private_conversation_read(uuid) from public, anon, authenticated;
grant execute on function public.mark_private_conversation_read(uuid) to authenticated;

create policy "read authorized private conversation realtime"
  on realtime.messages for select to authenticated
  using (
    case
      when realtime.messages.extension = 'broadcast'
        and realtime.topic() ~* '^runsecrets:typing:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_read_private_conversation((split_part(realtime.topic(), ':', 3))::uuid)
      when realtime.messages.extension = 'presence'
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
    case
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
