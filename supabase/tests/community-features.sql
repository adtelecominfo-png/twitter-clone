\echo 'Checking community creation, membership, targeted posts and moderator rules'
begin;
insert into auth.users(id, raw_user_meta_data) values
('a4a4a4a4-a4a4-44a4-84a4-a4a4a4a4a4a4', '{"school":"Circle test campus"}'),
('b5b5b5b5-b5b5-45b5-85b5-b5b5b5b5b5b5', '{"school":"Circle test campus"}'),
('c6c6c6c6-c6c6-46c6-86c6-c6c6c6c6c6c6', '{"school":"Circle test campus"}');

set role authenticated;
set request.jwt.claim.sub = 'a4a4a4a4-a4a4-44a4-84a4-a4a4a4a4a4a4';
select public.create_community('Late-night study lounge','late-night-study','A quiet place to study together.','Be kind. Keep private details private.') as community_id \gset
set app.test_community_id = :'community_id';
do $$
begin
  if not public.is_community_moderator(current_setting('app.test_community_id')::uuid) then
    raise exception 'The community creator was not made a moderator';
  end if;
  if (select rules from public.communities where id=current_setting('app.test_community_id')::uuid)
    <> 'Be kind. Keep private details private.' then
    raise exception 'Community rules were not saved';
  end if;
end $$;
insert into public.posts(author_id,body,community_id)
values(auth.uid(),'A post in the study lounge.',current_setting('app.test_community_id')::uuid)
returning id as post_id \gset

set request.jwt.claim.sub = 'b5b5b5b5-b5b5-45b5-85b5-b5b5b5b5b5b5';
do $$
begin
  begin
    insert into public.posts(author_id,body,community_id)
      values(auth.uid(),'Must join first.',current_setting('app.test_community_id')::uuid);
    raise exception 'A non-member posted in a community';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_community_poll_post(current_setting('app.test_community_id')::uuid,
      'Pick a study time?',array['Morning','Evening'],24,null);
    raise exception 'A non-member created a community poll';
  exception when raise_exception then
    if sqlerrm = 'A non-member created a community poll' then raise; end if;
  end;
end $$;
insert into public.community_members(community_id,user_id)
  values(current_setting('app.test_community_id')::uuid,auth.uid());
insert into public.posts(author_id,body,community_id)
  values(auth.uid(),'A member post.',current_setting('app.test_community_id')::uuid);
select public.create_community_poll_post(current_setting('app.test_community_id')::uuid,
  'Pick a study time?',array['Morning','Evening'],24,null) as poll_post_id \gset
set app.test_poll_post_id = :'poll_post_id';
do $$
begin
  if not exists(select 1 from public.posts where id=current_setting('app.test_poll_post_id')::uuid
    and community_id=current_setting('app.test_community_id')::uuid) then
    raise exception 'A poll was not attached to its community';
  end if;
end $$;

set request.jwt.claim.sub = 'c6c6c6c6-c6c6-46c6-86c6-c6c6c6c6c6c6';
do $$
begin
  if not exists(select 1 from public.communities where id=current_setting('app.test_community_id')::uuid) then
    raise exception 'Public community discovery did not work';
  end if;
  if not exists(select 1 from public.posts where community_id=current_setting('app.test_community_id')::uuid) then
    raise exception 'Public community posts were not readable';
  end if;
end $$;
reset role;
rollback;
