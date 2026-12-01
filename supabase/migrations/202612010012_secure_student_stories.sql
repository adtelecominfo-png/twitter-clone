-- Temporary, audience-controlled student stories and private story activity.
begin;

alter table public.account_preferences
  add column story_visibility text not null default 'everyone'
    check (story_visibility in ('everyone', 'followers')),
  add column notify_stories boolean not null default true;
grant insert(story_visibility, notify_stories) on public.account_preferences to authenticated;
grant update(story_visibility, notify_stories) on public.account_preferences to authenticated;

create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  story_kind text not null check (story_kind in ('text', 'image', 'video')),
  body text,
  caption text check (caption is null or char_length(caption) <= 280),
  content_warning text check (content_warning is null or char_length(content_warning) <= 160),
  media_path text,
  audience text not null check (audience in ('everyone', 'followers')),
  moderation_status text not null default 'visible'
    check (moderation_status in ('visible', 'hidden')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint stories_content_shape check (
    (story_kind = 'text' and media_path is null and char_length(btrim(coalesce(body, ''))) between 1 and 600)
    or (story_kind in ('image', 'video') and media_path is not null
      and char_length(btrim(coalesce(body, ''))) <= 600)
  )
);
create index stories_live_idx on public.stories(expires_at, created_at desc)
  where moderation_status = 'visible';
create index stories_owner_idx on public.stories(user_id, expires_at desc);
create index stories_media_path_idx on public.stories(media_path) where media_path is not null;
alter table public.stories enable row level security;
revoke all on public.stories from anon, authenticated;
grant select on public.stories to authenticated;

create table public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
create index story_views_owner_count_idx on public.story_views(story_id);
alter table public.story_views enable row level security;
revoke all on public.story_views from anon, authenticated;

create table public.story_reactions (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('💜', '✨', '😂', '😮', '🔥', '🫶')),
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);
create index story_reactions_story_idx on public.story_reactions(story_id);
alter table public.story_reactions enable row level security;
revoke all on public.story_reactions from anon, authenticated;

create table public.story_replies (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index story_replies_story_idx on public.story_replies(story_id, created_at);
create index story_replies_sender_idx on public.story_replies(sender_id, created_at desc);
alter table public.story_replies enable row level security;
revoke all on public.story_replies from anon, authenticated;
grant select on public.story_replies to authenticated;

create function public.can_view_story(target_story_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.stories s
    where s.id = target_story_id
      and s.expires_at > now()
      and s.moderation_status = 'visible'
      and (s.user_id = auth.uid() or (
        auth.uid() is not null
        and public.can_view_student(s.user_id)
        and not public.is_blocked_between(s.user_id)
        and not public.is_muted_by_viewer(s.user_id)
        and (s.audience = 'everyone' or exists(
          select 1 from public.follows f
          where f.follower_id = auth.uid() and f.following_id = s.user_id
        ))
      ))
  );
$$;
revoke all on function public.can_view_story(uuid) from public, anon, authenticated;
grant execute on function public.can_view_story(uuid) to authenticated;

create policy "read live stories for their audience" on public.stories
  for select to authenticated using (public.can_view_story(id));
create policy "read story replies as sender or owner" on public.story_replies
  for select to authenticated using (
    sender_id = auth.uid()
    or exists(select 1 from public.stories s where s.id = story_id and s.user_id = auth.uid())
  );

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('story-media','story-media',false,52428800,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'])
on conflict (id) do nothing;

create policy "upload own story media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'story-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.can_participate()
  );
create policy "read media for visible stories or moderators" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'story-media'
    and (
      public.is_moderator()
      or exists(select 1 from public.stories s where s.media_path = storage.objects.name
        and public.can_view_story(s.id))
    )
  );
create policy "delete own story media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'story-media' and (storage.foldername(name))[1] = auth.uid()::text);

alter table public.reports
  add column story_id uuid references public.stories(id) on delete set null;
create unique index reports_story_once_per_reporter_idx
  on public.reports(story_id, reporter_id) where story_id is not null;
create index reports_story_idx on public.reports(story_id) where story_id is not null;

alter table public.notifications
  add column story_id uuid references public.stories(id) on delete set null;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like','comment','follow','repost','follow_request','follow_accepted',
    'message_request','message','story_reaction','story_reply'));

create function public.create_story(
  story_kind text, story_body text default null, story_caption text default null,
  story_media_path text default null, story_content_warning text default null,
  story_audience text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  preferred_audience text;
  new_story_id uuid;
begin
  if owner_id is null then raise exception 'Sign in to share a story.'; end if;
  if not public.can_participate() then raise exception 'This account cannot share stories right now.'; end if;
  if story_kind not in ('text','image','video') then raise exception 'Choose text, image, or video.'; end if;
  if char_length(coalesce(story_caption,'')) > 280
    or char_length(coalesce(story_content_warning,'')) > 160 then
    raise exception 'Your caption or content note is too long.';
  end if;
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

create function public.list_story_feed()
returns table (
  story_id uuid, user_id uuid, username text, display_name text, avatar_seed text,
  story_kind text, body text, caption text, content_warning text, media_path text,
  audience text, created_at timestamptz, expires_at timestamptz,
  view_count bigint, reaction_count bigint, viewer_reaction text, reply_count bigint
) language sql stable security definer set search_path = '' as $$
  select s.id, p.id, p.username, p.display_name, p.avatar_seed,
    s.story_kind, s.body, s.caption, s.content_warning, s.media_path,
    s.audience, s.created_at, s.expires_at,
    case when s.user_id = auth.uid() then coalesce(views.total,0) else null end,
    coalesce(reactions.total,0),
    mine.reaction,
    coalesce(replies.total,0)
  from public.stories s
  join public.profiles p on p.id = s.user_id
  left join lateral (select count(*)::bigint total from public.story_views v where v.story_id=s.id) views on true
  left join lateral (select count(*)::bigint total from public.story_reactions r where r.story_id=s.id) reactions on true
  left join lateral (select r.reaction from public.story_reactions r
    where r.story_id=s.id and r.user_id=auth.uid()) mine on true
  left join lateral (select count(*)::bigint total from public.story_replies r where r.story_id=s.id) replies on true
  where auth.uid() is not null and public.can_view_story(s.id)
  order by s.created_at desc
  limit 200;
$$;

create function public.record_story_view(target_story_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.can_view_story(target_story_id) then
    raise exception 'This story is not available.';
  end if;
  if exists(select 1 from public.stories s where s.id=target_story_id and s.user_id=auth.uid()) then
    return;
  end if;
  insert into public.story_views(story_id,viewer_id) values(target_story_id,auth.uid())
    on conflict(story_id,viewer_id) do update set viewed_at=now();
end;
$$;

create function public.toggle_story_reaction(target_story_id uuid, reaction_value text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; existing text;
begin
  if auth.uid() is null or not public.can_participate() then raise exception 'Sign in to react to a story.'; end if;
  if reaction_value not in ('💜','✨','😂','😮','🔥','🫶') then raise exception 'Choose a supported reaction.'; end if;
  select s.user_id into owner_id from public.stories s where s.id=target_story_id;
  if owner_id is null or not public.can_view_story(target_story_id) then raise exception 'This story is not available.'; end if;
  if owner_id=auth.uid() then raise exception 'You cannot react to your own story.'; end if;
  select r.reaction into existing from public.story_reactions r
    where r.story_id=target_story_id and r.user_id=auth.uid();
  if existing = reaction_value then
    delete from public.story_reactions where story_id=target_story_id and user_id=auth.uid();
    return false;
  end if;
  insert into public.story_reactions(story_id,user_id,reaction)
    values(target_story_id,auth.uid(),reaction_value)
    on conflict(story_id,user_id) do update set reaction=excluded.reaction,created_at=now();
  return true;
end;
$$;

create function public.send_story_reply(target_story_id uuid, reply_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; reply_id uuid; recent_count integer;
begin
  if auth.uid() is null or not public.can_participate() then raise exception 'Sign in to reply to a story.'; end if;
  if char_length(btrim(coalesce(reply_body,''))) not between 1 and 1000 then raise exception 'Write 1–1,000 characters.'; end if;
  select s.user_id into owner_id from public.stories s where s.id=target_story_id;
  if owner_id is null or owner_id=auth.uid() or not public.can_view_story(target_story_id)
    or public.is_blocked_between(owner_id) then raise exception 'This story is not available for replies.'; end if;
  select count(*) into recent_count from public.story_replies
    where sender_id=auth.uid() and created_at > now() - interval '1 hour';
  if recent_count >= 30 then raise exception 'Story reply limit reached. Try again later.'; end if;
  insert into public.story_replies(story_id,sender_id,body)
    values(target_story_id,auth.uid(),btrim(reply_body)) returning id into reply_id;
  return reply_id;
end;
$$;

create function public.delete_story(target_story_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare media text;
begin
  delete from public.stories s where s.id=target_story_id and s.user_id=auth.uid()
    returning s.media_path into media;
  if not found then raise exception 'That story no longer exists.'; end if;
  return media;
end;
$$;

create function public.cleanup_my_expired_stories()
returns setof text language sql security definer set search_path = '' as $$
  delete from public.stories s where s.user_id=auth.uid() and s.expires_at <= now()
  returning s.media_path;
$$;

create function public.create_story_report(target_story_id uuid, report_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_report_id uuid;
begin
  if auth.uid() is null or not public.can_participate() then raise exception 'Sign in to report a story.'; end if;
  if char_length(btrim(coalesce(report_reason,''))) not between 1 and 1000 then raise exception 'Explain your concern in 1–1,000 characters.'; end if;
  if not public.can_view_story(target_story_id)
    or exists(select 1 from public.stories s where s.id=target_story_id and s.user_id=auth.uid()) then
    raise exception 'This story is not available to report.';
  end if;
  insert into public.reports(story_id,reporter_id,reason)
    values(target_story_id,auth.uid(),btrim(report_reason)) returning id into new_report_id;
  return new_report_id;
end;
$$;

create function public.notify_story_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; notifications_enabled boolean;
begin
  select s.user_id into owner_id from public.stories s where s.id=new.story_id;
  if owner_id is null or owner_id=new.user_id then return new; end if;
  select coalesce(p.notify_stories,true) into notifications_enabled
    from public.account_preferences p where p.user_id=owner_id;
  if coalesce(notifications_enabled,true) then
    insert into public.notifications(recipient_id,actor_id,kind,story_id)
      values(owner_id,new.user_id,'story_reaction',new.story_id);
  end if;
  return new;
end;
$$;
create trigger story_reaction_notification after insert on public.story_reactions
  for each row execute function public.notify_story_activity();

create function public.notify_story_reply()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owner_id uuid; notifications_enabled boolean;
begin
  select s.user_id into owner_id from public.stories s where s.id=new.story_id;
  if owner_id is null or owner_id=new.sender_id then return new; end if;
  select coalesce(p.notify_stories,true) into notifications_enabled
    from public.account_preferences p where p.user_id=owner_id;
  if coalesce(notifications_enabled,true) then
    insert into public.notifications(recipient_id,actor_id,kind,story_id)
      values(owner_id,new.sender_id,'story_reply',new.story_id);
  end if;
  return new;
end;
$$;
create trigger story_reply_notification after insert on public.story_replies
  for each row execute function public.notify_story_reply();

drop function public.admin_report_queue();
create or replace function public.admin_report_queue()
returns table (
  report_id uuid, post_id uuid, story_id uuid, target_type text,
  reporter_id uuid, reporter_username text, reason text, status text, reported_at timestamptz,
  post_body text, post_author_id uuid, post_author_username text, post_moderation_status text,
  post_media_url text, post_media_path text,
  story_body text, story_caption text, story_author_id uuid, story_author_username text,
  story_kind text, story_media_path text, story_moderation_status text,
  assigned_to uuid
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  return query
    select r.id, r.post_id, r.story_id,
      case when r.story_id is not null then 'story' when r.post_id is not null then 'post' else 'removed' end,
      r.reporter_id, reporter.username, r.reason, r.status, r.created_at,
      p.body, p.author_id, post_author.username, p.moderation_status, p.media_url, p.media_path,
      s.body, s.caption, s.user_id, story_author.username, s.story_kind, s.media_path, s.moderation_status,
      assignment.assigned_to
    from public.reports r
    left join public.profiles reporter on reporter.id=r.reporter_id
    left join public.posts p on p.id=r.post_id
    left join public.profiles post_author on post_author.id=p.author_id
    left join public.stories s on s.id=r.story_id
    left join public.profiles story_author on story_author.id=s.user_id
    left join public.moderation_assignments assignment on assignment.report_id=r.id
    order by case when r.status='pending' then 0 else 1 end,r.created_at desc
    limit 250;
end;
$$;

alter table public.moderation_audit_events drop constraint if exists moderation_audit_events_target_type_check;
alter table public.moderation_audit_events add constraint moderation_audit_events_target_type_check
  check (target_type in ('report','post','comment','story','account','moderator'));

create or replace function public.admin_set_content_visibility(
  target_kind text, target_content_id uuid, make_visible boolean, reason text
)
returns void language plpgsql security definer set search_path = '' as $$
declare affected integer; next_status text := case when make_visible then 'visible' else 'hidden' end;
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if target_kind = 'post' then
    update public.posts set moderation_status = next_status where id = target_content_id;
  elsif target_kind = 'comment' then
    update public.comments set moderation_status = next_status where id = target_content_id;
  elsif target_kind = 'story' then
    update public.stories set moderation_status = next_status where id = target_content_id;
  else
    raise exception 'Choose a post, reply, or story.';
  end if;
  get diagnostics affected = row_count;
  if affected = 0 then raise exception 'That content no longer exists.'; end if;
  if char_length(btrim(coalesce(reason,''))) not between 5 and 1000 then
    raise exception 'Provide a reason for this content decision.';
  end if;
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),case when make_visible then 'restore_content' else 'hide_content' end,
      target_kind,target_content_id,btrim(reason),jsonb_build_object('moderation_status',next_status));
end;
$$;

revoke all on function public.can_view_story(uuid),
  public.create_story(text,text,text,text,text,text), public.list_story_feed(),
  public.record_story_view(uuid), public.toggle_story_reaction(uuid,text),
  public.send_story_reply(uuid,text), public.delete_story(uuid), public.cleanup_my_expired_stories(),
  public.create_story_report(uuid,text), public.notify_story_activity(),
  public.notify_story_reply() from public, anon, authenticated;
grant execute on function public.can_view_story(uuid),
  public.create_story(text,text,text,text,text,text),
  public.list_story_feed(), public.record_story_view(uuid), public.toggle_story_reaction(uuid,text),
  public.send_story_reply(uuid,text), public.delete_story(uuid), public.cleanup_my_expired_stories(),
  public.create_story_report(uuid,text) to authenticated;
revoke all on function public.admin_report_queue() from public, anon, authenticated;
grant execute on function public.admin_report_queue() to authenticated;
revoke all on function public.admin_set_content_visibility(text,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.admin_set_content_visibility(text,uuid,boolean,text) to authenticated;

commit;
