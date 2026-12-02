-- Add browser-playable video posts without weakening existing media privacy.
-- Images retain their 5 MB app limit; storage allows up to 50 MB for videos.
begin;

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'post-media' and public = true) then
    raise exception 'The existing public post-media bucket is missing or has changed its visibility.';
  end if;
  if not exists (select 1 from storage.buckets where id = 'protected-post-media' and public = false) then
    raise exception 'The protected post-media bucket is missing or has changed its visibility.';
  end if;
  if not exists (select 1 from storage.buckets where id = 'private-community-media' and public = false) then
    raise exception 'The private community media bucket is missing or has changed its visibility.';
  end if;
end;
$$;

update storage.buckets
set file_size_limit = greatest(coalesce(file_size_limit, 52428800), 52428800),
    allowed_mime_types = array(
      select distinct mime_type
      from unnest(coalesce(allowed_mime_types, array[]::text[])
        || array['video/mp4','video/webm']) as configured(mime_type)
      order by mime_type
    )
where id in ('post-media','protected-post-media','private-community-media');

-- Keep private-account uploads in the owner's protected bucket. Posts in
-- private communities use the community/member path even for public accounts.
create or replace function public.check_post_media_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  private_community boolean := false;
  expected_bucket text;
  folders text[];
begin
  if new.media_path is null then
    if new.media_url is not null and public.is_private_account(new.author_id) then
      raise exception 'Protected accounts must upload media to private post storage.';
    end if;
    return new;
  end if;

  if new.media_url is not null then
    raise exception 'Protected media must use private storage.';
  end if;

  select exists (
    select 1 from public.communities c
    where c.id = new.community_id and c.visibility = 'private'
  ) into private_community;

  folders := storage.foldername(new.media_path);
  if private_community then
    expected_bucket := 'private-community-media';
    if coalesce(array_length(folders, 1), 0) <> 2
      or folders[1] <> new.community_id::text
      or folders[2] <> new.author_id::text then
      raise exception 'Private community media must belong to this post author and community.';
    end if;
  elsif public.is_private_account(new.author_id) then
    expected_bucket := 'protected-post-media';
    if coalesce(array_length(folders, 1), 0) <> 1
      or folders[1] <> new.author_id::text then
      raise exception 'Protected media must use your private post-media folder.';
    end if;
  else
    raise exception 'Public posts must use the public post-media bucket.';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = expected_bucket and name = new.media_path
  ) then
    raise exception 'The uploaded media file is not available in its protected storage bucket.';
  end if;
  return new;
end;
$$;

drop trigger if exists posts_media_visibility_guard on public.posts;
create trigger posts_media_visibility_guard
  before insert or update of media_url,media_path,author_id,community_id on public.posts
  for each row execute function public.check_post_media_visibility();

commit;
