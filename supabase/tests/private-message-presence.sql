\echo 'Checking private-chat presence privacy and delivery receipts'
select conversation_id as presence_test_conversation_id
from public.private_conversation_members
where user_id = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5'
limit 1 \gset
set app.presence_test_conversation_id = :'presence_test_conversation_id';

insert into public.account_preferences(user_id, show_activity_status)
values
  ('c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5', true),
  ('b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4', true)
on conflict (user_id) do update set show_activity_status = excluded.show_activity_status;

insert into realtime.messages(topic, extension, payload) values
  ('runsecrets:presence:' || current_setting('app.presence_test_conversation_id'), 'presence', '{"username":"anon-one"}'),
  ('runsecrets:typing:' || current_setting('app.presence_test_conversation_id'), 'broadcast', '{"username":"anon-one","typing":true}');

set role authenticated;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select set_config('realtime.topic', 'runsecrets:presence:' || current_setting('app.presence_test_conversation_id'), false);
select count(*) as visible_presence_rows from realtime.messages where topic = realtime.topic();
do $$
begin
  if (select count(*) from realtime.messages where topic = realtime.topic()) <> 1 then
    raise exception 'A participant with activity sharing enabled could not read private presence';
  end if;
  insert into realtime.messages(topic, extension, payload)
    values (realtime.topic(), 'presence', '{"username":"anon-one"}');
end $$;

select set_config('realtime.topic', 'runsecrets:typing:' || current_setting('app.presence_test_conversation_id'), false);
do $$
begin
  if (select count(*) from realtime.messages where topic = realtime.topic() and extension = 'broadcast') <> 1 then
    raise exception 'A conversation participant could not read a typing broadcast';
  end if;
  insert into realtime.messages(topic, extension, payload)
    values (realtime.topic(), 'broadcast', '{"username":"anon-one","typing":true}');
end $$;
reset role;

update public.account_preferences
set show_activity_status = false
where user_id = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
set role authenticated;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select set_config('realtime.topic', 'runsecrets:presence:' || current_setting('app.presence_test_conversation_id'), false);
do $$
declare denied boolean := false;
begin
  if exists(select 1 from realtime.messages where topic = realtime.topic()) then
    raise exception 'A student who hid their status could still read private presence';
  end if;
  begin
    insert into realtime.messages(topic, extension, payload)
      values (realtime.topic(), 'presence', '{"username":"anon-one"}');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'A student who hid their status could publish presence'; end if;
end $$;

select set_config('realtime.topic', 'runsecrets:typing:' || current_setting('app.presence_test_conversation_id'), false);
do $$
begin
  if not exists(select 1 from realtime.messages where topic = realtime.topic() and extension = 'broadcast') then
    raise exception 'Hiding presence incorrectly disabled private typing indicators';
  end if;
  insert into realtime.messages(topic, extension, payload)
    values (realtime.topic(), 'broadcast', '{"username":"anon-one","typing":false}');
end $$;

reset role;
update public.account_preferences set show_activity_status = true
where user_id = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
update public.account_preferences set show_activity_status = false
where user_id = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
set role authenticated;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select set_config('realtime.topic', 'runsecrets:presence:' || current_setting('app.presence_test_conversation_id'), false);
do $$
begin
  if exists(select 1 from realtime.messages where topic = realtime.topic()) then
    raise exception 'A student could read online activity from a partner who hid their status';
  end if;
end $$;

set request.jwt.claim.sub = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6';
select set_config('realtime.topic', 'runsecrets:typing:' || current_setting('app.presence_test_conversation_id'), false);
do $$
declare denied boolean := false;
begin
  if exists(select 1 from realtime.messages where topic = realtime.topic() and extension = 'broadcast') then
    raise exception 'An outsider could read private typing activity';
  end if;
  begin
    insert into realtime.messages(topic, extension, payload)
      values (realtime.topic(), 'broadcast', '{"username":"outsider","typing":true}');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'An outsider published a private typing event'; end if;
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
select public.mark_private_conversation_read(current_setting('app.presence_test_conversation_id')::uuid);
select public.send_private_message(
  current_setting('app.presence_test_conversation_id')::uuid,
  'Delivery receipt test'
);
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
select public.mark_private_conversation_read(current_setting('app.presence_test_conversation_id')::uuid);
reset role;

do $$
begin
  if exists(select 1 from public.private_messages
      where conversation_id = current_setting('app.presence_test_conversation_id')::uuid
        and sender_id = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4'
        and deleted_at is null and delivered_at is null) then
    raise exception 'Opening a conversation did not mark incoming messages delivered';
  end if;
end $$;

reset role;
\echo 'Private-chat presence, typing privacy, and delivery receipt assertions passed'
