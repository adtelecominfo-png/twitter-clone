-- A quote is a normal feed post with a protected reference to its source.
-- Source content is returned only while the current viewer may still see it.
begin;

alter table public.posts
  add column is_quote boolean not null default false,
  add column quote_post_id uuid references public.posts(id) on delete set null,
  add constraint posts_not_self_quote check (quote_post_id is distinct from id),
  add constraint posts_quote_reference_kind check (is_quote or quote_post_id is null);
create index posts_quote_post_idx on public.posts(quote_post_id, created_at desc)
  where quote_post_id is not null;

create function public.create_quote_post(
  post_body text,
  quoted_post_id uuid,
  content_warning text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_post_id uuid;
  source_author uuid;
  source_status text;
begin
  if auth.uid() is null then raise exception 'Sign in to quote a post.'; end if;
  if not public.can_participate() then raise exception 'This account cannot publish right now.'; end if;
  if char_length(btrim(coalesce(post_body, ''))) not between 1 and 2000 then
    raise exception 'Add a comment of up to 2,000 characters to your quote.';
  end if;
  if char_length(coalesce(content_warning, '')) > 160 then
    raise exception 'Keep the content note within 160 characters.';
  end if;

  select posts.author_id, posts.moderation_status
  into source_author, source_status
  from public.posts
  where posts.id = quoted_post_id
  for key share;
  if source_author is null
    or source_status <> 'visible'
    or not public.can_view_student(source_author)
    or public.is_muted_by_viewer(source_author) then
    raise exception 'This post is not available to quote.';
  end if;

  insert into public.posts(author_id, body, category, content_warning, quote_post_id, is_quote)
  values (auth.uid(), btrim(post_body), 'post', nullif(btrim(content_warning), ''), quoted_post_id, true)
  returning id into new_post_id;
  return new_post_id;
end;
$$;

create function public.get_quote_details(target_post_ids uuid[])
returns table (
  post_id uuid,
  quote_count bigint,
  viewer_quoted boolean,
  quoted_post_id uuid,
  quoted_body text,
  quoted_category text,
  quoted_is_quote boolean,
  quoted_content_warning text,
  quoted_media_url text,
  quoted_media_path text,
  quoted_created_at timestamptz,
  quoted_author_id uuid,
  quoted_username text,
  quoted_display_name text,
  quoted_avatar_seed text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if target_post_ids is null then return; end if;
  if cardinality(target_post_ids) > 50 then
    raise exception 'Request quote details for at most 50 posts.';
  end if;

  return query
  with visible_posts as (
    select p.id, p.author_id, p.quote_post_id
    from public.posts p
    where p.id = any(target_post_ids)
      and (
        public.is_admin()
        or (
          p.moderation_status = 'visible'
          and public.can_view_student(p.author_id)
          and not public.is_muted_by_viewer(p.author_id)
        )
      )
  ),
  quote_counts as (
    select q.quote_post_id, count(*)::bigint as total
    from public.posts q
    where q.quote_post_id = any(target_post_ids)
      and q.moderation_status = 'visible'
      and public.can_view_student(q.author_id)
      and not public.is_muted_by_viewer(q.author_id)
    group by q.quote_post_id
  ),
  viewer_quotes as (
    select distinct q.quote_post_id
    from public.posts q
    where q.quote_post_id = any(target_post_ids)
      and q.author_id = auth.uid()
      and q.moderation_status = 'visible'
  )
  select
    visible_posts.id,
    coalesce(quote_counts.total, 0),
    viewer_quotes.quote_post_id is not null,
    visible_posts.quote_post_id,
    source.body,
    source.category,
    source.is_quote,
    source.content_warning,
    source.media_url,
    source.media_path,
    source.created_at,
    author.id,
    author.username,
    author.display_name,
    author.avatar_seed
  from visible_posts
  left join quote_counts on quote_counts.quote_post_id = visible_posts.id
  left join viewer_quotes on viewer_quotes.quote_post_id = visible_posts.id
  left join lateral (
    select p.id, p.author_id, p.body, p.category, p.is_quote, p.content_warning, p.media_url, p.media_path, p.created_at
    from public.posts p
    where p.id = visible_posts.quote_post_id
      and (
        public.is_admin()
        or (
          p.moderation_status = 'visible'
          and public.can_view_student(p.author_id)
          and not public.is_muted_by_viewer(p.author_id)
        )
      )
  ) source on true
  left join public.profiles author on author.id = source.author_id
  order by visible_posts.id;
end;
$$;

revoke all on function public.create_quote_post(text, uuid, text)
  from public, anon, authenticated;
revoke all on function public.get_quote_details(uuid[]) from public, anon, authenticated;
grant execute on function public.create_quote_post(text, uuid, text) to authenticated;
grant execute on function public.get_quote_details(uuid[]) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
