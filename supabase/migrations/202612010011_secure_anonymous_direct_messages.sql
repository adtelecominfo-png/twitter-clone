-- Private one-to-one student messages. Every first contact is a request.
begin;

alter table public.account_preferences
  add column message_permission text not null default 'everyone'
    check (message_permission in ('everyone', 'following', 'none')),
  add column notify_messages boolean not null default true;
grant insert(message_permission, notify_messages) on public.account_preferences to authenticated;
grant update(message_permission, notify_messages) on public.account_preferences to authenticated;

create table public.private_conversations (
  id uuid primary key default gen_random_uuid(),
  member_low uuid not null references public.profiles(id) on delete cascade,
  member_high uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint private_conversations_ordered_members check (member_low < member_high),
  unique(member_low, member_high)
);

create table public.private_conversation_members (
  conversation_id uuid not null references public.private_conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index private_conversation_members_user_idx
  on public.private_conversation_members(user_id, conversation_id);

create table public.private_message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  first_message text not null check (char_length(btrim(first_message)) between 1 and 4000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  conversation_id uuid references public.private_conversations(id) on delete set null,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint private_message_requests_not_self check (sender_id <> recipient_id)
);
create unique index private_message_requests_pending_pair
  on public.private_message_requests(sender_id, recipient_id) where status = 'pending';
create index private_message_requests_recipient_idx
  on public.private_message_requests(recipient_id, created_at desc) where status = 'pending';

create table public.private_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.private_conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint private_messages_body_length check (
    (deleted_at is null and char_length(btrim(coalesce(body, ''))) between 1 and 4000)
    or (deleted_at is not null and body is null)
  )
);
create index private_messages_conversation_idx
  on public.private_messages(conversation_id, created_at desc);

alter table public.private_conversations enable row level security;
alter table public.private_conversation_members enable row level security;
alter table public.private_message_requests enable row level security;
alter table public.private_messages enable row level security;
revoke all on public.private_conversations, public.private_conversation_members,
  public.private_message_requests, public.private_messages from anon, authenticated;
grant select on public.private_conversations, public.private_conversation_members,
  public.private_message_requests, public.private_messages to authenticated;

create function public.can_read_private_conversation(target_conversation_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1
    from public.private_conversation_members mine
    join public.private_conversation_members other
      on other.conversation_id = mine.conversation_id and other.user_id <> auth.uid()
    where mine.conversation_id = target_conversation_id and mine.user_id = auth.uid()
      and public.can_view_student(other.user_id)
      and not public.is_muted_by_viewer(other.user_id)
  );
$$;

create policy "read own private conversations" on public.private_conversations for select to authenticated
  using (exists(select 1 from public.private_conversation_members m
    where m.conversation_id = id and m.user_id = auth.uid()));
create policy "read own conversation membership" on public.private_conversation_members for select to authenticated
  using (user_id = auth.uid());
create policy "read own message requests" on public.private_message_requests for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());
create policy "read messages in visible conversations" on public.private_messages for select to authenticated
  using (public.can_read_private_conversation(conversation_id));

alter table public.notifications
  add column private_message_request_id uuid references public.private_message_requests(id) on delete cascade,
  add column private_conversation_id uuid references public.private_conversations(id) on delete cascade;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like', 'comment', 'follow', 'repost', 'follow_request', 'follow_accepted', 'message_request', 'message'));

create function public.send_private_message(target_conversation_id uuid, message_body text)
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
  select count(*) into recent_count
  from public.private_messages
  where sender_id = auth.uid() and created_at > now() - interval '1 hour';
  if recent_count >= 120 then raise exception 'Message limit reached. Please try again later.'; end if;
  insert into public.private_messages(conversation_id, sender_id, body)
  values (target_conversation_id, auth.uid(), btrim(message_body))
  returning id into new_message_id;
  update public.private_conversations set updated_at = now() where id = target_conversation_id;
  return new_message_id;
end;
$$;

create function public.request_private_message(target_user_id uuid, first_message text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  requester uuid := auth.uid();
  target_permission text;
  conversation_id uuid;
  request_id uuid;
  low_member uuid;
  high_member uuid;
  inbound_request public.private_message_requests%rowtype;
  recent_request_count integer;
begin
  if requester is null then raise exception 'Sign in to message a student.'; end if;
  if not public.can_participate() then raise exception 'This account cannot send messages right now.'; end if;
  if target_user_id is null or target_user_id = requester then raise exception 'Choose a different student.'; end if;
  if char_length(btrim(coalesce(first_message, ''))) not between 1 and 4000 then
    raise exception 'Write an opening message of 1–4,000 characters.';
  end if;
  if not public.can_view_student(target_user_id) or public.is_muted_by_viewer(target_user_id) then
    raise exception 'This student is not available for messages.';
  end if;

  low_member := least(requester, target_user_id);
  high_member := greatest(requester, target_user_id);
  select id into conversation_id from public.private_conversations
    where member_low = low_member and member_high = high_member;
  if conversation_id is not null then
    return jsonb_build_object(
      'conversation_id', conversation_id,
      'message_id', public.send_private_message(conversation_id, first_message),
      'requires_acceptance', false
    );
  end if;

  select coalesce(preferences.message_permission, 'everyone')
  into target_permission
  from (select 1) as singleton
  left join public.account_preferences preferences on preferences.user_id = target_user_id;
  if target_permission = 'none' then raise exception 'This student is not accepting message requests.'; end if;
  if target_permission = 'following' and not exists(
    select 1 from public.follows where follower_id = requester and following_id = target_user_id
  ) then
    raise exception 'Follow this student before sending a message request.';
  end if;

  select id into request_id from public.private_message_requests
    where sender_id = requester and recipient_id = target_user_id and status = 'pending';
  if request_id is not null then
    return jsonb_build_object('request_id', request_id, 'requires_acceptance', true, 'already_sent', true);
  end if;

  select * into inbound_request from public.private_message_requests
    where sender_id = target_user_id and recipient_id = requester and status = 'pending'
    for update;
  if inbound_request.id is not null then
    return jsonb_build_object('request_id', inbound_request.id, 'requires_acceptance', true, 'incoming', true);
  end if;

  select count(*) into recent_request_count from public.private_message_requests
    where sender_id = requester and created_at > now() - interval '1 hour';
  if recent_request_count >= 20 then raise exception 'Message request limit reached. Please try again later.'; end if;
  insert into public.private_message_requests(sender_id, recipient_id, first_message)
  values (requester, target_user_id, btrim(first_message))
  returning id into request_id;
  return jsonb_build_object('request_id', request_id, 'requires_acceptance', true, 'already_sent', false);
end;
$$;

create function public.respond_private_message_request(target_request_id uuid, accept_request boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  message_request public.private_message_requests%rowtype;
  low_member uuid;
  high_member uuid;
  new_conversation_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to respond to a message request.'; end if;
  select * into message_request from public.private_message_requests
    where id = target_request_id and recipient_id = auth.uid() and status = 'pending'
    for update;
  if message_request.id is null then raise exception 'This message request is no longer available.'; end if;

  if not accept_request then
    update public.private_message_requests set status = 'declined', responded_at = now()
      where id = target_request_id;
    update public.notifications set read = true
      where private_message_request_id = target_request_id and recipient_id = auth.uid();
    return null;
  end if;

  if not public.can_participate() or not public.can_view_student(message_request.sender_id)
    or public.is_muted_by_viewer(message_request.sender_id) then
    raise exception 'This student is no longer available for messages.';
  end if;
  low_member := least(message_request.sender_id, message_request.recipient_id);
  high_member := greatest(message_request.sender_id, message_request.recipient_id);
  insert into public.private_conversations(member_low, member_high)
    values (low_member, high_member)
    on conflict(member_low, member_high) do nothing;
  select id into new_conversation_id from public.private_conversations
    where member_low = low_member and member_high = high_member;
  insert into public.private_conversation_members(conversation_id, user_id)
    values (new_conversation_id, message_request.sender_id), (new_conversation_id, message_request.recipient_id)
    on conflict(conversation_id, user_id) do nothing;
  insert into public.private_messages(conversation_id, sender_id, body)
    values (new_conversation_id, message_request.sender_id, message_request.first_message);
  update public.private_conversation_members set last_read_at = now()
    where conversation_id = new_conversation_id and user_id = auth.uid();
  update public.private_message_requests
    set status = 'accepted', conversation_id = new_conversation_id, responded_at = now()
    where id = target_request_id;
  update public.notifications set read = true
    where private_message_request_id = target_request_id and recipient_id = auth.uid();
  return new_conversation_id;
end;
$$;

create function public.mark_private_conversation_read(target_conversation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.private_conversation_members set last_read_at = now()
  where conversation_id = target_conversation_id and user_id = auth.uid();
  if not found then raise exception 'This conversation is not available.'; end if;
end;
$$;

create function public.delete_private_message(target_message_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.private_messages set body = null, deleted_at = now()
  where id = target_message_id and sender_id = auth.uid() and deleted_at is null
    and exists(select 1 from public.private_conversation_members
      where conversation_id = private_messages.conversation_id and user_id = auth.uid());
  if not found then raise exception 'This message can no longer be deleted.'; end if;
end;
$$;

create function public.list_private_conversations()
returns table(
  conversation_id uuid,
  other_user_id uuid,
  other_username text,
  other_display_name text,
  other_avatar_seed text,
  updated_at timestamptz,
  last_message_body text,
  last_message_at timestamptz,
  last_message_sender_id uuid,
  unread_count bigint
)
language sql stable security definer set search_path = '' as $$
  select
    c.id,
    other.user_id,
    p.username,
    p.display_name,
    p.avatar_seed,
    c.updated_at,
    latest.body,
    latest.created_at,
    latest.sender_id,
    (select count(*) from public.private_messages unread
      where unread.conversation_id = c.id
        and unread.sender_id = other.user_id
        and unread.created_at > mine.last_read_at
        and unread.deleted_at is null)::bigint
  from public.private_conversations c
  join public.private_conversation_members mine
    on mine.conversation_id = c.id and mine.user_id = auth.uid()
  join public.private_conversation_members other
    on other.conversation_id = c.id and other.user_id <> auth.uid()
  join public.profiles p on p.id = other.user_id
  left join lateral (
    select message.body, message.created_at, message.sender_id
    from public.private_messages message
    where message.conversation_id = c.id
    order by message.created_at desc limit 1
  ) latest on true
  where public.can_view_student(other.user_id)
    and not public.is_muted_by_viewer(other.user_id)
  order by c.updated_at desc;
$$;

create function public.notify_private_message_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recipient uuid; notification_kind text; request_id uuid; message_conversation_id uuid;
begin
  if tg_table_name = 'private_message_requests' then
    recipient := new.recipient_id;
    notification_kind := 'message_request';
    request_id := new.id;
  else
    select user_id into recipient from public.private_conversation_members
      where conversation_id = new.conversation_id and user_id <> new.sender_id;
    notification_kind := 'message';
    message_conversation_id := new.conversation_id;
  end if;
  if recipient is not null and recipient <> auth.uid()
    and coalesce((select notify_messages from public.account_preferences where user_id = recipient), true) then
    insert into public.notifications(recipient_id, actor_id, kind, private_message_request_id, private_conversation_id)
      values (recipient, case when tg_table_name = 'private_message_requests' then new.sender_id else new.sender_id end,
        notification_kind, request_id, message_conversation_id);
  end if;
  return new;
end;
$$;
create trigger private_message_request_notification after insert on public.private_message_requests
  for each row execute function public.notify_private_message_activity();
create trigger private_message_notification after insert on public.private_messages
  for each row execute function public.notify_private_message_activity();

revoke all on function public.send_private_message(uuid, text),
  public.request_private_message(uuid, text),
  public.respond_private_message_request(uuid, boolean),
  public.mark_private_conversation_read(uuid),
  public.delete_private_message(uuid),
  public.list_private_conversations()
  from public, anon, authenticated;
revoke all on function public.can_read_private_conversation(uuid) from public, anon, authenticated;
grant execute on function public.can_read_private_conversation(uuid) to authenticated;
grant execute on function public.send_private_message(uuid, text),
  public.request_private_message(uuid, text),
  public.respond_private_message_request(uuid, boolean),
  public.mark_private_conversation_read(uuid),
  public.delete_private_message(uuid),
  public.list_private_conversations() to authenticated;

notify pgrst, 'reload schema';
commit;
