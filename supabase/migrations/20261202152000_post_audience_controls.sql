-- Per-post audience controls. All post-linked reads and protected media use
-- one authorization function so feeds, replies, polls, quotes, and storage
-- cannot disagree about who may see a followers-only post.
begin;

alter table public.posts
  add column audience text not null default 'everyone'
    check (audience in ('everyone', 'followers')),
  add constraint posts_community_audience_check
    check (community_id is null or audience = 'everyone');
grant insert(audience) on public.posts to authenticated;

create function public.can_view_post(target_post_id uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  post_author uuid;
  post_status text;
  post_community_id uuid;
  post_audience text;
begin
  select post.author_id, post.moderation_status, post.community_id, post.audience
    into post_author, post_status, post_community_id, post_audience
  from public.posts post
  where post.id = target_post_id;

  if post_author is null then return false; end if;
  if public.is_admin() then return true; end if;
  if post_status <> 'visible'
    or not public.can_view_student(post_author)
    or public.is_muted_by_viewer(post_author)
    or not public.can_view_community_feed(post_community_id) then
    return false;
  end if;

  if post_audience = 'followers'
    and post_author <> auth.uid()
    and not exists (
      select 1 from public.follows
      where follower_id = auth.uid() and following_id = post_author
    ) then
    return false;
  end if;
  return true;
end;
$$;
revoke all on function public.can_view_post(uuid) from public;
grant execute on function public.can_view_post(uuid) to anon, authenticated;

drop policy "read visible community posts" on public.posts;
create policy "read posts available to viewer" on public.posts
  for select using (public.can_view_post(id));

drop policy "create own posts" on public.posts;
create policy "create own posts with audience" on public.posts
  for insert to authenticated with check (
    author_id = auth.uid()
    and public.can_participate()
    and audience in ('everyone', 'followers')
    and (community_id is null or audience = 'everyone')
    and (
      community_id is null
      or exists (
        select 1 from public.community_members member
        where member.community_id = posts.community_id and member.user_id = auth.uid()
      )
    )
  );

drop policy "read visible comments" on public.comments;
create policy "read comments on available posts" on public.comments
  for select using (
    public.is_admin()
    or (
      moderation_status = 'visible'
      and public.can_view_student(author_id)
      and not public.is_muted_by_viewer(author_id)
      and public.can_view_post(post_id)
    )
  );

drop policy "create own comments on visible posts" on public.comments;
create policy "create comments on available posts" on public.comments
  for insert to authenticated with check (
    author_id = auth.uid()
    and public.can_participate()
    and public.can_view_post(post_id)
  );

drop policy "edit own visible comments" on public.comments;
create policy "edit own comments on available posts" on public.comments
  for update to authenticated
  using (
    author_id = auth.uid()
    and moderation_status = 'visible'
    and public.can_participate()
    and public.can_view_post(post_id)
  )
  with check (
    author_id = auth.uid()
    and moderation_status = 'visible'
    and public.can_participate()
    and public.can_view_post(post_id)
  );

drop policy "read likes on visible posts" on public.likes;
create policy "read likes on available posts" on public.likes
  for select using (
    public.can_view_student(user_id)
    and not public.is_muted_by_viewer(user_id)
    and public.can_view_post(post_id)
  );
drop policy "like visible posts as self" on public.likes;
create policy "like available posts as self" on public.likes
  for insert to authenticated with check (
    user_id = auth.uid()
    and public.can_participate()
    and public.can_view_post(post_id)
  );

drop policy "read reposts on visible posts" on public.reposts;
create policy "read reposts on available posts" on public.reposts
  for select using (
    public.can_view_student(user_id)
    and not public.is_muted_by_viewer(user_id)
    and public.can_view_post(post_id)
  );
drop policy "repost visible posts as self" on public.reposts;
create policy "repost available posts as self" on public.reposts
  for insert to authenticated with check (
    user_id = auth.uid()
    and public.can_participate()
    and public.can_view_post(post_id)
  );

drop policy "save visible posts as self" on public.bookmarks;
create policy "save available posts as self" on public.bookmarks
  for insert to authenticated with check (
    user_id = auth.uid()
    and public.can_participate()
    and public.can_view_post(post_id)
  );

drop policy "read protected media as owner follower or admin" on storage.objects;
create policy "read protected media for available posts" on storage.objects
  for select to authenticated using (
    bucket_id = 'protected-post-media'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.posts
        where posts.media_path = storage.objects.name
          and public.can_view_post(posts.id)
      )
    )
  );

create or replace function public.check_post_media_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  private_community boolean := false;
  expected_bucket text;
  folders text[];
begin
  select exists (
    select 1 from public.communities community
    where community.id = new.community_id and community.visibility = 'private'
  ) into private_community;

  if new.media_path is null then
    if new.media_url is not null and (
      public.is_private_account(new.author_id)
      or new.audience = 'followers'
      or private_community
    ) then
      raise exception 'Restricted post media must use protected storage.';
    end if;
    return new;
  end if;

  if new.media_url is not null then
    raise exception 'Protected media must use private storage.';
  end if;

  folders := storage.foldername(new.media_path);
  if private_community then
    expected_bucket := 'private-community-media';
    if coalesce(array_length(folders, 1), 0) <> 2
      or folders[1] <> new.community_id::text
      or folders[2] <> new.author_id::text then
      raise exception 'Private community media must belong to this post author and community.';
    end if;
  elsif public.is_private_account(new.author_id) or new.audience = 'followers' then
    expected_bucket := 'protected-post-media';
    if coalesce(array_length(folders, 1), 0) <> 1
      or folders[1] <> new.author_id::text then
      raise exception 'Protected media must use your private post-media folder.';
    end if;
  else
    raise exception 'Open posts must use the public post-media bucket.';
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
drop trigger posts_media_visibility_guard on public.posts;
create trigger posts_media_visibility_guard
  before insert or update of media_url,media_path,author_id,community_id,audience
  on public.posts for each row execute function public.check_post_media_visibility();

drop function public.create_poll_post(text, text[], integer, text);
create function public.create_poll_post(
  post_body text,
  option_labels text[],
  duration_hours integer default 24,
  content_warning text default null,
  post_audience text default 'everyone'
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_post_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to create a poll.'; end if;
  if not public.can_participate() then raise exception 'This account cannot publish right now.'; end if;
  if char_length(btrim(coalesce(post_body, ''))) not between 1 and 2000 then
    raise exception 'Add a question of up to 2,000 characters.';
  end if;
  if option_labels is null or cardinality(option_labels) not between 2 and 4 then
    raise exception 'A poll needs two to four answer choices.';
  end if;
  if exists (
    select 1 from unnest(option_labels) as choices(option_label)
    where option_label is null or char_length(btrim(option_label)) not between 1 and 80
  ) then raise exception 'Each poll choice must be between 1 and 80 characters.'; end if;
  if (
    select count(distinct lower(btrim(option_label)))
    from unnest(option_labels) as choices(option_label)
  ) <> cardinality(option_labels) then
    raise exception 'Poll choices must be different.';
  end if;
  if duration_hours not between 1 and 168 then
    raise exception 'Choose a poll duration between one hour and seven days.';
  end if;
  if char_length(coalesce(content_warning, '')) > 160 then
    raise exception 'Keep the content note within 160 characters.';
  end if;
  if post_audience not in ('everyone', 'followers') then
    raise exception 'Choose a valid poll audience.';
  end if;

  insert into public.posts(author_id, body, category, content_warning, audience)
  values (auth.uid(), btrim(post_body), 'poll', nullif(btrim(content_warning), ''), post_audience)
  returning id into new_post_id;
  insert into public.post_polls(post_id, ends_at)
  values (new_post_id, now() + duration_hours * interval '1 hour');
  insert into public.poll_options(post_id, label, position)
  select new_post_id, btrim(option_label), (ordinality - 1)::smallint
  from unnest(option_labels) with ordinality as choices(option_label, ordinality);
  return new_post_id;
end;
$$;
revoke all on function public.create_poll_post(text, text[], integer, text, text) from public, anon;
grant execute on function public.create_poll_post(text, text[], integer, text, text) to authenticated;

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
    select p.id, pp.ends_at
    from public.posts p join public.post_polls pp on pp.post_id = p.id
    where p.id = any(target_post_ids) and public.can_view_post(p.id)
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
      then coalesce(option_counts.vote_count, 0) else null end,
    case when my_votes.option_id is not null or visible_polls.ends_at <= now()
      then coalesce(poll_totals.total_votes, 0) else null end,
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
declare poll_ends_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign in to vote.'; end if;
  if not public.can_participate() then raise exception 'This account cannot vote right now.'; end if;
  select polls.ends_at into poll_ends_at
  from public.post_polls polls
  where polls.post_id = target_post_id for update;
  if poll_ends_at is null then raise exception 'This poll is no longer available.'; end if;
  if poll_ends_at <= now() then raise exception 'This poll has closed.'; end if;
  if not public.can_view_post(target_post_id) then
    raise exception 'This poll is not available to your account.';
  end if;
  if not exists (
    select 1 from public.poll_options
    where id = target_option_id and post_id = target_post_id
  ) then raise exception 'Choose an answer from this poll.'; end if;
  insert into public.poll_votes(post_id, voter_id, option_id)
  values (target_post_id, auth.uid(), target_option_id)
  on conflict (post_id, voter_id) do update
    set option_id = excluded.option_id, created_at = now();
end;
$$;

drop function public.create_quote_post(text, uuid, text);
create function public.create_quote_post(
  post_body text,
  quoted_post_id uuid,
  content_warning text default null,
  post_audience text default 'everyone'
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_post_id uuid;
  source_community_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to quote a post.'; end if;
  if not public.can_participate() then raise exception 'This account cannot publish right now.'; end if;
  if char_length(btrim(coalesce(post_body, ''))) not between 1 and 2000 then
    raise exception 'Add a comment of up to 2,000 characters to your quote.';
  end if;
  if char_length(coalesce(content_warning, '')) > 160 then
    raise exception 'Keep the content note within 160 characters.';
  end if;
  if post_audience not in ('everyone', 'followers') then
    raise exception 'Choose a valid quote audience.';
  end if;
  select post.community_id into source_community_id
  from public.posts post
  where post.id = quoted_post_id and public.can_view_post(post.id)
  for key share;
  if not found then raise exception 'This post is not available to quote.'; end if;
  if exists (
    select 1 from public.communities community
    where community.id = source_community_id and community.visibility = 'private'
  ) then raise exception 'Private community posts cannot be quoted outside their community.'; end if;

  insert into public.posts(author_id, body, category, content_warning, quote_post_id, is_quote, audience)
  values (auth.uid(), btrim(post_body), 'post', nullif(btrim(content_warning), ''), quoted_post_id, true, post_audience)
  returning id into new_post_id;
  return new_post_id;
end;
$$;
revoke all on function public.create_quote_post(text, uuid, text, text) from public, anon;
grant execute on function public.create_quote_post(text, uuid, text, text) to authenticated;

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
    select p.id, p.quote_post_id
    from public.posts p
    where p.id = any(target_post_ids) and public.can_view_post(p.id)
  ),
  quote_counts as (
    select q.quote_post_id, count(*)::bigint as total
    from public.posts q
    where q.quote_post_id = any(target_post_ids) and public.can_view_post(q.id)
    group by q.quote_post_id
  ),
  viewer_quotes as (
    select distinct q.quote_post_id
    from public.posts q
    where q.quote_post_id = any(target_post_ids)
      and q.author_id = auth.uid()
      and q.moderation_status = 'visible'
      and public.can_view_post(q.id)
  )
  select visible_posts.id, coalesce(quote_counts.total, 0),
    viewer_quotes.quote_post_id is not null, visible_posts.quote_post_id,
    source.body, source.category, source.is_quote, source.content_warning,
    source.media_url, source.media_path, source.created_at,
    author.id, author.username, author.display_name, author.avatar_seed
  from visible_posts
  left join quote_counts on quote_counts.quote_post_id = visible_posts.id
  left join viewer_quotes on viewer_quotes.quote_post_id = visible_posts.id
  left join lateral (
    select p.id, p.author_id, p.body, p.category, p.is_quote, p.content_warning,
      p.media_url, p.media_path, p.created_at
    from public.posts p
    where p.id = visible_posts.quote_post_id
      and public.can_view_post(p.id)
      and not exists (
        select 1 from public.communities community
        where community.id = p.community_id and community.visibility = 'private'
      )
  ) source on true
  left join public.profiles author on author.id = source.author_id
  order by visible_posts.id;
end;
$$;

revoke all on function public.get_quote_details(uuid[]) from public, anon, authenticated;
grant execute on function public.get_quote_details(uuid[]) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
