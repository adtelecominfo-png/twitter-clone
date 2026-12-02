\echo 'Checking private message media ownership and access'
select conversation_id as media_test_conversation_id
from public.private_conversation_members
where user_id = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5'
limit 1 \gset
set app.media_test_conversation_id = :'media_test_conversation_id';

set role authenticated;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';

insert into storage.objects(bucket_id, name, metadata) values
  ('private-message-media', current_setting('app.media_test_conversation_id') || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/photo.png', '{"size": 1024, "mimetype": "image/png"}'::jsonb),
  ('private-message-media', current_setting('app.media_test_conversation_id') || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/clip.mp4', '{"size": 2048, "mimetype": "video/mp4"}'::jsonb),
  ('private-message-media', current_setting('app.media_test_conversation_id') || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/voice.webm', '{"size": 4096, "mimetype": "audio/webm"}'::jsonb);

select public.send_private_message_with_attachment(
  current_setting('app.media_test_conversation_id')::uuid,
  'Campus photo',
  current_setting('app.media_test_conversation_id') || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/photo.png',
  'photo'
) as photo_message_id \gset
set app.media_test_photo_message_id = :'photo_message_id';

select public.send_private_message_with_attachment(
  current_setting('app.media_test_conversation_id')::uuid,
  null,
  current_setting('app.media_test_conversation_id') || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/clip.mp4',
  'video'
) as video_message_id \gset
set app.media_test_video_message_id = :'video_message_id';

select public.send_private_message_with_attachment(
  current_setting('app.media_test_conversation_id')::uuid,
  null,
  current_setting('app.media_test_conversation_id') || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/voice.webm',
  'voice'
) as voice_message_id \gset
set app.media_test_voice_message_id = :'voice_message_id';

do $$
begin
  if not exists(select 1 from public.private_messages
      where id = current_setting('app.media_test_photo_message_id')::uuid
        and body = 'Campus photo' and attachment_kind = 'photo') then
    raise exception 'A private photo did not keep its caption and attachment type';
  end if;
  if not exists(select 1 from public.private_messages
      where id = current_setting('app.media_test_video_message_id')::uuid
        and body is null and attachment_kind = 'video') then
    raise exception 'A video-only message could not be sent';
  end if;
  if not exists(select 1 from public.private_messages
      where id = current_setting('app.media_test_voice_message_id')::uuid
        and body is null and attachment_kind = 'voice') then
    raise exception 'A voice-only message could not be sent';
  end if;
  if (select last_message_body from public.list_private_conversations()
      where conversation_id = current_setting('app.media_test_conversation_id')::uuid) <> 'Voice note' then
    raise exception 'The conversation list did not summarize its last voice message';
  end if;
end $$;

set request.jwt.claim.sub = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6';
do $$
declare denied boolean := false;
begin
  if exists(select 1 from storage.objects
      where bucket_id = 'private-message-media'
        and name like current_setting('app.media_test_conversation_id') || '/%') then
    raise exception 'An outsider could read private message storage objects';
  end if;
  begin
    insert into storage.objects(bucket_id, name) values (
      'private-message-media',
      current_setting('app.media_test_conversation_id')
        || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/outsider.png'
    );
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'An outsider uploaded media to a private conversation'; end if;
  denied := false;
  begin
    perform public.send_private_message_with_attachment(
      current_setting('app.media_test_conversation_id')::uuid,
      null,
      current_setting('app.media_test_conversation_id') || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/photo.png',
      'photo'
    );
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'An outsider sent an attachment into another conversation'; end if;
end $$;

set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
select public.create_private_message_report(
  current_setting('app.media_test_voice_message_id')::uuid,
  'This voice note needs a safety review.'
);
do $$
begin
  if not exists(select 1 from public.reports
      where message_id = current_setting('app.media_test_voice_message_id')::uuid
        and message_snapshot = '[Voice note attachment]') then
    raise exception 'A voice-only report did not preserve attachment evidence';
  end if;
end $$;

set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select public.delete_private_message(current_setting('app.media_test_voice_message_id')::uuid);
do $$
declare
  media_path text := current_setting('app.media_test_conversation_id')
    || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/voice.webm';
  removed_count integer;
  member_can_see boolean;
  object_can_see boolean;
begin
  select exists(select 1 from public.private_conversation_members
    where conversation_id = current_setting('app.media_test_conversation_id')::uuid
      and user_id = auth.uid()) into member_can_see;
  select exists(select 1 from storage.objects
    where bucket_id = 'private-message-media' and name = media_path) into object_can_see;
  delete from storage.objects
  where bucket_id = 'private-message-media' and name = media_path;
  get diagnostics removed_count = row_count;
  if removed_count <> 1 then
    raise exception 'The sender could not remove their private attachment (path folders: %, user: %, membership: %, object: %).',
      storage.foldername(media_path), auth.uid(), member_can_see, object_can_see;
  end if;
end $$;
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
do $$
begin
  if not exists(select 1 from public.private_messages
      where id = current_setting('app.media_test_voice_message_id')::uuid
        and body is null and attachment_path is null and attachment_kind is null and deleted_at is not null) then
    raise exception 'Deleting a media message left the attachment link visible';
  end if;
  if exists(select 1 from storage.objects
      where bucket_id = 'private-message-media'
        and name = current_setting('app.media_test_conversation_id')
          || '/c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/voice.webm') then
    raise exception 'The sender could not remove their deleted attachment';
  end if;
  if not exists(select 1 from public.reports
      where message_id = current_setting('app.media_test_voice_message_id')::uuid
        and message_snapshot = '[Voice note attachment]') then
    raise exception 'Deleting a message removed its private report evidence';
  end if;
end $$;

reset role;
\echo 'Private message photo, video, voice, and ownership assertions passed'
