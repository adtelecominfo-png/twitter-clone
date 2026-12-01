\echo 'Checking private message requests, conversations and access'
insert into auth.users(id, raw_user_meta_data) values
('b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4', '{"school":"Message test campus"}'),
('c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5', '{"school":"Message test campus"}'),
('d6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6', '{"school":"Message test campus"}');

set role authenticated;
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
insert into public.account_preferences(user_id, message_permission)
values (auth.uid(), 'none');

set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
do $$
declare denied boolean := false;
begin
  begin
    perform public.request_private_message(
      'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
      'This request should be denied.'
    );
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'A student bypassed message permissions set to none'; end if;
end $$;

set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
update public.account_preferences set message_permission = 'everyone'
where user_id = auth.uid();

set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select (public.request_private_message(
  'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
  'Hello from an anonymous campus account.'
)->>'request_id') as request_id \gset
set app.test_message_request_id = :'request_id';
do $$
begin
  if (public.request_private_message(
      'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
      'This duplicate must not create another request.'
    )->>'already_sent')::boolean is distinct from true then
    raise exception 'A duplicate pending request created another request';
  end if;
  if exists(select 1 from public.private_messages) then
    raise exception 'The first message was exposed before the recipient accepted';
  end if;
  if exists(select 1 from public.private_conversations) then
    raise exception 'A conversation started before the message request was accepted';
  end if;
  if not exists(select 1 from public.private_message_requests
      where id = current_setting('app.test_message_request_id')::uuid and sender_id = auth.uid()) then
    raise exception 'The sender could not review their pending request';
  end if;
end $$;

set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
select conversation_id as accepted_conversation_id
from public.respond_private_message_request(current_setting('app.test_message_request_id')::uuid, true)
  as conversation_id \gset
set app.test_conversation_id = :'accepted_conversation_id';
do $$
begin
  if (select count(*) from public.private_messages
      where conversation_id = current_setting('app.test_conversation_id')::uuid
        and sender_id = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5'
        and body = 'Hello from an anonymous campus account.') <> 1 then
    raise exception 'Accepting the request did not deliver its opening message';
  end if;
  if (select status from public.private_message_requests
      where id = current_setting('app.test_message_request_id')::uuid) <> 'accepted' then
    raise exception 'The recipient decision was not saved';
  end if;
  if (select count(*) from public.notifications
      where recipient_id = auth.uid() and kind = 'message_request'
        and private_message_request_id = current_setting('app.test_message_request_id')::uuid) <> 1 then
    raise exception 'The recipient did not receive a message-request notification';
  end if;
  if (select unread_count from public.list_private_conversations()
      where conversation_id = current_setting('app.test_conversation_id')::uuid) <> 0 then
    raise exception 'Accepting a request left its already-read opening message unread';
  end if;
end $$;

set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
do $$
begin
  if (select count(*) from public.private_messages
      where conversation_id = current_setting('app.test_conversation_id')::uuid) <> 1 then
    raise exception 'A conversation member cannot read its messages';
  end if;
  if (select count(*) from public.private_message_requests
      where recipient_id = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6') <> 0 then
    raise exception 'A student could read another student''s private requests';
  end if;
  if exists(select 1 from public.private_messages
      where id = (select id from public.private_messages limit 1)
        and conversation_id <> current_setting('app.test_conversation_id')::uuid) then
    raise exception 'A student could access messages outside their conversation';
  end if;
end $$;

select public.send_private_message(
  current_setting('app.test_conversation_id')::uuid,
  'A second, private message.'
) as second_message_id \gset
set app.test_second_message_id = :'second_message_id';
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
select public.create_private_message_report(
  (select id from public.private_messages
    where conversation_id = current_setting('app.test_conversation_id')::uuid
      and body = 'Hello from an anonymous campus account.'),
  'The other student shared a harmful message.'
) as message_report_id \gset
set app.test_message_report_id = :'message_report_id';
select message_id as reported_message_id from public.reports
where id = current_setting('app.test_message_report_id')::uuid \gset
set app.test_reported_message_id = :'reported_message_id';
do $$
declare denied boolean := false;
begin
  if not exists(select 1 from public.reports
      where id = current_setting('app.test_message_report_id')::uuid
        and target_type = 'message'
        and message_snapshot = 'Hello from an anonymous campus account.') then
    raise exception 'The message report did not retain its private evidence';
  end if;
  begin
    perform public.create_private_message_report(
      (select id from public.private_messages
        where conversation_id = current_setting('app.test_conversation_id')::uuid
          and body = 'Hello from an anonymous campus account.'),
      'Duplicate report.'
    );
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'A duplicate private-message report was accepted'; end if;
end $$;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
do $$
declare denied boolean := false;
begin
  if exists(select 1 from public.reports where id = current_setting('app.test_message_report_id')::uuid) then
    raise exception 'The message author could read another student''s private report';
  end if;
  begin
    perform public.create_private_message_report(
      (select id from public.private_messages
        where conversation_id = current_setting('app.test_conversation_id')::uuid
          and body = 'Hello from an anonymous campus account.'),
      'The sender cannot report another student''s conversation.'
    );
    raise exception 'A student unexpectedly reported their own message';
  exception when raise_exception then
    if sqlerrm = 'A student unexpectedly reported their own message' then raise; end if;
  end;
end $$;
set request.jwt.claim.sub = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6';
do $$
declare denied boolean := false;
begin
  begin
    perform public.create_private_message_report(
      (select id from public.private_messages
        where conversation_id = current_setting('app.test_conversation_id')::uuid
        limit 1),
      'An outsider cannot report a private message.'
    );
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'A non-member reported a private conversation message'; end if;
end $$;
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
select public.toggle_private_message_reaction(
  current_setting('app.test_second_message_id')::uuid, '💛'
);
do $$
begin
  if (select unread_count from public.list_private_conversations()
      where conversation_id = current_setting('app.test_conversation_id')::uuid) <> 1 then
    raise exception 'A new message did not increase the recipient unread count';
  end if;
  if (select count(*) from public.notifications
      where recipient_id = auth.uid() and kind = 'message'
        and private_conversation_id = current_setting('app.test_conversation_id')::uuid) <> 1 then
    raise exception 'The recipient did not receive a new-message notification';
  end if;
  begin
    perform public.delete_private_message(current_setting('app.test_second_message_id')::uuid);
    raise exception 'A recipient deleted another student''s message';
  exception when raise_exception then
    if sqlerrm = 'A recipient deleted another student''s message' then raise; end if;
  end;
end $$;
select public.mark_private_conversation_read(current_setting('app.test_conversation_id')::uuid);
do $$
begin
  if (select unread_count from public.list_private_conversations()
      where conversation_id = current_setting('app.test_conversation_id')::uuid) <> 0 then
    raise exception 'Marking a conversation read did not update unread state';
  end if;
  if not exists(select 1 from public.list_private_message_reactions(
        array[current_setting('app.test_second_message_id')::uuid])
      where message_id = current_setting('app.test_second_message_id')::uuid
        and emoji = '💛' and reaction_count = 1 and viewer_reacted) then
    raise exception 'A participant could not read aggregate message reactions';
  end if;
end $$;

select public.send_private_message_reply(
  current_setting('app.test_conversation_id')::uuid,
  'A reply tied to the earlier message.',
  current_setting('app.test_second_message_id')::uuid
) as reply_message_id \gset
set app.test_reply_message_id = :'reply_message_id';
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
do $$
begin
  if not exists(select 1 from public.private_messages
      where id = current_setting('app.test_reply_message_id')::uuid
        and reply_to_id = current_setting('app.test_second_message_id')::uuid) then
    raise exception 'The private reply did not retain its parent message';
  end if;
  if not exists(select 1 from public.list_private_message_reactions(
        array[current_setting('app.test_second_message_id')::uuid])
      where emoji = '💛' and reaction_count = 1 and not viewer_reacted) then
    raise exception 'The other participant did not see aggregate reaction state';
  end if;
end $$;
select public.create_private_message_report(
  current_setting('app.test_reply_message_id')::uuid,
  'A reply for the private-message moderation test.'
);
select public.toggle_private_message_reaction(
  current_setting('app.test_reply_message_id')::uuid, '😂'
);
set request.jwt.claim.sub = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6';
do $$
declare denied boolean := false;
begin
  if (select count(*) from public.list_private_message_reactions(
      array[current_setting('app.test_second_message_id')::uuid])) <> 0 then
    raise exception 'A non-member could inspect private message reactions';
  end if;
  begin
    perform public.toggle_private_message_reaction(
      current_setting('app.test_second_message_id')::uuid, '👀'
    );
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'A non-member reacted to a private message'; end if;
end $$;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select public.delete_private_message(current_setting('app.test_second_message_id')::uuid);
do $$
begin
  if not exists(select 1 from public.private_messages
      where id = current_setting('app.test_second_message_id')::uuid
        and body is null and deleted_at is not null) then
    raise exception 'Deleting a message did not hide its content for both members';
  end if;
  if exists(select 1 from public.list_private_message_reactions(
      array[current_setting('app.test_second_message_id')::uuid])) then
    raise exception 'Deleting a message left its reactions behind';
  end if;
  if not exists(select 1 from public.private_messages reply
      join public.private_messages parent on parent.id = reply.reply_to_id
      where reply.id = current_setting('app.test_reply_message_id')::uuid
        and parent.deleted_at is not null and parent.body is null) then
    raise exception 'A reply did not preserve a safe deleted-message reference';
  end if;
end $$;

set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
update public.account_preferences set message_permission = 'following'
where user_id = auth.uid();
set request.jwt.claim.sub = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6';
do $$
declare denied boolean := false;
begin
  begin
    perform public.request_private_message(
      'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
      'Follow first.'
    );
  exception when raise_exception then denied := true;
  end;
  if not denied then raise exception 'A student bypassed follow-only message permissions'; end if;
end $$;
insert into public.follows(follower_id, following_id)
values (auth.uid(), 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4');
select (public.request_private_message(
  'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
  'Now I can request a conversation.'
)->>'request_id') as declined_request_id \gset
set app.test_declined_request_id = :'declined_request_id';
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
select public.respond_private_message_request(current_setting('app.test_declined_request_id')::uuid, false);
do $$
begin
  if (select status from public.private_message_requests
      where id = current_setting('app.test_declined_request_id')::uuid) <> 'declined' then
    raise exception 'Declining a request did not save the decision';
  end if;
end $$;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select public.delete_private_message(current_setting('app.test_reported_message_id')::uuid);
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
do $$
begin
  if not exists(select 1 from public.reports
      where id = current_setting('app.test_message_report_id')::uuid
        and message_snapshot = 'Hello from an anonymous campus account.'
        and message_id = current_setting('app.test_reported_message_id')::uuid) then
    raise exception 'A sender deletion removed the private moderation evidence';
  end if;
end $$;
reset role;
\echo 'Private message request and ownership assertions passed'
