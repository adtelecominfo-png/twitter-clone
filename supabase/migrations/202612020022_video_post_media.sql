begin;

alter table public.posts
  add column if not exists media_type text;

update public.posts
set media_type = case
  when lower(coalesce(media_path, media_url, '')) ~ '\.(mp4|webm|mov)(\?|$)' then 'video'
  else 'image'
end
where media_type is null and (media_path is not null or media_url is not null);

alter table public.posts
  drop constraint if exists posts_media_type_check;
alter table public.posts
  add constraint posts_media_type_check
  check (media_type is null or media_type in ('image', 'video'));

grant insert(media_type) on public.posts to authenticated;

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm', 'video/quicktime'
    ]
where id in ('post-media', 'protected-post-media', 'private-community-media');

create or replace function public.is_valid_post_media_upload(target_path text, target_metadata jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when target_metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then
      lower(coalesce(target_path, '')) ~ '\.(jpg|jpeg|png|webp|gif)$'
      and case
        when coalesce(target_metadata->>'size', '') ~ '^[0-9]+$'
          then (target_metadata->>'size')::bigint between 1 and 5242880
        else false
      end
    when target_metadata->>'mimetype' in ('video/mp4', 'video/webm', 'video/quicktime') then
      lower(coalesce(target_path, '')) ~ '\.(mp4|webm|mov)$'
      and case
        when coalesce(target_metadata->>'size', '') ~ '^[0-9]+$'
          then (target_metadata->>'size')::bigint between 1 and 52428800
        else false
      end
    else false
  end;
$$;
revoke all on function public.is_valid_post_media_upload(text, jsonb) from public, anon;
grant execute on function public.is_valid_post_media_upload(text, jsonb) to authenticated;

drop policy if exists "upload public media for open accounts" on storage.objects;
create policy "upload public media for open accounts" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.can_participate()
    and not public.is_private_account(auth.uid())
    and public.is_valid_post_media_upload(name, metadata)
  );

drop policy if exists "upload own protected post media" on storage.objects;
create policy "upload own protected post media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'protected-post-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.can_participate()
    and public.is_valid_post_media_upload(name, metadata)
  );

drop policy if exists "upload private community media as a member" on storage.objects;
create policy "upload private community media as a member" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'private-community-media'
    and public.can_upload_private_community_media(name)
    and public.is_valid_post_media_upload(name, metadata)
  );

create or replace function public.check_post_media_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
declare is_private_community boolean;
begin
  select c.visibility = 'private' into is_private_community
  from public.communities c where c.id = new.community_id;

  if coalesce(is_private_community, false) then
    if new.media_url is not null then
      raise exception 'Private community posts must use protected media storage.';
    end if;
    if new.media_path is not null and (
      new.media_path not like new.community_id::text || '/' || new.author_id::text || '/%'
      or not exists (
        select 1 from storage.objects
        where bucket_id = 'private-community-media' and name = new.media_path
      )
    ) then
      raise exception 'Private community media must belong to this post author and community.';
    end if;
    return new;
  end if;

  if new.media_path is not null then
    if new.media_url is not null
       or not public.is_private_account(new.author_id)
       or (storage.foldername(new.media_path))[1] <> new.author_id::text
       or not exists (
         select 1 from storage.objects
         where bucket_id = 'protected-post-media' and name = new.media_path
       ) then
      raise exception 'Protected media must use your private post-media folder.';
    end if;
  elsif new.media_url is not null and public.is_private_account(new.author_id) then
    raise exception 'Protected accounts must upload media to private post storage.';
  end if;
  return new;
end;
$$;

create or replace function public.can_read_private_community_media(target_path text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare folders text[]; target_community_id uuid;
begin
  folders := storage.foldername(target_path);
  if array_length(folders, 1) <> 2 then return false; end if;
  begin target_community_id := folders[1]::uuid;
  exception when invalid_text_representation then return false; end;
  return public.is_admin()
    or public.is_community_member(target_community_id)
    or (
      public.is_moderator()
      and exists (
        select 1
        from public.reports r
        join public.posts p on p.id = r.post_id
        where p.media_path = target_path
          and p.community_id = target_community_id
      )
    );
end;
$$;

notify pgrst, 'reload schema';
commit;
