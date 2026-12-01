-- Private communities keep community posts, polls, and uploaded media visible
-- only to approved members. Public communities keep their existing behavior.
begin;

alter table public.communities
  add column visibility text not null default 'public'
  check (visibility in ('public','private'));

create table public.community_join_requests (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (community_id, user_id)
);
create index community_join_requests_by_community
  on public.community_join_requests(community_id, created_at);
alter table public.community_join_requests enable row level security;
revoke all on public.community_join_requests from public, anon, authenticated;
grant select on public.community_join_requests to authenticated;

create function public.is_community_member(target_community_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.community_members
    where community_id = target_community_id and user_id = auth.uid()
  );
$$;

create function public.can_view_community_feed(target_community_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_community_id is null or exists (
    select 1 from public.communities c
    where c.id = target_community_id
      and (
        c.visibility = 'public'
        or (auth.uid() is not null and exists (
          select 1 from public.community_members m
          where m.community_id = c.id and m.user_id = auth.uid()
        ))
      )
  );
$$;

create function public.list_communities()
returns table (
  id uuid, name text, slug text, description text, rules text,
  created_by uuid, visibility text, member_count bigint,
  is_member boolean, is_moderator boolean, request_pending boolean
)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.slug, c.description,
    case when c.visibility = 'public'
      or coalesce(bool_or(m.user_id = auth.uid()), false)
      then c.rules else '' end,
    c.created_by, c.visibility,
    case when c.visibility = 'public'
      or coalesce(bool_or(m.user_id = auth.uid()), false)
      then count(distinct m.user_id)::bigint else null::bigint end,
    coalesce(bool_or(m.user_id = auth.uid()), false),
    coalesce(bool_or(m.user_id = auth.uid() and m.role = 'moderator'), false),
    coalesce(r.id is not null, false)
  from public.communities c
  left join public.community_members m on m.community_id = c.id
  left join public.community_join_requests r
    on r.community_id = c.id and r.user_id = auth.uid()
  where c.visibility = 'public' or auth.uid() is not null
  group by c.id, r.id
  order by c.name;
$$;

create function public.get_community_by_slug(target_slug text)
returns table (
  id uuid, name text, slug text, description text, rules text,
  created_by uuid, visibility text, member_count bigint,
  is_member boolean, is_moderator boolean, request_pending boolean
)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.slug, c.description,
    case when c.visibility = 'public'
      or coalesce(bool_or(m.user_id = auth.uid()), false)
      then c.rules else '' end,
    c.created_by, c.visibility,
    case when c.visibility = 'public'
      or coalesce(bool_or(m.user_id = auth.uid()), false)
      then count(distinct m.user_id)::bigint else null::bigint end,
    coalesce(bool_or(m.user_id = auth.uid()), false),
    coalesce(bool_or(m.user_id = auth.uid() and m.role = 'moderator'), false),
    coalesce(r.id is not null, false)
  from public.communities c
  left join public.community_members m on m.community_id = c.id
  left join public.community_join_requests r
    on r.community_id = c.id and r.user_id = auth.uid()
  where c.slug = target_slug
    and (c.visibility = 'public' or auth.uid() is not null)
  group by c.id, r.id;
$$;

create function public.create_community_with_visibility(
  community_name text, community_slug text,
  community_description text default '', community_rules text default '',
  community_visibility text default 'public'
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  new_community_id uuid;
  created_recently integer;
begin
  if owner_id is null then raise exception 'Sign in to create a community.'; end if;
  if not public.can_participate() then raise exception 'This account cannot create a community right now.'; end if;
  if char_length(btrim(coalesce(community_name,''))) not between 1 and 80 then
    raise exception 'Choose a community name between 1 and 80 characters.';
  end if;
  if community_slug !~ '^[a-z0-9-]{1,80}$' then
    raise exception 'Use a short community link with lowercase letters, numbers, or hyphens.';
  end if;
  if char_length(coalesce(community_description,'')) > 400
    or char_length(coalesce(community_rules,'')) > 1000 then
    raise exception 'The description or rules are too long.';
  end if;
  if community_visibility not in ('public','private') then
    raise exception 'Choose public or private access.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  select count(*) into created_recently from public.communities
    where created_by = owner_id and created_at > now() - interval '24 hours';
  if created_recently >= 3 then raise exception 'Community creation limit reached. Try again tomorrow.'; end if;
  insert into public.communities(name,slug,description,rules,created_by,visibility)
    values (btrim(community_name),community_slug,btrim(coalesce(community_description,'')),
      btrim(coalesce(community_rules,'')),owner_id,community_visibility)
    returning id into new_community_id;
  insert into public.community_members(community_id,user_id,role)
    values (new_community_id,owner_id,'moderator');
  return new_community_id;
end;
$$;

create function public.update_community_settings(
  target_community_id uuid, community_name text,
  community_description text, community_rules text, community_visibility text
)
returns void language plpgsql security definer set search_path = '' as $$
declare current_visibility text;
begin
  if not public.is_community_moderator(target_community_id) then
    raise exception 'Only community moderators can update its details.';
  end if;
  if char_length(btrim(coalesce(community_name,''))) not between 1 and 80
    or char_length(coalesce(community_description,'')) > 400
    or char_length(coalesce(community_rules,'')) > 1000 then
    raise exception 'Check the community name, description, and rules.';
  end if;
  if community_visibility not in ('public','private') then
    raise exception 'Choose public or private access.';
  end if;
  select visibility into current_visibility
    from public.communities where id = target_community_id for update;
  if current_visibility = 'public' and community_visibility = 'private'
    and exists (select 1 from public.posts where community_id = target_community_id) then
    raise exception 'A circle with existing public posts cannot be made private. Create a new private circle to protect future posts.';
  end if;
  if current_visibility = 'private' and community_visibility = 'public'
    and exists (select 1 from public.posts
      where community_id = target_community_id and media_path is not null) then
    raise exception 'This circle contains protected media and cannot be made public. Create a public circle and republish media with consent.';
  end if;
  update public.communities
    set name=btrim(community_name),
        description=btrim(coalesce(community_description,'')),
        rules=btrim(coalesce(community_rules,'')),
        visibility=community_visibility
    where id=target_community_id;
end;
$$;

create function public.request_community_membership(target_community_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare target_visibility text;
begin
  if auth.uid() is null then raise exception 'Sign in to join a community.'; end if;
  if not public.can_participate() then raise exception 'This account cannot join a community right now.'; end if;
  select visibility into target_visibility from public.communities where id = target_community_id;
  if target_visibility is null then raise exception 'This community is not available.'; end if;
  if public.is_community_member(target_community_id) then return 'member'; end if;
  if target_visibility = 'public' then
    insert into public.community_members(community_id,user_id)
      values (target_community_id,auth.uid())
      on conflict (community_id,user_id) do nothing;
    return 'member';
  end if;
  insert into public.community_join_requests(community_id,user_id)
    values (target_community_id,auth.uid())
    on conflict (community_id,user_id) do nothing;
  return 'pending';
end;
$$;

create function public.cancel_community_membership_request(target_community_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to cancel this request.'; end if;
  delete from public.community_join_requests
    where community_id = target_community_id and user_id = auth.uid();
end;
$$;

create function public.get_community_join_requests(target_community_id uuid)
returns table (
  request_id uuid, user_id uuid, username text, display_name text,
  avatar_seed text, requested_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_community_moderator(target_community_id) then
    raise exception 'Only community moderators can review join requests.';
  end if;
  return query
    select r.id, r.user_id, p.username, p.display_name, p.avatar_seed, r.created_at
    from public.community_join_requests r
    join public.profiles p on p.id = r.user_id
    where r.community_id = target_community_id
    order by r.created_at asc
    limit 100;
end;
$$;

create function public.resolve_community_join_request(target_request_id uuid, approve_request boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare request_community_id uuid; requester_id uuid;
begin
  select community_id, user_id into request_community_id, requester_id
    from public.community_join_requests where id = target_request_id for update;
  if request_community_id is null then raise exception 'This join request is no longer available.'; end if;
  if not public.is_community_moderator(request_community_id) then
    raise exception 'Only community moderators can review join requests.';
  end if;
  if approve_request then
    insert into public.community_members(community_id,user_id)
      values (request_community_id,requester_id)
      on conflict (community_id,user_id) do nothing;
  end if;
  delete from public.community_join_requests where id = target_request_id;
  return case when approve_request then 'approved' else 'declined' end;
end;
$$;

drop policy "read communities" on public.communities;
create policy "read public and discoverable communities" on public.communities
  for select using (visibility = 'public' or auth.uid() is not null);

drop policy "read community members" on public.community_members;
create policy "read public or own community memberships" on public.community_members
  for select using (
    user_id = auth.uid()
    or public.is_community_moderator(community_id)
    or exists (select 1 from public.communities c
      where c.id = community_members.community_id and c.visibility = 'public')
  );
drop policy "join as self" on public.community_members;
create policy "join public communities as self" on public.community_members
  for insert to authenticated with check (
    user_id = auth.uid()
    and public.can_participate()
    and exists (select 1 from public.communities c
      where c.id = community_members.community_id and c.visibility = 'public')
  );
revoke insert on public.community_members from anon, authenticated;
grant insert (community_id,user_id) on public.community_members to authenticated;

create policy "read own or moderated community join requests"
  on public.community_join_requests for select to authenticated using (
    user_id = auth.uid() or public.is_community_moderator(community_id)
  );

drop policy "read visible posts" on public.posts;
create policy "read visible community posts" on public.posts for select using (
  public.is_admin()
  or (
    moderation_status = 'visible'
    and public.can_view_student(author_id)
    and not public.is_muted_by_viewer(author_id)
    and public.can_view_community_feed(community_id)
  )
);

create function public.guard_private_community_post_media()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.community_id is not null and exists (
    select 1 from public.communities c
    where c.id = new.community_id and c.visibility = 'private'
  ) then
    if new.media_url is not null then
      raise exception 'Private community posts must use protected media storage.';
    end if;
    if new.media_path is not null and
      new.media_path not like new.community_id::text || '/' || auth.uid()::text || '/%' then
      raise exception 'Private community media must belong to this post author and community.';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_private_community_post_media
  before insert or update of community_id,media_url,media_path on public.posts
  for each row execute function public.guard_private_community_post_media();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'private-community-media','private-community-media',false,5242880,
  array['image/jpeg','image/png','image/webp','image/gif']
)
on conflict (id) do nothing;
do $$
begin
  if not exists (select 1 from storage.buckets
    where id='private-community-media' and public=false) then
    raise exception 'The private community media bucket must be private.';
  end if;
end;
$$;

create function public.can_read_private_community_media(target_path text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare folders text[]; target_community_id uuid;
begin
  folders := storage.foldername(target_path);
  if array_length(folders,1) <> 2 then return false; end if;
  begin target_community_id := folders[1]::uuid;
  exception when invalid_text_representation then return false; end;
  return public.is_admin() or public.is_community_member(target_community_id);
end;
$$;

create function public.can_upload_private_community_media(target_path text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare folders text[]; target_community_id uuid;
begin
  if auth.uid() is null then return false; end if;
  folders := storage.foldername(target_path);
  if array_length(folders,1) <> 2 or folders[2] <> auth.uid()::text then return false; end if;
  begin target_community_id := folders[1]::uuid;
  exception when invalid_text_representation then return false; end;
  return public.is_community_member(target_community_id) and public.can_participate();
end;
$$;

create policy "read private community media as a member" on storage.objects
  for select to authenticated using (
    bucket_id = 'private-community-media'
    and public.can_read_private_community_media(name)
  );
create policy "upload private community media as a member" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'private-community-media'
    and public.can_upload_private_community_media(name)
  );
create policy "delete own private community media" on storage.objects
  for delete to authenticated using (
    bucket_id = 'private-community-media'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create or replace function public.get_poll_details(target_post_ids uuid[])
returns table (
  post_id uuid, ends_at timestamptz, option_id uuid, option_text text,
  option_position smallint, vote_count bigint, total_votes bigint,
  viewer_option_id uuid, results_visible boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if target_post_ids is null then return; end if;
  if cardinality(target_post_ids) > 50 then raise exception 'Request poll details for at most 50 posts.'; end if;
  return query
  with visible_polls as (
    select p.id, p.community_id, pp.ends_at
    from public.posts p join public.post_polls pp on pp.post_id = p.id
    where p.id = any(target_post_ids)
      and (
        public.is_admin()
        or (p.moderation_status = 'visible'
          and public.can_view_student(p.author_id)
          and not public.is_muted_by_viewer(p.author_id)
          and public.can_view_community_feed(p.community_id))
      )
  ),
  my_votes as (
    select v.post_id, v.option_id from public.poll_votes v
    where v.voter_id = auth.uid() and v.post_id = any(target_post_ids)
  ),
  option_counts as (
    select v.post_id, v.option_id, count(*)::bigint as vote_count
    from public.poll_votes v where v.post_id = any(target_post_ids)
    group by v.post_id, v.option_id
  ),
  poll_totals as (
    select v.post_id, count(*)::bigint as total_votes
    from public.poll_votes v where v.post_id = any(target_post_ids)
    group by v.post_id
  )
  select visible_polls.id, visible_polls.ends_at, options.id, options.label,
    options.position,
    case when my_votes.option_id is not null or visible_polls.ends_at <= now()
      then coalesce(option_counts.vote_count,0) else null end,
    case when my_votes.option_id is not null or visible_polls.ends_at <= now()
      then coalesce(poll_totals.total_votes,0) else null end,
    my_votes.option_id, my_votes.option_id is not null or visible_polls.ends_at <= now()
  from visible_polls
  join public.poll_options options on options.post_id = visible_polls.id
  left join my_votes on my_votes.post_id = visible_polls.id
  left join option_counts on option_counts.post_id = options.post_id and option_counts.option_id = options.id
  left join poll_totals on poll_totals.post_id = options.post_id
  order by visible_polls.id, options.position;
end;
$$;

create or replace function public.cast_poll_vote(target_post_id uuid, target_option_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare poll_ends_at timestamptz; poll_author uuid; post_status text; post_community_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to vote.'; end if;
  if not public.can_participate() then raise exception 'This account cannot vote right now.'; end if;
  select polls.ends_at, posts.author_id, posts.moderation_status, posts.community_id
    into poll_ends_at, poll_author, post_status, post_community_id
    from public.post_polls polls join public.posts posts on posts.id = polls.post_id
    where polls.post_id = target_post_id for update of polls;
  if poll_ends_at is null then raise exception 'This poll is no longer available.'; end if;
  if poll_ends_at <= now() then raise exception 'This poll has closed.'; end if;
  if post_status <> 'visible' or not public.can_view_student(poll_author)
    or public.is_muted_by_viewer(poll_author)
    or not public.can_view_community_feed(post_community_id) then
    raise exception 'This poll is not available to your account.';
  end if;
  if not exists (select 1 from public.poll_options
    where id = target_option_id and post_id = target_post_id) then
    raise exception 'Choose an answer from this poll.';
  end if;
  insert into public.poll_votes(post_id,voter_id,option_id)
    values (target_post_id,auth.uid(),target_option_id)
    on conflict (post_id,voter_id) do update set option_id=excluded.option_id,created_at=now();
end;
$$;

create or replace function public.create_quote_post(
  post_body text, quoted_post_id uuid, content_warning text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_post_id uuid; source_author uuid; source_status text; source_community_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to quote a post.'; end if;
  if not public.can_participate() then raise exception 'This account cannot publish right now.'; end if;
  if char_length(btrim(coalesce(post_body,''))) not between 1 and 2000 then
    raise exception 'Add a comment of up to 2,000 characters to your quote.';
  end if;
  if char_length(coalesce(content_warning,'')) > 160 then raise exception 'Keep the content note within 160 characters.'; end if;
  select posts.author_id, posts.moderation_status, posts.community_id
    into source_author, source_status, source_community_id
    from public.posts where posts.id = quoted_post_id for key share;
  if source_author is null or source_status <> 'visible'
    or not public.can_view_student(source_author)
    or public.is_muted_by_viewer(source_author)
    or not public.can_view_community_feed(source_community_id)
    or exists (select 1 from public.communities c
      where c.id = source_community_id and c.visibility = 'private') then
    raise exception 'This post is not available to quote.';
  end if;
  insert into public.posts(author_id,body,category,content_warning,quote_post_id,is_quote)
    values (auth.uid(),btrim(post_body),'post',nullif(btrim(content_warning),''),quoted_post_id,true)
    returning id into new_post_id;
  return new_post_id;
end;
$$;

create or replace function public.get_quote_details(target_post_ids uuid[])
returns table (
  post_id uuid, quote_count bigint, viewer_quoted boolean, quoted_post_id uuid,
  quoted_body text, quoted_category text, quoted_is_quote boolean,
  quoted_content_warning text, quoted_media_url text, quoted_media_path text,
  quoted_created_at timestamptz, quoted_author_id uuid, quoted_username text,
  quoted_display_name text, quoted_avatar_seed text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if target_post_ids is null then return; end if;
  if cardinality(target_post_ids) > 50 then raise exception 'Request quote details for at most 50 posts.'; end if;
  return query
  with visible_posts as (
    select p.id,p.author_id,p.quote_post_id
    from public.posts p where p.id = any(target_post_ids)
      and (
        public.is_admin()
        or (p.moderation_status = 'visible'
          and public.can_view_student(p.author_id)
          and not public.is_muted_by_viewer(p.author_id)
          and public.can_view_community_feed(p.community_id))
      )
  ),
  quote_counts as (
    select q.quote_post_id,count(*)::bigint as total
    from public.posts q
    where q.quote_post_id = any(target_post_ids)
      and q.moderation_status = 'visible'
      and (public.is_admin() or (
        public.can_view_student(q.author_id)
        and not public.is_muted_by_viewer(q.author_id)
        and public.can_view_community_feed(q.community_id)))
    group by q.quote_post_id
  ),
  viewer_quotes as (
    select distinct q.quote_post_id from public.posts q
    where q.quote_post_id = any(target_post_ids)
      and q.author_id = auth.uid() and q.moderation_status = 'visible'
      and public.can_view_community_feed(q.community_id)
  )
  select visible_posts.id,coalesce(quote_counts.total,0),
    viewer_quotes.quote_post_id is not null,visible_posts.quote_post_id,
    source.body,source.category,source.is_quote,source.content_warning,
    source.media_url,source.media_path,source.created_at,
    author.id,author.username,author.display_name,author.avatar_seed
  from visible_posts
  left join quote_counts on quote_counts.quote_post_id = visible_posts.id
  left join viewer_quotes on viewer_quotes.quote_post_id = visible_posts.id
  left join lateral (
    select p.id,p.author_id,p.body,p.category,p.is_quote,p.content_warning,p.media_url,p.media_path,p.created_at
    from public.posts p where p.id = visible_posts.quote_post_id
      and (
        public.is_admin()
        or (p.moderation_status = 'visible'
          and public.can_view_student(p.author_id)
          and not public.is_muted_by_viewer(p.author_id)
          and public.can_view_community_feed(p.community_id))
      )
      and not exists (select 1 from public.communities c
        where c.id = p.community_id and c.visibility = 'private')
  ) source on true
  left join public.profiles author on author.id = source.author_id
  order by visible_posts.id;
end;
$$;

revoke all on function public.is_community_member(uuid),
  public.can_view_community_feed(uuid),
  public.list_communities(),
  public.get_community_by_slug(text),
  public.create_community_with_visibility(text,text,text,text,text),
  public.update_community_settings(uuid,text,text,text,text),
  public.request_community_membership(uuid),
  public.cancel_community_membership_request(uuid),
  public.get_community_join_requests(uuid),
  public.resolve_community_join_request(uuid,boolean),
  public.can_read_private_community_media(text),
  public.can_upload_private_community_media(text)
  from public, anon, authenticated;
grant execute on function public.is_community_member(uuid),
  public.can_view_community_feed(uuid),
  public.list_communities(),
  public.get_community_by_slug(text),
  public.can_read_private_community_media(text)
  to anon, authenticated;
grant execute on function public.create_community_with_visibility(text,text,text,text,text),
  public.update_community_settings(uuid,text,text,text,text),
  public.request_community_membership(uuid),
  public.cancel_community_membership_request(uuid),
  public.get_community_join_requests(uuid),
  public.resolve_community_join_request(uuid,boolean),
  public.can_upload_private_community_media(text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
