\echo 'Checking video post metadata and storage limits'
begin;

insert into auth.users(id, raw_user_meta_data)
values ('a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1', '{"school":"Video post test"}');

set role authenticated;
set request.jwt.claim.sub = 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1';
insert into public.posts(author_id, body, media_url, media_type)
values (
  auth.uid(),
  'A video post.',
  'https://example.invalid/storage/v1/object/public/post-media/test.mp4',
  'video'
)
returning id as video_post_id \gset
set app.video_post_id = :'video_post_id';

reset role;
do $$
begin
  if not exists (
    select 1 from public.posts where id=current_setting('app.video_post_id')::uuid and media_type='video'
  ) then raise exception 'A video post did not retain its media type'; end if;
  if not exists (
    select 1 from storage.buckets
    where id='post-media' and file_size_limit=52428800
      and 'video/mp4'=any(allowed_mime_types)
      and 'video/webm'=any(allowed_mime_types)
      and 'video/quicktime'=any(allowed_mime_types)
  ) then raise exception 'Public post media storage is missing supported video formats'; end if;
  if not exists (
    select 1 from storage.buckets
    where id='protected-post-media' and public=false and file_size_limit=52428800
      and 'video/mp4'=any(allowed_mime_types)
  ) then raise exception 'Protected post video storage is missing its private bucket rules'; end if;
  if not exists (
    select 1 from storage.buckets
    where id='private-community-media' and public=false and file_size_limit=52428800
      and 'video/mp4'=any(allowed_mime_types)
  ) then raise exception 'Private community video storage is missing its private bucket rules'; end if;
  begin
    insert into public.posts(author_id, body, media_type)
    values (auth.uid(), 'Invalid media type.', 'audio');
    raise exception 'An unsupported post media type was accepted';
  exception when check_violation then null;
  end;
end $$;

reset role;
rollback;
\echo 'Video post formats, media metadata and storage isolation passed'
