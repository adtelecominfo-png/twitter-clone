\echo 'Checking private accounts, follow requests and account preferences'
insert into auth.users(id, raw_user_meta_data) values
('55555555-5555-4555-8555-555555555555', '{"school":"Test campus"}'),
('66666666-6666-4666-8666-666666666666', '{"school":"Test campus"}');

set role authenticated;
set request.jwt.claim.sub = '55555555-5555-4555-8555-555555555555';
insert into public.account_preferences(user_id, private_account, notify_likes, reduce_motion)
values (auth.uid(), true, false, true);
insert into public.posts(author_id, body)
values (auth.uid(), 'Private-account test post.');
insert into storage.objects(bucket_id, name, metadata)
values ('protected-post-media', auth.uid()::text || '/private-test.png',
  '{"mimetype":"image/png","size":1024}'::jsonb);
insert into public.posts(author_id, body, media_path)
values (auth.uid(), 'Protected media test post.', auth.uid()::text || '/private-test.png');

do $$
begin
  if not public.is_private_account(auth.uid()) then
    raise exception 'Owner privacy preference was not stored';
  end if;
  if not (select reduce_motion from public.account_preferences where user_id = auth.uid()) then
    raise exception 'Owner accessibility preference was not stored';
  end if;
end $$;

set role anon;
set request.jwt.claim.sub = '';
do $$
begin
  begin
    perform 1 from public.account_preferences;
    raise exception 'Anonymous visitor can read private preferences';
  exception when insufficient_privilege then null;
  end;
  if exists(select 1 from public.posts where body = 'Private-account test post.') then
    raise exception 'Anonymous visitor can read a protected post';
  end if;
  begin
    perform 1 from storage.objects where name like '%/private-test.png';
    raise exception 'Anonymous visitor can read protected media';
  exception when insufficient_privilege then null;
  end;
  if not public.is_private_account('55555555-5555-4555-8555-555555555555') then
    raise exception 'Public privacy-status helper did not report protected account';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '66666666-6666-4666-8666-666666666666';
do $$
begin
  if exists(select 1 from public.account_preferences) then
    raise exception 'Another student can read private preferences';
  end if;
  if exists(select 1 from public.posts where body = 'Private-account test post.') then
    raise exception 'Another student can read a protected post';
  end if;
  if exists(select 1 from public.follows
      where following_id = '55555555-5555-4555-8555-555555555555') then
    raise exception 'Another student can see a protected account''s follower list';
  end if;
  if exists(select 1 from storage.objects where name like '%/private-test.png') then
    raise exception 'Another student can read protected media';
  end if;
  begin
    insert into public.follows(follower_id, following_id) values
      (auth.uid(), '55555555-5555-4555-8555-555555555555');
    raise exception 'Direct follow bypassed private-account approval';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into public.follow_requests(requester_id, target_id)
values (auth.uid(), '55555555-5555-4555-8555-555555555555');

do $$
declare request_id uuid;
begin
  select id into request_id from public.follow_requests
  where requester_id = auth.uid() and target_id = '55555555-5555-4555-8555-555555555555';
  if request_id is null then raise exception 'Follow request was not created'; end if;
  if exists(select 1 from public.follow_requests
    where requester_id <> auth.uid() and target_id <> auth.uid()) then
    raise exception 'Student can read another account''s incoming requests';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '55555555-5555-4555-8555-555555555555';
select public.respond_to_follow_request(id, true)
from public.follow_requests
where requester_id = '66666666-6666-4666-8666-666666666666' and target_id = auth.uid();

do $$
begin
  if not exists(select 1 from public.follows
    where follower_id = '66666666-6666-4666-8666-666666666666'
      and following_id = auth.uid()) then
    raise exception 'Accepted request did not create a follow';
  end if;
  if exists(select 1 from public.follow_requests
    where requester_id = '66666666-6666-4666-8666-666666666666') then
    raise exception 'Accepted request was not removed';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '66666666-6666-4666-8666-666666666666';
do $$
begin
  if not exists(select 1 from public.posts where body = 'Private-account test post.') then
    raise exception 'Approved follower cannot see protected posts';
  end if;
  if not exists(select 1 from public.follows
      where following_id = '55555555-5555-4555-8555-555555555555') then
    raise exception 'Approved follower cannot see the protected account''s followers';
  end if;
  if not exists(select 1 from storage.objects where name like '%/private-test.png') then
    raise exception 'Approved follower cannot read protected media';
  end if;
  if (select count(*) from public.notifications
      where recipient_id = auth.uid() and kind = 'follow_accepted') <> 1 then
    raise exception 'Accepted follow notification is missing';
  end if;
end $$;

-- The owner disabled likes; the trigger must suppress that notification.
insert into public.likes(post_id, user_id)
select id, auth.uid() from public.posts where body = 'Private-account test post.';
do $$
begin
  if exists(select 1 from public.notifications
    where recipient_id = '55555555-5555-4555-8555-555555555555' and kind = 'like') then
    raise exception 'Disabled like notifications were still sent';
  end if;
end $$;
reset role;
\echo 'Private account and preference assertions passed'
