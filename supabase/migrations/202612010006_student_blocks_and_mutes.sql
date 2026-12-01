-- Private per-student safety controls. Blocking removes both directions of an
-- existing follow and prevents races with new follows or pending requests.
begin;

create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks(blocked_id, blocker_id);

create table public.user_mutes (
  muter_id uuid not null references public.profiles(id) on delete cascade,
  muted_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (muter_id, muted_id),
  check (muter_id <> muted_id)
);
create index user_mutes_muted_idx on public.user_mutes(muted_id, muter_id);

alter table public.user_blocks enable row level security;
alter table public.user_mutes enable row level security;
revoke all on public.user_blocks, public.user_mutes from anon, authenticated;
grant delete on public.user_blocks to authenticated;
grant select, delete on public.user_mutes to authenticated;
grant insert(blocker_id, blocked_id) on public.user_blocks to authenticated;
grant insert(muter_id, muted_id) on public.user_mutes to authenticated;

create policy "block another student" on public.user_blocks
  for insert to authenticated with check (blocker_id = auth.uid());
create policy "unblock own student" on public.user_blocks
  for delete to authenticated using (blocker_id = auth.uid());

create policy "read own mutes" on public.user_mutes
  for select to authenticated using (muter_id = auth.uid());
create policy "mute another student" on public.user_mutes
  for insert to authenticated with check (muter_id = auth.uid());
create policy "unmute own student" on public.user_mutes
  for delete to authenticated using (muter_id = auth.uid());

create or replace function public.is_blocked_between(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.user_blocks
    where (blocker_id = auth.uid() and blocked_id = target_profile_id)
       or (blocker_id = target_profile_id and blocked_id = auth.uid())
  );
$$;

create or replace function public.can_view_public_profile(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_profile_id = auth.uid()
    or (target_profile_id is not null and not public.is_blocked_between(target_profile_id));
$$;

create or replace function public.is_muted_by_viewer(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.user_mutes
    where muter_id = auth.uid() and muted_id = target_profile_id
  );
$$;

revoke all on function public.is_blocked_between(uuid),
  public.can_view_public_profile(uuid), public.is_muted_by_viewer(uuid)
  from public, anon, authenticated;
grant execute on function public.is_blocked_between(uuid),
  public.can_view_public_profile(uuid), public.is_muted_by_viewer(uuid)
  to anon, authenticated;

create or replace function public.my_safety_list(relationship_kind text)
returns table (
  profile_id uuid,
  username text,
  display_name text,
  avatar_seed text,
  created_at timestamptz
) language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to view your safety list.'; end if;
  if relationship_kind = 'blocked' then
    return query
      select p.id, p.username, p.display_name, p.avatar_seed, b.created_at
      from public.user_blocks b
      join public.profiles p on p.id = b.blocked_id
      where b.blocker_id = auth.uid()
      order by b.created_at desc;
  elsif relationship_kind = 'muted' then
    return query
      select p.id, p.username, p.display_name, p.avatar_seed, m.created_at
      from public.user_mutes m
      join public.profiles p on p.id = m.muted_id
      where m.muter_id = auth.uid()
      order by m.created_at desc;
  else
    raise exception 'Choose a supported safety list.';
  end if;
end;
$$;
revoke all on function public.my_safety_list(text) from public, anon, authenticated;
grant execute on function public.my_safety_list(text) to authenticated;

-- A shared pair lock makes block-vs-follow/request operations serialize. If a
-- follow wins first, blocking removes it; if blocking wins, the follow is denied.
create or replace function public.lock_student_safety_pair()
returns trigger language plpgsql security definer set search_path = '' as $$
declare first_student uuid; second_student uuid;
begin
  if tg_table_name = 'user_blocks' then
    first_student := new.blocker_id;
    second_student := new.blocked_id;
  elsif tg_table_name = 'user_mutes' then
    first_student := new.muter_id;
    second_student := new.muted_id;
  elsif tg_table_name = 'follows' then
    first_student := new.follower_id;
    second_student := new.following_id;
  else
    first_student := new.requester_id;
    second_student := new.target_id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    least(first_student::text, second_student::text) || ':' ||
    greatest(first_student::text, second_student::text), 0
  ));
  return new;
end;
$$;

create or replace function public.remove_follow_relationships_after_block()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and following_id = new.blocked_id)
     or (follower_id = new.blocked_id and following_id = new.blocker_id);
  delete from public.follow_requests
  where (requester_id = new.blocker_id and target_id = new.blocked_id)
     or (requester_id = new.blocked_id and target_id = new.blocker_id);
  return new;
end;
$$;
revoke all on function public.lock_student_safety_pair(),
  public.remove_follow_relationships_after_block() from public, anon, authenticated;

create trigger lock_block_pair before insert on public.user_blocks
  for each row execute function public.lock_student_safety_pair();
create trigger lock_mute_pair before insert on public.user_mutes
  for each row execute function public.lock_student_safety_pair();
create trigger lock_follow_pair before insert on public.follows
  for each row execute function public.lock_student_safety_pair();
create trigger lock_follow_request_pair before insert on public.follow_requests
  for each row execute function public.lock_student_safety_pair();
create trigger remove_follow_relationships_after_block
  after insert on public.user_blocks
  for each row execute function public.remove_follow_relationships_after_block();

create or replace function public.can_view_student(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_profile_id = auth.uid() or (
    not public.is_blocked_between(target_profile_id)
    and (
      not public.is_private_account(target_profile_id)
      or exists (
        select 1 from public.follows
        where follower_id = auth.uid() and following_id = target_profile_id
      )
    )
  );
$$;

create or replace function public.can_request_follow(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and target_profile_id <> auth.uid()
    and not public.is_blocked_between(target_profile_id)
    and public.is_private_account(target_profile_id)
    and not exists (
      select 1 from public.follows
      where follower_id = auth.uid() and following_id = target_profile_id
    );
$$;

create or replace function public.respond_to_follow_request(request_id uuid, accept_request boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare requester uuid;
begin
  select requester_id into requester
  from public.follow_requests
  where id = request_id and target_id = auth.uid();
  if requester is null then
    raise exception 'This follow request is no longer available.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    least(requester::text, auth.uid()::text) || ':' ||
    greatest(requester::text, auth.uid()::text), 0
  ));

  select requester_id into requester
  from public.follow_requests
  where id = request_id and target_id = auth.uid()
    and not public.is_blocked_between(requester)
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

drop policy "public anonymous profiles" on public.profiles;
create policy "public anonymous profiles" on public.profiles
  for select using (public.can_view_public_profile(id));

drop policy "read visible posts" on public.posts;
create policy "read visible posts" on public.posts
  for select using (
    public.is_admin()
    or (
      moderation_status = 'visible'
      and public.can_view_student(author_id)
      and not public.is_muted_by_viewer(author_id)
    )
  );

drop policy "read visible comments" on public.comments;
create policy "read visible comments" on public.comments
  for select using (
    public.is_admin()
    or (
      moderation_status = 'visible'
      and public.can_view_student(author_id)
      and not public.is_muted_by_viewer(author_id)
      and exists (
        select 1 from public.posts
        where posts.id = comments.post_id
          and posts.moderation_status = 'visible'
          and public.can_view_student(posts.author_id)
          and not public.is_muted_by_viewer(posts.author_id)
      )
    )
  );

drop policy "read likes on visible posts" on public.likes;
create policy "read likes on visible posts" on public.likes
  for select using (
    public.can_view_student(user_id)
    and not public.is_muted_by_viewer(user_id)
    and exists (
      select 1 from public.posts
      where posts.id = likes.post_id
        and posts.moderation_status = 'visible'
        and public.can_view_student(posts.author_id)
        and not public.is_muted_by_viewer(posts.author_id)
    )
  );

drop policy "read reposts on visible posts" on public.reposts;
create policy "read reposts on visible posts" on public.reposts
  for select using (
    public.can_view_student(user_id)
    and not public.is_muted_by_viewer(user_id)
    and exists (
      select 1 from public.posts
      where posts.id = reposts.post_id
        and posts.moderation_status = 'visible'
        and public.can_view_student(posts.author_id)
        and not public.is_muted_by_viewer(posts.author_id)
    )
  );

drop policy "follow public accounts as self" on public.follows;
create policy "follow public accounts as self" on public.follows
  for insert to authenticated with check (
    follower_id = auth.uid()
    and public.can_participate()
    and not public.is_private_account(following_id)
    and not public.is_blocked_between(following_id)
  );

drop policy "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications
  for select to authenticated using (
    recipient_id = auth.uid()
    and not public.is_blocked_between(actor_id)
    and not public.is_muted_by_viewer(actor_id)
  );

notify pgrst, 'reload schema';
commit;
