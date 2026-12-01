-- Private account settings and follow approval. This migration is additive;
-- it never changes Auth identities or removes existing social data.
begin;

create table public.account_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  private_account boolean not null default false,
  show_sensitive_content boolean not null default false,
  notify_likes boolean not null default true,
  notify_comments boolean not null default true,
  notify_follows boolean not null default true,
  notify_reposts boolean not null default true,
  reduce_motion boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.account_preferences enable row level security;
revoke all on public.account_preferences from anon, authenticated;
grant select on public.account_preferences to authenticated;
grant insert(user_id,private_account,show_sensitive_content,notify_likes,notify_comments,notify_follows,notify_reposts,reduce_motion)
  on public.account_preferences to authenticated;
grant update(private_account,show_sensitive_content,notify_likes,notify_comments,notify_follows,notify_reposts,reduce_motion)
  on public.account_preferences to authenticated;
create policy "read own account preferences" on public.account_preferences
  for select to authenticated using (user_id = auth.uid());
create policy "create own account preferences" on public.account_preferences
  for insert to authenticated with check (user_id = auth.uid());
create policy "update own account preferences" on public.account_preferences
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.posts add column media_path text;
alter table public.posts drop constraint if exists posts_check;
alter table public.posts add constraint posts_text_or_media_check
  check (char_length(btrim(body)) > 0 or media_url is not null or media_path is not null);
grant insert(media_path) on public.posts to authenticated;

create table public.follow_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (requester_id, target_id),
  check (requester_id <> target_id)
);
create index follow_requests_target_idx on public.follow_requests(target_id, created_at desc);
alter table public.follow_requests enable row level security;
revoke all on public.follow_requests from anon, authenticated;
grant select on public.follow_requests to authenticated;
grant insert(requester_id,target_id), delete on public.follow_requests to authenticated;
create policy "read own follow requests" on public.follow_requests
  for select to authenticated using (requester_id = auth.uid() or target_id = auth.uid());
create policy "cancel own follow request" on public.follow_requests
  for delete to authenticated using (requester_id = auth.uid());

create or replace function public.is_private_account(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select preferences.private_account
    from public.account_preferences as preferences
    where preferences.user_id = target_profile_id
  ), false);
$$;

create or replace function public.can_view_student(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_profile_id = auth.uid()
    or not public.is_private_account(target_profile_id)
    or exists (
      select 1 from public.follows
      where follower_id = auth.uid() and following_id = target_profile_id
    );
$$;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('protected-post-media','protected-post-media',false,5242880,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;

drop policy "upload own public post media" on storage.objects;
create policy "upload public media for open accounts" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.can_participate()
    and not public.is_private_account(auth.uid())
  );
create policy "upload own protected post media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'protected-post-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.can_participate()
  );
create policy "read visible protected post media" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'protected-post-media'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.posts
        where posts.media_path = storage.objects.name
          and public.can_view_student(posts.author_id)
      )
    )
  );
create policy "delete own protected post media" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'protected-post-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create or replace function public.can_request_follow(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and target_profile_id <> auth.uid()
    and public.is_private_account(target_profile_id)
    and not exists (
      select 1 from public.follows
      where follower_id = auth.uid() and following_id = target_profile_id
    );
$$;

create policy "request to follow a protected account" on public.follow_requests
  for insert to authenticated
  with check (requester_id = auth.uid() and public.can_participate() and public.can_request_follow(target_id));

create or replace function public.respond_to_follow_request(request_id uuid, accept_request boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare requester uuid;
begin
  select requester_id into requester
  from public.follow_requests
  where id = request_id and target_id = auth.uid()
  for update;
  if requester is null then
    raise exception 'This follow request is no longer available.';
  end if;
  if accept_request then
    insert into public.follows(follower_id, following_id)
    values (requester, auth.uid())
    on conflict (follower_id, following_id) do nothing;
    if coalesce((
      select notify_follows from public.account_preferences where user_id = requester
    ), true) then
      insert into public.notifications(recipient_id, actor_id, kind)
      values (requester, auth.uid(), 'follow_accepted');
    end if;
  end if;
  delete from public.follow_requests
  where id = request_id and target_id = auth.uid();
end;
$$;

drop policy "read public posts" on public.posts;
create policy "read visible student posts" on public.posts
  for select using (public.can_view_student(author_id));
drop policy "read comments" on public.comments;
create policy "read comments on visible posts" on public.comments
  for select using (
    exists (
      select 1 from public.posts
      where posts.id = comments.post_id and public.can_view_student(posts.author_id)
    )
  );
drop policy "read likes" on public.likes;
create policy "read likes on visible posts" on public.likes
  for select using (
    exists (
      select 1 from public.posts
      where posts.id = likes.post_id and public.can_view_student(posts.author_id)
    )
  );
drop policy "read reposts" on public.reposts;
create policy "read reposts on visible posts" on public.reposts
  for select using (
    exists (
      select 1 from public.posts
      where posts.id = reposts.post_id and public.can_view_student(posts.author_id)
    )
  );

drop policy "create own comments" on public.comments;
create policy "create own comments on visible posts" on public.comments
  for insert to authenticated with check (
    author_id = auth.uid() and public.can_participate()
    and exists (
      select 1 from public.posts
      where posts.id = comments.post_id and public.can_view_student(posts.author_id)
    )
  );
drop policy "like as self" on public.likes;
create policy "like visible posts as self" on public.likes
  for insert to authenticated with check (
    user_id = auth.uid() and public.can_participate()
    and exists (
      select 1 from public.posts
      where posts.id = likes.post_id and public.can_view_student(posts.author_id)
    )
  );
drop policy "repost as self" on public.reposts;
create policy "repost visible posts as self" on public.reposts
  for insert to authenticated with check (
    user_id = auth.uid() and public.can_participate()
    and exists (
      select 1 from public.posts
      where posts.id = reposts.post_id and public.can_view_student(posts.author_id)
    )
  );
drop policy "save as self" on public.bookmarks;
create policy "save visible posts as self" on public.bookmarks
  for insert to authenticated with check (
    user_id = auth.uid() and public.can_participate()
    and exists (
      select 1 from public.posts
      where posts.id = bookmarks.post_id and public.can_view_student(posts.author_id)
    )
  );
drop policy "follow as self" on public.follows;
create policy "follow public accounts as self" on public.follows
  for insert to authenticated with check (
    follower_id = auth.uid() and public.can_participate()
    and not public.is_private_account(following_id)
  );

create or replace function public.check_post_media_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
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
    raise exception 'Protected accounts must upload images to private post storage.';
  end if;
  return new;
end;
$$;
create trigger posts_media_visibility_guard before insert or update of media_url,media_path,author_id on public.posts
  for each row execute function public.check_post_media_visibility();

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like', 'comment', 'follow', 'repost', 'follow_request', 'follow_accepted'));

create or replace function public.notify_social_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid;
  actor uuid;
  related_post uuid;
  notification_kind text;
  should_notify boolean;
begin
  if tg_table_name = 'follow_requests' then
    recipient := new.target_id;
    actor := new.requester_id;
    notification_kind := 'follow_request';
  elsif tg_table_name = 'follows' then
    recipient := new.following_id;
    actor := new.follower_id;
    notification_kind := 'follow';
  else
    select author_id into recipient from public.posts where id = new.post_id;
    related_post := new.post_id;
    if tg_table_name = 'comments' then actor := new.author_id; notification_kind := 'comment';
    elsif tg_table_name = 'likes' then actor := new.user_id; notification_kind := 'like';
    else actor := new.user_id; notification_kind := 'repost';
    end if;
  end if;

  select case notification_kind
    when 'like' then coalesce(preferences.notify_likes, true)
    when 'comment' then coalesce(preferences.notify_comments, true)
    when 'follow' then coalesce(preferences.notify_follows, true)
    when 'follow_request' then coalesce(preferences.notify_follows, true)
    when 'follow_accepted' then coalesce(preferences.notify_follows, true)
    when 'repost' then coalesce(preferences.notify_reposts, true)
    else true
  end into should_notify
  from (select 1) as singleton
  left join public.account_preferences as preferences on preferences.user_id = recipient;

  if recipient is distinct from actor and recipient is not null and should_notify then
    insert into public.notifications(recipient_id,actor_id,kind,post_id)
    values(recipient,actor,notification_kind,related_post);
  end if;
  return new;
end;
$$;

create trigger follow_request_notification after insert on public.follow_requests
  for each row execute function public.notify_social_activity();

create or replace function public.maintain_comment_thread()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  parent_author uuid;
  post_author uuid;
  should_notify boolean;
begin
  if tg_op = 'DELETE' then
    if old.parent_comment_id is not null then
      update public.comments set reply_count = greatest(0, reply_count - 1)
        where id = old.parent_comment_id;
    end if;
    return old;
  end if;
  if new.parent_comment_id is not null then
    update public.comments set reply_count = reply_count + 1
      where id = new.parent_comment_id;
    select c.author_id, p.author_id into parent_author, post_author
      from public.comments c join public.posts p on p.id = new.post_id
      where c.id = new.parent_comment_id;
    select coalesce(preferences.notify_comments, true) into should_notify
      from (select 1) as singleton
      left join public.account_preferences as preferences on preferences.user_id = parent_author;
    if parent_author is distinct from new.author_id
       and parent_author is distinct from post_author
       and should_notify then
      insert into public.notifications(recipient_id, actor_id, kind, post_id)
        values(parent_author, new.author_id, 'comment', new.post_id);
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.maintain_comment_thread() from public, anon, authenticated;

revoke all on function public.is_private_account(uuid), public.can_view_student(uuid),
  public.can_request_follow(uuid), public.respond_to_follow_request(uuid, boolean),
  public.check_post_media_visibility()
  from public, anon, authenticated;
grant execute on function public.is_private_account(uuid) to anon, authenticated;
grant execute on function public.can_view_student(uuid), public.can_request_follow(uuid),
  public.respond_to_follow_request(uuid, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
