-- Apply to a new Supabase project using the SQL editor or Supabase CLI.
-- Private email/phone/password data stays in Supabase Auth, never public profiles.
begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,48}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_seed text not null,
  bio text not null default '' check (char_length(bio) <= 240),
  school text not null default 'RUN campus' check (char_length(school) between 1 and 100),
  created_at timestamptz not null default now()
);

create table public.moderators (
  user_id uuid primary key references public.profiles(id) on delete cascade
);

create table public.account_restrictions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  reason text not null,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 2000),
  category text not null default 'post' check (category in ('post', 'confession', 'question')),
  content_warning text check (char_length(content_warning) <= 160),
  media_url text check (media_url is null or media_url ~ '^https://'),
  created_at timestamptz not null default now(),
  check (char_length(btrim(body)) > 0 or media_url is not null)
);

create index posts_created_at_idx on public.posts(created_at desc);
create index posts_author_idx on public.posts(author_id, created_at desc);
create index posts_category_idx on public.posts(category, created_at desc);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index comments_post_idx on public.comments(post_id, created_at);

create table public.likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index likes_user_idx on public.likes(user_id);

create table public.bookmarks (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index bookmarks_user_idx on public.bookmarks(user_id);

create table public.reposts (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index reposts_user_idx on public.reposts(user_id);

create table public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index follows_following_idx on public.follows(following_id);

create table public.communities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,80}$'),
  description text not null default '' check (char_length(description) <= 400),
  created_at timestamptz not null default now()
);
create table public.community_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index community_members_user_idx on public.community_members(user_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete set null,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);
create index reports_pending_idx on public.reports(status, created_at);
create index reports_reporter_idx on public.reports(reporter_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('like', 'comment', 'follow', 'repost')),
  post_id uuid references public.posts(id) on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_recipient_idx on public.notifications(recipient_id, created_at desc);
create index notifications_actor_idx on public.notifications(actor_id);

create function public.handle_new_student()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  alias text;
begin
  alias := (array['Shadow','Cosmic','Velvet','Echo','Nova','Midnight','Orbit','Indigo'])[1 + floor(random() * 8)::int];
  insert into public.profiles(id,username,display_name,avatar_seed,school)
  values (
    new.id,
    lower(alias) || '_' || replace(new.id::text, '-', ''),
    alias,
    replace(gen_random_uuid()::text, '-', ''),
    left(coalesce(nullif(btrim(new.raw_user_meta_data->>'school'), ''), 'RUN campus'), 100)
  );
  return new;
end;
$$;

create trigger on_student_created after insert on auth.users
for each row execute function public.handle_new_student();

-- Moderators are provisioned by an operator, never by user metadata or client writes.
create function public.is_moderator()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.moderators where user_id = auth.uid());
$$;

create function public.can_participate()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not exists(
    select 1 from public.account_restrictions
    where user_id = auth.uid() and (expires_at is null or expires_at > now())
  );
$$;

-- Basic server-side posting limits. Configure Supabase Auth's own rate limits too.
create function public.check_content_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recent_count integer;
begin
  -- Serialize one student's submissions to make concurrent requests respect limits.
  perform pg_advisory_xact_lock(hashtextextended(new.author_id::text, 0));
  if TG_TABLE_NAME = 'posts' then
    select count(*) into recent_count from public.posts
      where author_id = new.author_id and created_at > now() - interval '1 hour';
    if recent_count >= 20 then raise exception 'Posting limit reached. Please try again later.'; end if;
  else
    select count(*) into recent_count from public.comments
      where author_id = new.author_id and created_at > now() - interval '1 hour';
    if recent_count >= 60 then raise exception 'Reply limit reached. Please try again later.'; end if;
  end if;
  if new.body ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
    raise exception 'Remove email addresses before posting. Do not publish personal contact information.';
  end if;
  return new;
end;
$$;
create trigger posts_submission_guard before insert on public.posts for each row execute function public.check_content_submission();
create trigger comments_submission_guard before insert on public.comments for each row execute function public.check_content_submission();

create function public.notify_social_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare recipient uuid; actor uuid; related_post uuid; notification_kind text;
begin
  if TG_TABLE_NAME = 'follows' then
    recipient := new.following_id; actor := new.follower_id; notification_kind := 'follow';
  else
    select author_id into recipient from public.posts where id = new.post_id;
    related_post := new.post_id;
    if TG_TABLE_NAME = 'comments' then actor := new.author_id; notification_kind := 'comment';
    elsif TG_TABLE_NAME = 'likes' then actor := new.user_id; notification_kind := 'like';
    else actor := new.user_id; notification_kind := 'repost';
    end if;
  end if;
  if recipient is distinct from actor and recipient is not null then
    insert into public.notifications(recipient_id,actor_id,kind,post_id)
    values(recipient,actor,notification_kind,related_post);
  end if;
  return new;
end;
$$;
create trigger like_notification after insert on public.likes for each row execute function public.notify_social_activity();
create trigger comment_notification after insert on public.comments for each row execute function public.notify_social_activity();
create trigger follow_notification after insert on public.follows for each row execute function public.notify_social_activity();
create trigger repost_notification after insert on public.reposts for each row execute function public.notify_social_activity();

alter table public.profiles enable row level security;
alter table public.moderators enable row level security;
alter table public.account_restrictions enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;
alter table public.bookmarks enable row level security;
alter table public.reposts enable row level security;
alter table public.follows enable row level security;
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;

-- Explicit privileges: the public API cannot alter IDs, notification actors, or roles.
revoke all on public.profiles, public.moderators, public.account_restrictions,
  public.posts, public.comments, public.likes, public.bookmarks, public.reposts,
  public.follows, public.communities, public.community_members, public.reports,
  public.notifications from anon, authenticated;

grant select on public.profiles, public.posts, public.comments, public.likes,
  public.reposts, public.follows, public.communities, public.community_members to anon, authenticated;
grant select on public.bookmarks, public.reports, public.notifications to authenticated;
-- Public feed embeds this relation; RLS still hides every saved post from guests.
grant select on public.bookmarks to anon;
grant update(display_name,bio,school) on public.profiles to authenticated;
grant insert(author_id,body,category,content_warning,media_url) on public.posts to authenticated;
grant delete on public.posts to authenticated;
grant insert(post_id,author_id,body) on public.comments to authenticated;
grant delete on public.comments to authenticated;
grant insert(post_id,user_id),delete on public.likes, public.bookmarks, public.reposts to authenticated;
grant insert(follower_id,following_id),delete on public.follows to authenticated;
grant insert(community_id,user_id),delete on public.community_members to authenticated;
grant insert(post_id,reporter_id,reason) on public.reports to authenticated;
grant update(read) on public.notifications to authenticated;

create policy "public anonymous profiles" on public.profiles for select using (true);
create policy "edit own public profile" on public.profiles for update to authenticated using(id = auth.uid()) with check(id = auth.uid() and public.can_participate());
create policy "read public posts" on public.posts for select using(true);
create policy "create own posts" on public.posts for insert to authenticated with check(author_id = auth.uid() and public.can_participate());
create policy "delete own posts" on public.posts for delete to authenticated using(author_id = auth.uid());
create policy "read comments" on public.comments for select using(true);
create policy "create own comments" on public.comments for insert to authenticated with check(author_id = auth.uid() and public.can_participate());
create policy "delete own comments" on public.comments for delete to authenticated using(author_id = auth.uid());
create policy "read likes" on public.likes for select using(true);
create policy "like as self" on public.likes for insert to authenticated with check(user_id = auth.uid() and public.can_participate());
create policy "unlike as self" on public.likes for delete to authenticated using(user_id = auth.uid());
create policy "read own bookmarks" on public.bookmarks for select to authenticated using(user_id = auth.uid());
create policy "save as self" on public.bookmarks for insert to authenticated with check(user_id = auth.uid() and public.can_participate());
create policy "unsave as self" on public.bookmarks for delete to authenticated using(user_id = auth.uid());
create policy "read reposts" on public.reposts for select using(true);
create policy "repost as self" on public.reposts for insert to authenticated with check(user_id = auth.uid() and public.can_participate());
create policy "undo own repost" on public.reposts for delete to authenticated using(user_id = auth.uid());
create policy "read follows" on public.follows for select using(true);
create policy "follow as self" on public.follows for insert to authenticated with check(follower_id = auth.uid() and public.can_participate());
create policy "unfollow as self" on public.follows for delete to authenticated using(follower_id = auth.uid());
create policy "read communities" on public.communities for select using(true);
create policy "read community members" on public.community_members for select using(true);
create policy "join as self" on public.community_members for insert to authenticated with check(user_id = auth.uid() and public.can_participate());
create policy "leave as self" on public.community_members for delete to authenticated using(user_id = auth.uid());
create policy "send reports as self" on public.reports for insert to authenticated with check(reporter_id = auth.uid() and status = 'pending');
create policy "read own reports or moderate" on public.reports for select to authenticated using(reporter_id = auth.uid() or public.is_moderator());
create policy "read own notifications" on public.notifications for select to authenticated using(recipient_id = auth.uid());
create policy "mark own notifications read" on public.notifications for update to authenticated using(recipient_id = auth.uid()) with check(recipient_id = auth.uid());

revoke all on function public.handle_new_student(), public.check_content_submission(),
  public.notify_social_activity(), public.is_moderator(), public.can_participate() from public;
grant execute on function public.is_moderator(), public.can_participate() to authenticated;

-- These are real initial communities, not example users or fabricated activity.
insert into public.communities(name,slug,description) values
  ('Campus Gist','campus-gist','Everyday campus conversations. Keep personal details out of it.'),
  ('Relationship Corner','relationship-corner','Honest questions, relationship stories, and considerate advice.'),
  ('Academic Hub','academic-hub','Study support, course experiences, and academic encouragement.'),
  ('Confession Room','confession-room','A place for personal stories without exposing other people.'),
  ('Entertainment','entertainment','Music, films, culture, and the things you cannot stop talking about.'),
  ('General Discussions','general-discussions','The conversations that do not fit anywhere else.');

-- Public post media only. Do not use this bucket for private messages or reports.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('post-media','post-media',true,5242880,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;

create policy "upload own public post media" on storage.objects for insert to authenticated
with check(bucket_id = 'post-media' and (storage.foldername(name))[1] = auth.uid()::text and public.can_participate());
create policy "delete own public post media" on storage.objects for delete to authenticated
using(bucket_id = 'post-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read own media for cleanup" on storage.objects for select to authenticated
using(bucket_id = 'post-media' and (storage.foldername(name))[1] = auth.uid()::text);

commit;
