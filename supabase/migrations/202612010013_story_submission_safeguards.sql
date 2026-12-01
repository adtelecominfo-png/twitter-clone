-- Keep story submissions within the same basic contact-safety and rate limits
-- used elsewhere, while serializing concurrent writes from one account.
begin;

create or replace function public.create_story(
  story_kind text, story_body text default null, story_caption text default null,
  story_media_path text default null, story_content_warning text default null,
  story_audience text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  preferred_audience text;
  new_story_id uuid;
  recent_story_count integer;
begin
  if owner_id is null then raise exception 'Sign in to share a story.'; end if;
  if not public.can_participate() then raise exception 'This account cannot share stories right now.'; end if;
  if story_kind not in ('text','image','video') then raise exception 'Choose text, image, or video.'; end if;
  if char_length(coalesce(story_caption,'')) > 280
    or char_length(coalesce(story_content_warning,'')) > 160 then
    raise exception 'Your caption or content note is too long.';
  end if;
  if (coalesce(story_body,'') || ' ' || coalesce(story_caption,'')) ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
    raise exception 'Remove email addresses before sharing. Do not publish personal contact information.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  select count(*) into recent_story_count from public.stories
    where user_id=owner_id and created_at > now() - interval '24 hours';
  if recent_story_count >= 20 then raise exception 'Story limit reached. Try again later.'; end if;
  if story_kind = 'text' then
    if story_media_path is not null or char_length(btrim(coalesce(story_body,''))) not between 1 and 600 then
      raise exception 'Text stories need 1–600 characters and no media.';
    end if;
  else
    if story_media_path is null or story_media_path not like owner_id::text || '/%'
      or char_length(btrim(coalesce(story_body,''))) > 600
      or not exists(select 1 from storage.objects o
        where o.bucket_id = 'story-media' and o.name = story_media_path) then
      raise exception 'Upload your story media before publishing.';
    end if;
  end if;
  select p.story_visibility into preferred_audience
    from public.account_preferences p where p.user_id = owner_id;
  preferred_audience := coalesce(preferred_audience, 'everyone');
  if coalesce(story_audience, preferred_audience) not in ('everyone','followers') then
    raise exception 'Choose a supported story audience.';
  end if;
  insert into public.stories(user_id,story_kind,body,caption,content_warning,media_path,audience)
    values(owner_id,story_kind,nullif(btrim(coalesce(story_body,'')), ''),
      nullif(btrim(coalesce(story_caption,'')), ''),
      nullif(btrim(coalesce(story_content_warning,'')), ''),
      story_media_path,coalesce(story_audience,preferred_audience))
    returning id into new_story_id;
  return new_story_id;
end;
$$;

commit;
