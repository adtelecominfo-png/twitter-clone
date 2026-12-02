\echo 'Checking per-post audience, interactions, polls, quotes and protected media'
delete from public.user_blocks where blocker_id in (
  'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5', 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
  'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6'
) or blocked_id in (
  'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5', 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
  'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6'
);
delete from public.user_mutes where muter_id in (
  'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5', 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
  'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6'
) or muted_id in (
  'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5', 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
  'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6'
);
delete from public.follows where
  (follower_id = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4' and following_id = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5')
  or (follower_id = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6' and following_id = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5');
insert into public.follows(follower_id, following_id)
values ('b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4', 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5');

set role authenticated;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
insert into public.posts(author_id, body, category, audience)
values (auth.uid(), 'Followers-only text post', 'post', 'followers')
returning id as audience_post_id \gset
select set_config('app.audience_post_id', :'audience_post_id', false);
select public.create_poll_post(
  'Followers-only poll', array['Yes', 'No'], 24, null, 'followers'
) as audience_poll_id \gset
select set_config('app.audience_poll_id', :'audience_poll_id', false);
reset role;

set role authenticated;
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
do $$
begin
  if not exists (select 1 from public.posts where id = current_setting('app.audience_post_id')::uuid) then
    raise exception 'An approved follower could not read a followers-only post';
  end if;
  if not exists (select 1 from public.get_poll_details(array[current_setting('app.audience_poll_id')::uuid])) then
    raise exception 'An approved follower could not read a followers-only poll';
  end if;
end $$;
insert into public.comments(post_id, author_id, body)
values (current_setting('app.audience_post_id')::uuid, auth.uid(), 'Follower reply');
insert into public.likes(post_id, user_id)
values (current_setting('app.audience_post_id')::uuid, auth.uid());
select public.create_quote_post(
  'A follower is quoting this', current_setting('app.audience_post_id')::uuid, null, 'everyone'
) as audience_quote_id \gset
select set_config('app.audience_quote_id', :'audience_quote_id', false);
reset role;

set role authenticated;
set request.jwt.claim.sub = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6';
do $$
declare rejected boolean := false; quote_source text;
begin
  if exists (select 1 from public.posts where id = current_setting('app.audience_post_id')::uuid) then
    raise exception 'A non-follower could read a followers-only post';
  end if;
  if exists (select 1 from public.comments where post_id = current_setting('app.audience_post_id')::uuid)
    or exists (select 1 from public.likes where post_id = current_setting('app.audience_post_id')::uuid) then
    raise exception 'A non-follower could inspect interactions on a followers-only post';
  end if;
  if exists (select 1 from public.get_poll_details(array[current_setting('app.audience_poll_id')::uuid])) then
    raise exception 'A non-follower could read a followers-only poll';
  end if;
  begin
    perform public.cast_poll_vote(
      current_setting('app.audience_poll_id')::uuid,
      (select id from public.poll_options where post_id = current_setting('app.audience_poll_id')::uuid limit 1)
    );
  exception when others then rejected := true;
  end;
  if not rejected then raise exception 'A non-follower voted on a followers-only poll'; end if;
  select quoted_body into quote_source
  from public.get_quote_details(array[current_setting('app.audience_quote_id')::uuid]);
  if quote_source is not null then raise exception 'A quote exposed the followers-only source post'; end if;
end $$;
reset role;

select set_config('app.audience_media_path',
  'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5/00000000-0000-4000-8000-000000000001.png', false);
insert into storage.objects(bucket_id, name, metadata)
values ('protected-post-media', current_setting('app.audience_media_path'), '{"size":128,"mimetype":"image/png"}');
set role authenticated;
set request.jwt.claim.sub = 'c5c5c5c5-c5c5-45c5-85c5-c5c5c5c5c5c5';
insert into public.posts(author_id, body, category, audience, media_path)
values (auth.uid(), 'Followers-only image post', 'post', 'followers', current_setting('app.audience_media_path'))
returning id as audience_media_post_id \gset
select set_config('app.audience_media_post_id', :'audience_media_post_id', false);
reset role;

set role authenticated;
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
do $$
begin
  if not exists (
    select 1 from storage.objects where bucket_id = 'protected-post-media'
      and name = current_setting('app.audience_media_path')
  ) then raise exception 'An approved follower could not read followers-only post media'; end if;
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = 'd6d6d6d6-d6d6-46d6-86d6-d6d6d6d6d6d6';
do $$
declare rejected boolean := false;
begin
  if exists (
    select 1 from storage.objects where bucket_id = 'protected-post-media'
      and name = current_setting('app.audience_media_path')
  ) then raise exception 'A non-follower could read followers-only post media'; end if;
  begin
    insert into public.posts(author_id, body, category, audience, media_url)
    values (auth.uid(), 'Insecure public-media URL', 'post', 'followers', 'https://example.invalid/exposed.png');
  exception when others then rejected := true;
  end;
  if not rejected then raise exception 'A followers-only post accepted a public media URL'; end if;
end $$;
reset role;

\echo 'Followers-only posts, interactions, polls, quote privacy, and media access passed'
