begin;

-- Preserve the original image buckets and their upload policies while allowing
-- the same buckets to hold videos under the existing 50 MB overall limit.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm', 'video/quicktime'
    ]
where id in ('post-media', 'protected-post-media', 'private-community-media');

drop policy if exists "upload public media for open accounts" on storage.objects;
create policy "upload public media for open accounts" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.can_participate()
    and not public.is_private_account(auth.uid())
  );

drop policy if exists "upload own protected post media" on storage.objects;
create policy "upload own protected post media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'protected-post-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.can_participate()
  );

drop policy if exists "upload private community media as a member" on storage.objects;
create policy "upload private community media as a member" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'private-community-media'
    and public.can_upload_private_community_media(name)
  );

drop function if exists public.is_valid_post_media_upload(text, jsonb);

commit;
