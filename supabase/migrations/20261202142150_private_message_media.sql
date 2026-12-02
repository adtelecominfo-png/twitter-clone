-- Private media for accepted direct-message conversations.
begin;

alter table public.private_messages
  add column attachment_path text,
  add column attachment_kind text;

alter table public.private_messages
  drop constraint private_messages_body_length,
  add constraint private_messages_attachment_kind check (
    (attachment_path is null and attachment_kind is null)
    or (attachment_path is not null and attachment_kind in ('photo', 'video', 'voice'))
  ),
  add constraint private_messages_body_attachment_length check (
    (
      deleted_at is null
      and (
        (body is not null and char_length(btrim(body)) between 1 and 4000)
        or (body is null and attachment_path is not null)
      )
    )
    or (
      deleted_at is not null and body is null
      and attachment_path is null and attachment_kind is null
    )
  );

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'private-message-media',
  'private-message-media',
  false,
  52428800,
  array[
    'image/jpeg','image/png','image/webp','image/gif',
    'video/mp4','video/webm','audio/webm','audio/mp4','audio/ogg'
  ]
)
on conflict (id) do nothing;

do $$
begin
  if exists (
    select 1 from storage.buckets
    where id = 'private-message-media' and public
  ) then
    raise exception 'The private-message-media bucket must remain private.';
  end if;
end;
$$;

update storage.buckets bucket
set file_size_limit = greatest(coalesce(bucket.file_size_limit, 0), 52428800),
    allowed_mime_types = array(
      select distinct mime
      from unnest(
        coalesce(bucket.allowed_mime_types, array[]::text[])
        || array[
          'image/jpeg','image/png','image/webp','image/gif',
          'video/mp4','video/webm','audio/webm','audio/mp4','audio/ogg'
        ]
      ) as mime
    )
where bucket.id = 'private-message-media';

create policy "upload private message media as conversation member"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'private-message-media'
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.can_participate()
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then public.can_read_private_conversation(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

create policy "read media attached to visible private messages"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'private-message-media'
    and (
      exists (
        select 1
        from public.private_messages message
        where message.attachment_path = storage.objects.name
          and message.attachment_kind in ('photo', 'video', 'voice')
          and message.deleted_at is null
          and message.moderation_status = 'visible'
          and public.can_read_private_conversation(message.conversation_id)
      )
      or (
        (storage.foldername(name))[2] = auth.uid()::text
        and case
          when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
          then exists (
            select 1 from public.private_conversation_members member
            where member.conversation_id = ((storage.foldername(name))[1])::uuid
              and member.user_id = auth.uid()
          )
          else false
        end
      )
    )
  );

create policy "delete own private message media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'private-message-media'
    and (storage.foldername(name))[2] = auth.uid()::text
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then exists (
        select 1 from public.private_conversation_members member
        where member.conversation_id = ((storage.foldername(name))[1])::uuid
          and member.user_id = auth.uid()
      )
      else false
    end
  );

create function public.send_private_message_with_attachment(
  target_conversation_id uuid,
  message_body text,
  target_attachment_path text,
  target_attachment_kind text,
  target_reply_id uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_message_id uuid;
  other_user uuid;
  recent_count integer;
  body_text text := nullif(btrim(coalesce(message_body, '')), '');
  media_extension text;
  media_size bigint;
  media_mime text;
begin
  if auth.uid() is null then raise exception 'Sign in to send a message.'; end if;
  if not public.can_participate() then raise exception 'This account cannot send messages right now.'; end if;
  if body_text is not null and char_length(body_text) > 4000 then
    raise exception 'Keep messages under 4,000 characters.';
  end if;
  if body_text is null and target_attachment_path is null then
    raise exception 'Write a message or attach media.';
  end if;
  if target_attachment_path is null then
    raise exception 'Choose a private attachment.';
  end if;
  if target_attachment_kind is null or target_attachment_kind not in ('photo', 'video', 'voice') then
    raise exception 'Choose a supported private attachment.';
  end if;

  select other.user_id into other_user
  from public.private_conversation_members mine
  join public.private_conversation_members other
    on other.conversation_id = mine.conversation_id and other.user_id <> auth.uid()
  where mine.conversation_id = target_conversation_id and mine.user_id = auth.uid();
  if other_user is null or not public.can_view_student(other_user) or public.is_muted_by_viewer(other_user) then
    raise exception 'This conversation is not available.';
  end if;

  if target_reply_id is not null and not exists (
    select 1 from public.private_messages parent
    where parent.id = target_reply_id
      and parent.conversation_id = target_conversation_id
      and parent.deleted_at is null
      and parent.moderation_status = 'visible'
  ) then
    raise exception 'Choose a visible message in this conversation to reply to.';
  end if;

  if target_attachment_path is not null then
    if array_length(storage.foldername(target_attachment_path), 1) <> 2
      or (storage.foldername(target_attachment_path))[1] <> target_conversation_id::text
      or (storage.foldername(target_attachment_path))[2] <> auth.uid()::text
      or position('/' in split_part(target_attachment_path, '/', 3)) > 0
    then
      raise exception 'This private attachment path is not valid.';
    end if;
    media_extension := lower(split_part(target_attachment_path, '.', array_length(string_to_array(target_attachment_path, '.'), 1)));
    if not (
      (target_attachment_kind = 'photo' and media_extension in ('jpg', 'jpeg', 'png', 'webp', 'gif'))
      or (target_attachment_kind = 'video' and media_extension in ('mp4', 'webm'))
      or (target_attachment_kind = 'voice' and media_extension in ('webm', 'm4a', 'ogg'))
    ) then
      raise exception 'The attachment type does not match its file.';
    end if;
    if not exists (
      select 1 from storage.objects object
      where object.bucket_id = 'private-message-media'
        and object.name = target_attachment_path
    ) then
      raise exception 'Upload the attachment before sending it.';
    end if;
    select nullif(object.metadata->>'size', '')::bigint, lower(coalesce(object.metadata->>'mimetype', ''))
      into media_size, media_mime
    from storage.objects object
    where object.bucket_id = 'private-message-media'
      and object.name = target_attachment_path;
    if not (
      (target_attachment_kind = 'photo' and media_mime in ('image/jpeg', 'image/png', 'image/webp', 'image/gif'))
      or (target_attachment_kind = 'video' and media_mime in ('video/mp4', 'video/webm'))
      or (target_attachment_kind = 'voice' and media_mime in ('audio/webm', 'audio/mp4', 'audio/ogg'))
    ) then
      raise exception 'The uploaded file type does not match the attachment.';
    end if;
    if media_size is null or media_size <= 0
      or (target_attachment_kind = 'photo' and media_size > 5242880)
      or (target_attachment_kind = 'voice' and media_size > 10485760)
      or (target_attachment_kind = 'video' and media_size > 52428800)
    then
      raise exception 'This private attachment exceeds its file-size limit.';
    end if;
    if exists (
      select 1 from public.private_messages message
      where message.attachment_path = target_attachment_path
    ) then
      raise exception 'This attachment has already been sent.';
    end if;
  end if;

  select count(*) into recent_count
  from public.private_messages
  where sender_id = auth.uid() and created_at > now() - interval '1 hour';
  if recent_count >= 120 then raise exception 'Message limit reached. Please try again later.'; end if;

  insert into public.private_messages(
    conversation_id, sender_id, body, reply_to_id, attachment_path, attachment_kind
  )
  values (
    target_conversation_id, auth.uid(), body_text, target_reply_id,
    target_attachment_path, target_attachment_kind
  )
  returning id into new_message_id;
  update public.private_conversations set updated_at = now() where id = target_conversation_id;
  return new_message_id;
end;
$$;

create or replace function public.delete_private_message(target_message_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.private_message_reactions
    where message_id = target_message_id and user_id = auth.uid();
  update public.private_messages
  set body = null, attachment_path = null, attachment_kind = null, deleted_at = now()
  where id = target_message_id and sender_id = auth.uid() and deleted_at is null
    and exists(select 1 from public.private_conversation_members
      where conversation_id = private_messages.conversation_id and user_id = auth.uid());
  if not found then raise exception 'This message can no longer be deleted.'; end if;
  delete from public.private_message_reactions where message_id = target_message_id;
end;
$$;

create or replace function public.list_private_conversations()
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
    coalesce(latest.body, case latest.attachment_kind
      when 'photo' then 'Photo'
      when 'video' then 'Video'
      when 'voice' then 'Voice note'
      else null
    end),
    latest.created_at,
    latest.sender_id,
    (select count(*) from public.private_messages unread
      where unread.conversation_id = c.id
        and unread.sender_id = other.user_id
        and unread.created_at > mine.last_read_at
        and unread.deleted_at is null
        and unread.moderation_status = 'visible')::bigint
  from public.private_conversations c
  join public.private_conversation_members mine
    on mine.conversation_id = c.id and mine.user_id = auth.uid()
  join public.private_conversation_members other
    on other.conversation_id = c.id and other.user_id <> auth.uid()
  join public.profiles p on p.id = other.user_id
  left join lateral (
    select message.body, message.attachment_kind, message.created_at, message.sender_id
    from public.private_messages message
    where message.conversation_id = c.id
      and message.deleted_at is null
      and message.moderation_status = 'visible'
    order by message.created_at desc limit 1
  ) latest on true
  where public.can_view_student(other.user_id)
    and not public.is_muted_by_viewer(other.user_id)
  order by c.updated_at desc;
$$;

create or replace function public.create_private_message_report(target_message_id uuid, report_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  reporter uuid := auth.uid();
  target_conversation_id uuid;
  message_author_id uuid;
  message_body text;
  attachment_kind_value text;
  report_snapshot text;
  report_id uuid;
  recent_count integer;
begin
  if reporter is null then raise exception 'Sign in to report a private message.'; end if;
  if char_length(btrim(coalesce(report_reason, ''))) not between 1 and 1000 then
    raise exception 'Explain the concern in 1–1,000 characters.';
  end if;
  select message.conversation_id, message.sender_id, message.body, message.attachment_kind
    into target_conversation_id, message_author_id, message_body, attachment_kind_value
  from public.private_messages message
  where message.id = target_message_id and message.deleted_at is null;
  if target_conversation_id is null then raise exception 'This message is no longer available.'; end if;
  if message_author_id = reporter then raise exception 'You cannot report your own message.'; end if;
  if not exists(select 1 from public.private_conversation_members
      where conversation_id = target_conversation_id and user_id = reporter) then
    raise exception 'Only conversation participants can report a message.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(reporter::text || ':message-reports', 0));
  select count(*) into recent_count from public.reports
    where reporter_id = reporter and created_at > now() - interval '1 hour';
  if recent_count >= 20 then raise exception 'Report limit reached. Please try again later.'; end if;
  report_snapshot := concat_ws(E'\n', nullif(message_body, ''), case attachment_kind_value
    when 'photo' then '[Photo attachment]'
    when 'video' then '[Video attachment]'
    when 'voice' then '[Voice note attachment]'
    else null
  end);
  insert into public.reports(message_id, message_snapshot, reporter_id, reason, target_type)
    values(target_message_id, report_snapshot, reporter, btrim(report_reason), 'message')
    returning id into report_id;
  return report_id;
exception when unique_violation then
  raise exception 'You have already reported this message.';
end;
$$;

revoke all on function public.send_private_message_with_attachment(uuid, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.send_private_message_with_attachment(uuid, text, text, text, uuid)
  to authenticated;
revoke all on function public.create_private_message_report(uuid, text) from public, anon, authenticated;
grant execute on function public.create_private_message_report(uuid, text) to authenticated;

commit;
