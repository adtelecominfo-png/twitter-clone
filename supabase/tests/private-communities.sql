\echo 'Checking private community discovery, requests, content, polls and media access'
begin;
insert into auth.users(id, raw_user_meta_data) values
('d7d7d7d7-d7d7-47d7-87d7-d7d7d7d7d7d7', '{"school":"Private circle test"}'),
('e8e8e8e8-e8e8-48e8-88e8-e8e8e8e8e8e8', '{"school":"Private circle test"}'),
('f9f9f9f9-f9f9-49f9-89f9-f9f9f9f9f9f9', '{"school":"Private circle test"}');

set role authenticated;
set request.jwt.claim.sub = 'd7d7d7d7-d7d7-47d7-87d7-d7d7d7d7d7d7';
select public.create_community_with_visibility(
  'Private Study Room','private-study-room','Study without the whole campus watching.',
  'Keep screenshots and personal details out.','private'
) as community_id \gset
set app.private_community_id = :'community_id';
insert into storage.objects(bucket_id,name,metadata)
values('private-community-media',
  current_setting('app.private_community_id')||'/'||auth.uid()||'/community-video.mp4',
  '{"mimetype":"video/mp4","size":1024}'::jsonb);
insert into public.posts(author_id,body,community_id,media_path,media_type)
values(auth.uid(),'A protected community video.',
  current_setting('app.private_community_id')::uuid,
  current_setting('app.private_community_id')||'/'||auth.uid()||'/community-video.mp4',
  'video')
returning id as private_video_post_id \gset
set app.private_video_post_id = :'private_video_post_id';
insert into public.posts(author_id,body,community_id)
values (auth.uid(),'Private planning note.',current_setting('app.private_community_id')::uuid)
returning id as private_post_id \gset
set app.private_post_id = :'private_post_id';
select public.create_community_poll_post(
  current_setting('app.private_community_id')::uuid,
  'When should we meet?',array['Morning','Evening'],24,null
) as private_poll_id \gset
set app.private_poll_id = :'private_poll_id';

set request.jwt.claim.sub = 'e8e8e8e8-e8e8-48e8-88e8-e8e8e8e8e8e8';
do $$
declare listing record;
begin
  select * into listing from public.list_communities()
    where id=current_setting('app.private_community_id')::uuid;
  if listing.id is null or listing.visibility <> 'private'
    or listing.member_count is not null or listing.rules <> ''
    or listing.is_member or listing.request_pending then
    raise exception 'Private discovery exposed member-only details before joining';
  end if;
  if exists(select 1 from public.posts
    where id=current_setting('app.private_post_id')::uuid) then
    raise exception 'A non-member read a private community post';
  end if;
  if exists(select 1 from public.posts
    where id=current_setting('app.private_video_post_id')::uuid) then
    raise exception 'A non-member read a private community video post';
  end if;
  if exists(select 1 from public.get_poll_details(
    array[current_setting('app.private_poll_id')::uuid])) then
    raise exception 'A non-member received private poll details';
  end if;
  if exists(select 1 from public.get_quote_details(
    array[current_setting('app.private_post_id')::uuid])) then
    raise exception 'A non-member received private quote details';
  end if;
  begin
    perform public.cast_poll_vote(
      current_setting('app.private_poll_id')::uuid,
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid);
    raise exception 'A non-member cast a vote in a private poll';
  exception when raise_exception then
    if sqlerrm='A non-member cast a vote in a private poll' then raise; end if;
  end;
  if public.can_upload_private_community_media(
    current_setting('app.private_community_id')||'/'||auth.uid()||'/image.jpg') then
    raise exception 'A non-member could upload private community media';
  end if;
end $$;
select public.request_community_membership(
  current_setting('app.private_community_id')::uuid
);
do $$
begin
  if not exists(select 1 from public.community_join_requests
    where community_id=current_setting('app.private_community_id')::uuid
      and user_id=auth.uid()) then
    raise exception 'The requester could not read their own pending request';
  end if;
  if not exists(select 1 from public.list_communities()
    where id=current_setting('app.private_community_id')::uuid and request_pending) then
    raise exception 'The private join request was not marked pending';
  end if;
  if exists(select 1 from public.community_members
    where community_id=current_setting('app.private_community_id')::uuid
      and user_id <> auth.uid()) then
    raise exception 'A private group member list was exposed to a requester';
  end if;
end $$;

set request.jwt.claim.sub = 'd7d7d7d7-d7d7-47d7-87d7-d7d7d7d7d7d7';
select request_id as join_request_id
  from public.get_community_join_requests(current_setting('app.private_community_id')::uuid)
  \gset
select public.resolve_community_join_request(
  :'join_request_id'::uuid,true
);
do $$
begin
  if not exists(select 1 from public.community_members
    where community_id=current_setting('app.private_community_id')::uuid
      and user_id='e8e8e8e8-e8e8-48e8-88e8-e8e8e8e8e8e8') then
    raise exception 'Moderator approval did not create membership';
  end if;
end $$;

set request.jwt.claim.sub = 'e8e8e8e8-e8e8-48e8-88e8-e8e8e8e8e8e8';
do $$
begin
  if not exists(select 1 from public.posts
    where id=current_setting('app.private_post_id')::uuid) then
    raise exception 'An approved member could not read private posts';
  end if;
  if not exists(select 1 from public.posts
    where id=current_setting('app.private_video_post_id')::uuid and media_type='video') then
    raise exception 'An approved member could not read private video posts';
  end if;
  if not exists(select 1 from storage.objects
    where bucket_id='private-community-media'
      and name=current_setting('app.private_community_id')||'/d7d7d7d7-d7d7-47d7-87d7-d7d7d7d7d7d7/community-video.mp4') then
    raise exception 'A community member could not read its protected video';
  end if;
  if not exists(select 1 from public.get_poll_details(
    array[current_setting('app.private_poll_id')::uuid])) then
    raise exception 'An approved member could not read private poll details';
  end if;
  if not public.can_upload_private_community_media(
    current_setting('app.private_community_id')||'/'||auth.uid()||'/image.jpg') then
    raise exception 'An approved member could not upload protected community media';
  end if;
  begin
    insert into public.posts(author_id,body,community_id,media_url)
      values(auth.uid(),'Unsafe public media URL',
        current_setting('app.private_community_id')::uuid,
        'https://example.invalid/public.jpg');
    raise exception 'Private post accepted a public media URL';
  exception when raise_exception then
    if sqlerrm='Private post accepted a public media URL' then raise; end if;
  end;
  begin
    perform public.create_quote_post('Copy this outside?',current_setting('app.private_post_id')::uuid,null);
    raise exception 'Private post accepted a public quote';
  exception when raise_exception then
    if sqlerrm='Private post accepted a public quote' then raise; end if;
  end;
end $$;
insert into storage.objects(bucket_id,name,metadata)
values('private-community-media',
  current_setting('app.private_community_id')||'/'||auth.uid()||'/private.jpg',
  '{"mimetype":"image/jpeg","size":1024}'::jsonb);
do $$
begin
  if not exists(select 1 from storage.objects
    where bucket_id='private-community-media'
      and name=current_setting('app.private_community_id')||'/'||auth.uid()||'/private.jpg') then
    raise exception 'An approved member could not read private community media';
  end if;
end $$;
insert into public.comments(post_id,author_id,body)
values(current_setting('app.private_post_id')::uuid,auth.uid(),'A member-only reply.');
insert into public.likes(post_id,user_id)
values(current_setting('app.private_post_id')::uuid,auth.uid());

set request.jwt.claim.sub = 'f9f9f9f9-f9f9-49f9-89f9-f9f9f9f9f9f9';
do $$
begin
  if exists(select 1 from public.posts
    where id=current_setting('app.private_post_id')::uuid) then
    raise exception 'A non-member read private community content after approval';
  end if;
  if exists(select 1 from public.get_poll_details(
    array[current_setting('app.private_poll_id')::uuid])) then
    raise exception 'A non-member received private poll totals after approval';
  end if;
  if exists(select 1 from public.comments
    where post_id=current_setting('app.private_post_id')::uuid) then
    raise exception 'A non-member read comments under a private post';
  end if;
  if exists(select 1 from public.likes
    where post_id=current_setting('app.private_post_id')::uuid) then
    raise exception 'A non-member read likes under a private post';
  end if;
  if exists(select 1 from storage.objects
    where bucket_id='private-community-media'
      and name=current_setting('app.private_community_id')||'/e8e8e8e8-e8e8-48e8-88e8-e8e8e8e8e8e8/private.jpg') then
    raise exception 'A non-member read private community media';
  end if;
  if exists(select 1 from public.community_members
    where community_id=current_setting('app.private_community_id')::uuid) then
    raise exception 'A non-member enumerated private circle members';
  end if;
end $$;
reset role;
rollback;
\echo 'Private community requests, post/poll reads and media isolation passed'
