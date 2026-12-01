-- Anonymous, single-choice polls. Vote identities are never readable through
-- the browser API; narrowly scoped functions expose only the viewer's choice
-- and aggregate results after they have voted or after the poll closes.
begin;

alter table public.posts drop constraint if exists posts_category_check;
alter table public.posts
  add constraint posts_category_check
  check (category in ('post', 'confession', 'question', 'poll'));

create table public.post_polls (
  post_id uuid primary key references public.posts(id) on delete cascade,
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.post_polls(post_id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  position smallint not null check (position between 0 and 3),
  unique (post_id, position),
  unique (id, post_id)
);
create unique index poll_options_unique_label_idx
  on public.poll_options(post_id, lower(btrim(label)));

create table public.poll_votes (
  post_id uuid not null references public.post_polls(post_id) on delete cascade,
  voter_id uuid not null references public.profiles(id) on delete cascade,
  option_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (post_id, voter_id),
  foreign key (option_id, post_id) references public.poll_options(id, post_id) on delete cascade
);
create index poll_votes_option_idx on public.poll_votes(post_id, option_id);

alter table public.post_polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;
revoke all on public.post_polls, public.poll_options, public.poll_votes
  from public, anon, authenticated;

create function public.create_poll_post(
  post_body text,
  option_labels text[],
  duration_hours integer default 24,
  content_warning text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_post_id uuid;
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

  insert into public.posts(author_id, body, category, content_warning)
  values (auth.uid(), btrim(post_body), 'poll', nullif(btrim(content_warning), ''))
  returning id into new_post_id;

  insert into public.post_polls(post_id, ends_at)
  values (new_post_id, now() + duration_hours * interval '1 hour');

  insert into public.poll_options(post_id, label, position)
  select new_post_id, btrim(option_label), (ordinality - 1)::smallint
  from unnest(option_labels) with ordinality as choices(option_label, ordinality);

  return new_post_id;
end;
$$;

create function public.get_poll_details(target_post_ids uuid[])
returns table (
  post_id uuid,
  ends_at timestamptz,
  option_id uuid,
  option_text text,
  option_position smallint,
  vote_count bigint,
  total_votes bigint,
  viewer_option_id uuid,
  results_visible boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if target_post_ids is null then return; end if;
  if cardinality(target_post_ids) > 50 then
    raise exception 'Request poll details for at most 50 posts.';
  end if;

  return query
  with visible_polls as (
    select p.id, pp.ends_at
    from public.posts p
    join public.post_polls pp on pp.post_id = p.id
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
  my_votes as (
    select v.post_id, v.option_id
    from public.poll_votes v
    where v.voter_id = auth.uid()
      and v.post_id = any(target_post_ids)
  ),
  option_counts as (
    select v.post_id, v.option_id, count(*)::bigint as vote_count
    from public.poll_votes v
    where v.post_id = any(target_post_ids)
    group by v.post_id, v.option_id
  ),
  poll_totals as (
    select v.post_id, count(*)::bigint as total_votes
    from public.poll_votes v
    where v.post_id = any(target_post_ids)
    group by v.post_id
  )
  select
    visible_polls.id,
    visible_polls.ends_at,
    options.id,
    options.label,
    options.position,
    case when my_votes.option_id is not null or visible_polls.ends_at <= now()
      then coalesce(option_counts.vote_count, 0) else null end,
    case when my_votes.option_id is not null or visible_polls.ends_at <= now()
      then coalesce(poll_totals.total_votes, 0) else null end,
    my_votes.option_id,
    my_votes.option_id is not null or visible_polls.ends_at <= now()
  from visible_polls
  join public.poll_options options on options.post_id = visible_polls.id
  left join my_votes on my_votes.post_id = visible_polls.id
  left join option_counts on option_counts.post_id = options.post_id
    and option_counts.option_id = options.id
  left join poll_totals on poll_totals.post_id = visible_polls.id
  order by visible_polls.id, options.position;
end;
$$;

create function public.cast_poll_vote(target_post_id uuid, target_option_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  poll_ends_at timestamptz;
  poll_author uuid;
  post_status text;
begin
  if auth.uid() is null then raise exception 'Sign in to vote.'; end if;
  if not public.can_participate() then raise exception 'This account cannot vote right now.'; end if;

  select polls.ends_at, posts.author_id, posts.moderation_status
  into poll_ends_at, poll_author, post_status
  from public.post_polls polls
  join public.posts posts on posts.id = polls.post_id
  where polls.post_id = target_post_id
  for update of polls;

  if poll_ends_at is null then raise exception 'This poll is no longer available.'; end if;
  if poll_ends_at <= now() then raise exception 'This poll has closed.'; end if;
  if post_status <> 'visible'
    or not public.can_view_student(poll_author)
    or public.is_muted_by_viewer(poll_author) then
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

revoke all on function public.create_poll_post(text, text[], integer, text)
  from public, anon, authenticated;
revoke all on function public.get_poll_details(uuid[]) from public, anon, authenticated;
revoke all on function public.cast_poll_vote(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_poll_post(text, text[], integer, text) to authenticated;
grant execute on function public.get_poll_details(uuid[]) to anon, authenticated;
grant execute on function public.cast_poll_vote(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
