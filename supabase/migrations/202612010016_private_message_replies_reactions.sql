begin;

alter table public.private_messages
  add column reply_to_id uuid references public.private_messages(id) on delete set null;
create index private_messages_reply_to_idx on public.private_messages(reply_to_id)
  where reply_to_id is not null;

create table public.private_message_reactions (
  message_id uuid not null references public.private_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('💛', '😂', '😮', '😢', '🙌', '👀')),
  created_at timestamptz not null default now(),
  primary key(message_id, user_id)
);
alter table public.private_message_reactions enable row level security;
revoke all on public.private_message_reactions from public, anon, authenticated;

create function public.send_private_message_reply(
  target_conversation_id uuid,
  message_body text,
  target_reply_id uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_message_id uuid;
  other_user uuid;
  recent_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in to send a message.'; end if;
  if not public.can_participate() then raise exception 'This account cannot send messages right now.'; end if;
  if char_length(btrim(coalesce(message_body, ''))) not between 1 and 4000 then
    raise exception 'Write a message of 1–4,000 characters.';
  end if;
  select other.user_id into other_user
  from public.private_conversation_members mine
  join public.private_conversation_members other
    on other.conversation_id = mine.conversation_id and other.user_id <> auth.uid()
  where mine.conversation_id = target_conversation_id and mine.user_id = auth.uid();
  if other_user is null or not public.can_view_student(other_user) or public.is_muted_by_viewer(other_user) then
    raise exception 'This conversation is not available.';
  end if;
  if not exists(
    select 1 from public.private_messages parent
    where parent.id = target_reply_id and parent.conversation_id = target_conversation_id
      and parent.deleted_at is null
  ) then
    raise exception 'Choose a message in this conversation to reply to.';
  end if;
  select count(*) into recent_count
  from public.private_messages
  where sender_id = auth.uid() and created_at > now() - interval '1 hour';
  if recent_count >= 120 then raise exception 'Message limit reached. Please try again later.'; end if;
  insert into public.private_messages(conversation_id, sender_id, body, reply_to_id)
  values (target_conversation_id, auth.uid(), btrim(message_body), target_reply_id)
  returning id into new_message_id;
  update public.private_conversations set updated_at = now() where id = target_conversation_id;
  return new_message_id;
end;
$$;

create function public.list_private_message_reactions(target_message_ids uuid[])
returns table(message_id uuid, emoji text, reaction_count bigint, viewer_reacted boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to view message reactions.'; end if;
  if target_message_ids is null or cardinality(target_message_ids) > 100 then
    raise exception 'Request reactions for at most 100 messages.';
  end if;
  return query
  select reaction.message_id, reaction.emoji, count(*)::bigint,
    bool_or(reaction.user_id = auth.uid())
  from public.private_message_reactions reaction
  join public.private_messages message on message.id = reaction.message_id
  where reaction.message_id = any(target_message_ids)
    and message.deleted_at is null
    and public.can_read_private_conversation(message.conversation_id)
  group by reaction.message_id, reaction.emoji;
end;
$$;

create function public.toggle_private_message_reaction(target_message_id uuid, target_emoji text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  message_conversation_id uuid;
  current_emoji text;
  changed_to boolean;
begin
  if auth.uid() is null then raise exception 'Sign in to react to a message.'; end if;
  if target_emoji not in ('💛', '😂', '😮', '😢', '🙌', '👀') then
    raise exception 'Choose a supported reaction.';
  end if;
  select conversation_id into message_conversation_id
  from public.private_messages where id = target_message_id and deleted_at is null;
  if message_conversation_id is null
    or not public.can_read_private_conversation(message_conversation_id) then
    raise exception 'This message is not available.';
  end if;
  select emoji into current_emoji from public.private_message_reactions
    where message_id = target_message_id and user_id = auth.uid();
  if current_emoji = target_emoji then
    delete from public.private_message_reactions
      where message_id = target_message_id and user_id = auth.uid();
    changed_to := false;
  else
    insert into public.private_message_reactions(message_id, user_id, emoji)
      values (target_message_id, auth.uid(), target_emoji)
      on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
    changed_to := true;
  end if;
  return changed_to;
end;
$$;

create or replace function public.delete_private_message(target_message_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.private_message_reactions
    where message_id = target_message_id and user_id = auth.uid();
  update public.private_messages set body = null, deleted_at = now()
  where id = target_message_id and sender_id = auth.uid() and deleted_at is null
    and exists(select 1 from public.private_conversation_members
      where conversation_id = private_messages.conversation_id and user_id = auth.uid());
  if not found then raise exception 'This message can no longer be deleted.'; end if;
  delete from public.private_message_reactions where message_id = target_message_id;
end;
$$;

revoke all on function public.send_private_message_reply(uuid, text, uuid),
  public.list_private_message_reactions(uuid[]),
  public.toggle_private_message_reaction(uuid, text)
  from public, anon, authenticated;
grant execute on function public.send_private_message_reply(uuid, text, uuid),
  public.list_private_message_reactions(uuid[]),
  public.toggle_private_message_reaction(uuid, text) to authenticated;
revoke all on function public.delete_private_message(uuid) from public, anon, authenticated;
grant execute on function public.delete_private_message(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
