\echo 'Checking video post limits, visibility, and private community media paths'
begin;
insert into auth.users(id, raw_user_meta_data) values
('12121212-1212-4212-8212-121212121212', '{"school":"Video test campus"}'),
('23232323-2323-4232-8232-232323232323', '{"school":"Video test campus"}'),
('34343434-3434-4343-8343-343434343434', '{"school":"Video test campus"}'),
('45454545-4545-4454-8454-454545454545', '{"school":"Video test campus"}');

do $$
begin
  if (select file_size_limit from storage.buckets where id='post-media') < 52428800
    or not (select allowed_mime_types @> array['video/mp4','video/webm'] from storage.buckets where id='post-media')
    or not (select public from storage.buckets where id='post-media') then
    raise exception 'Public post media did not receive video limits while staying public';
  end if;
  if (select file_size_limit from storage.buckets where id='protected-post-media') < 52428800
    or not (select allowed_mime_types @> array['video/mp4','video/webm'] from storage.buckets where id='protected-post-media')
    or (select public from storage.buckets where id='protected-post-media') then
    raise exception 'Protected post media did not receive video limits while staying private';
  end if;
  if (select file_size_limit from storage.buckets where id='private-community-media') < 52428800
    or not (select allowed_mime_types @> array['video/mp4','video/webm'] from storage.buckets where id='private-community-media')
    or (select public from storage.buckets where id='private-community-media') then
    raise exception 'Private community media did not receive video limits while staying private';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '12121212-1212-4212-8212-121212121212';
insert into storage.objects(bucket_id,name)
values ('post-media',auth.uid()::text||'/campus-clip.webm');
insert into public.posts(author_id,body,media_url)
values (auth.uid(),'A public video post.',
  'https://project.supabase.co/storage/v1/object/public/post-media/'||auth.uid()||'/campus-clip.webm');

set request.jwt.claim.sub = '23232323-2323-4232-8232-232323232323';
insert into public.account_preferences(user_id,private_account)
values(auth.uid(),true)
on conflict(user_id) do update set private_account=true;
insert into storage.objects(bucket_id,name)
values ('protected-post-media',auth.uid()::text||'/private-clip.mp4');
insert into public.posts(author_id,body,media_path)
values (auth.uid(),'A protected video post.',auth.uid()::text||'/private-clip.mp4');

set request.jwt.claim.sub = '34343434-3434-4343-8343-343434343434';
select public.create_community_with_visibility(
  'Private Video Circle','private-video-circle','A protected media test.',
  'Members only.','private'
) as video_community_id \gset
set app.video_community_id = :'video_community_id';

set request.jwt.claim.sub = '45454545-4545-4454-8454-454545454545';
select public.request_community_membership(current_setting('app.video_community_id')::uuid);
set request.jwt.claim.sub = '34343434-3434-4343-8343-343434343434';
select request_id as video_join_request_id
from public.get_community_join_requests(current_setting('app.video_community_id')::uuid)
\gset
select public.resolve_community_join_request(:'video_join_request_id'::uuid,true);

set request.jwt.claim.sub = '45454545-4545-4454-8454-454545454545';
insert into storage.objects(bucket_id,name)
values (
  'private-community-media',
  current_setting('app.video_community_id')||'/'||auth.uid()||'/member-clip.webm'
);
insert into public.posts(author_id,body,community_id,media_path)
values (
  auth.uid(),'A member-only video post.',
  current_setting('app.video_community_id')::uuid,
  current_setting('app.video_community_id')||'/'||auth.uid()||'/member-clip.webm'
);

do $$
begin
  if not exists(select 1 from public.posts
    where author_id=auth.uid() and media_path like '%/member-clip.webm'
      and community_id=current_setting('app.video_community_id')::uuid) then
    raise exception 'A public account could not publish protected video in a private community';
  end if;
  begin
    insert into public.posts(author_id,body,media_path)
    values(auth.uid(),'Video without a protected storage object.',auth.uid()||'/missing.mp4');
    raise exception 'A post referenced a missing private video object';
  exception when raise_exception then
    if sqlerrm='A post referenced a missing private video object' then raise; end if;
  end;
end $$;

reset role;
rollback;
\echo 'Video post media assertions passed'
