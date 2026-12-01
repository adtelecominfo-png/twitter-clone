-- Community-owned feeds and post targeting. Communities remain public in this
-- migration; private membership requires a separate, complete read-policy set.
begin;

alter table public.communities
  add column rules text not null default '' check (char_length(rules) <= 1000),
  add column created_by uuid references public.profiles(id) on delete cascade;
alter table public.community_members
  add column role text not null default 'member' check (role in ('member','moderator'));
alter table public.posts
  add column community_id uuid references public.communities(id) on delete cascade;
create index posts_community_created_idx on public.posts(community_id, created_at desc)
  where community_id is not null;

grant insert(community_id) on public.posts to authenticated;

drop policy "create own posts" on public.posts;
create policy "create own posts" on public.posts for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.can_participate()
    and (
      community_id is null
      or exists (
        select 1 from public.community_members m
        where m.community_id = posts.community_id and m.user_id = auth.uid()
      )
    )
  );

create function public.is_community_moderator(target_community_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.community_members
    where community_id = target_community_id
      and user_id = auth.uid()
      and role = 'moderator'
  );
$$;

create function public.create_community(
  community_name text, community_slug text,
  community_description text default '', community_rules text default ''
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
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
  select count(*) into created_recently from public.communities
    where created_by = owner_id and created_at > now() - interval '24 hours';
  if created_recently >= 3 then raise exception 'Community creation limit reached. Try again tomorrow.'; end if;
  insert into public.communities(name,slug,description,rules,created_by)
    values (btrim(community_name),community_slug,btrim(coalesce(community_description,'')),
      btrim(coalesce(community_rules,'')),owner_id)
    returning id into new_community_id;
  insert into public.community_members(community_id,user_id,role)
    values (new_community_id,owner_id,'moderator');
  return new_community_id;
end;
$$;

create function public.update_community_details(
  target_community_id uuid, community_name text,
  community_description text, community_rules text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_community_moderator(target_community_id) then
    raise exception 'Only community moderators can update its details.';
  end if;
  if char_length(btrim(coalesce(community_name,''))) not between 1 and 80
    or char_length(coalesce(community_description,'')) > 400
    or char_length(coalesce(community_rules,'')) > 1000 then
    raise exception 'Check the community name, description, and rules.';
  end if;
  update public.communities
    set name=btrim(community_name),
        description=btrim(coalesce(community_description,'')),
        rules=btrim(coalesce(community_rules,''))
    where id=target_community_id;
end;
$$;

create function public.create_community_poll_post(
  target_community_id uuid, post_body text, option_labels text[],
  duration_hours integer, content_warning text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_post_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to create a poll.'; end if;
  if not public.can_participate() then raise exception 'This account cannot publish right now.'; end if;
  if not exists(select 1 from public.community_members
    where community_id=target_community_id and user_id=auth.uid()) then
    raise exception 'Join this community before posting.';
  end if;
  new_post_id := public.create_poll_post(post_body, option_labels, duration_hours, content_warning);
  update public.posts set community_id=target_community_id where id=new_post_id and author_id=auth.uid();
  if not found then raise exception 'Could not place the poll in this community.'; end if;
  return new_post_id;
end;
$$;

revoke all on function public.is_community_moderator(uuid),
  public.create_community(text,text,text,text),
  public.update_community_details(uuid,text,text,text),
  public.create_community_poll_post(uuid,text,text[],integer,text) from public;
grant execute on function public.is_community_moderator(uuid) to anon, authenticated;
grant execute on function public.create_community(text,text,text,text),
  public.update_community_details(uuid,text,text,text),
  public.create_community_poll_post(uuid,text,text[],integer,text) to authenticated;

commit;
