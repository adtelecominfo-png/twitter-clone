begin;

alter table public.reports
  add column message_id uuid references public.private_messages(id) on delete set null,
  add column message_snapshot text,
  add column target_type text not null default 'post'
    check (target_type in ('post', 'story', 'message', 'removed'));
update public.reports set target_type = 'story' where story_id is not null;
create unique index reports_message_once_per_reporter_idx
  on public.reports(message_id, reporter_id) where message_id is not null;
create index reports_message_idx on public.reports(message_id) where message_id is not null;

alter table public.private_messages
  add column moderation_status text not null default 'visible'
    check (moderation_status in ('visible', 'hidden'));

create or replace function public.send_private_message_reply(
  target_conversation_id uuid,
  message_body text,
  target_reply_id uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  new_message_id uuid;
  other_user uuid;
  recent_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in to send a message.'; end if;
  if not public.can_participate() then raise exception 'This account cannot send messages right now.'; end if;
  if char_length(btrim(coalesce(message_body, ''))) not between 1 and 4000 then
    raise exception 'Write a message of 1–4,000 characters.';
  end if;
  select other.user_id into other_user
  from public.private_conversation_members mine
  join public.private_conversation_members other
    on other.conversation_id = mine.conversation_id and other.user_id <> auth.uid()
  where mine.conversation_id = target_conversation_id and mine.user_id = auth.uid();
  if other_user is null or not public.can_view_student(other_user) or public.is_muted_by_viewer(other_user) then
    raise exception 'This conversation is not available.';
  end if;
  if not exists(
    select 1 from public.private_messages parent
    where parent.id = target_reply_id and parent.conversation_id = target_conversation_id
      and parent.deleted_at is null and parent.moderation_status = 'visible'
  ) then
    raise exception 'Choose a visible message in this conversation to reply to.';
  end if;
  select count(*) into recent_count
  from public.private_messages
  where sender_id = auth.uid() and created_at > now() - interval '1 hour';
  if recent_count >= 120 then raise exception 'Message limit reached. Please try again later.'; end if;
  insert into public.private_messages(conversation_id, sender_id, body, reply_to_id)
  values (target_conversation_id, auth.uid(), btrim(message_body), target_reply_id)
  returning id into new_message_id;
  update public.private_conversations set updated_at = now() where id = target_conversation_id;
  return new_message_id;
end;
$$;

create or replace function public.list_private_message_reactions(target_message_ids uuid[])
returns table(message_id uuid, emoji text, reaction_count bigint, viewer_reacted boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to view message reactions.'; end if;
  if target_message_ids is null or cardinality(target_message_ids) > 100 then
    raise exception 'Request reactions for at most 100 messages.';
  end if;
  return query
  select reaction.message_id, reaction.emoji, count(*)::bigint,
    bool_or(reaction.user_id = auth.uid())
  from public.private_message_reactions reaction
  join public.private_messages message on message.id = reaction.message_id
  where reaction.message_id = any(target_message_ids)
    and message.deleted_at is null and message.moderation_status = 'visible'
    and public.can_read_private_conversation(message.conversation_id)
  group by reaction.message_id, reaction.emoji;
end;
$$;

create or replace function public.toggle_private_message_reaction(target_message_id uuid, target_emoji text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  message_conversation_id uuid;
  current_emoji text;
  changed_to boolean;
begin
  if auth.uid() is null then raise exception 'Sign in to react to a message.'; end if;
  if target_emoji not in ('💛', '😂', '😮', '😢', '🙌', '👀') then
    raise exception 'Choose a supported reaction.';
  end if;
  select conversation_id into message_conversation_id
  from public.private_messages
  where id = target_message_id and deleted_at is null and moderation_status = 'visible';
  if message_conversation_id is null
    or not public.can_read_private_conversation(message_conversation_id) then
    raise exception 'This message is not available.';
  end if;
  select emoji into current_emoji from public.private_message_reactions
    where message_id = target_message_id and user_id = auth.uid();
  if current_emoji = target_emoji then
    delete from public.private_message_reactions
      where message_id = target_message_id and user_id = auth.uid();
    changed_to := false;
  else
    insert into public.private_message_reactions(message_id, user_id, emoji)
      values (target_message_id, auth.uid(), target_emoji)
      on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
    changed_to := true;
  end if;
  return changed_to;
end;
$$;

drop policy "read messages in visible conversations" on public.private_messages;
create policy "read visible messages in own conversations" on public.private_messages
  for select to authenticated
  using (moderation_status = 'visible' and public.can_read_private_conversation(conversation_id));

create or replace function public.list_private_conversations()
returns table(
  conversation_id uuid,
  other_user_id uuid,
  other_username text,
  other_display_name text,
  other_avatar_seed text,
  updated_at timestamptz,
  last_message_body text,
  last_message_at timestamptz,
  last_message_sender_id uuid,
  unread_count bigint
)
language sql stable security definer set search_path = '' as $$
  select
    c.id,
    other.user_id,
    p.username,
    p.display_name,
    p.avatar_seed,
    c.updated_at,
    latest.body,
    latest.created_at,
    latest.sender_id,
    (select count(*) from public.private_messages unread
      where unread.conversation_id = c.id
        and unread.sender_id = other.user_id
        and unread.created_at > mine.last_read_at
        and unread.deleted_at is null
        and unread.moderation_status = 'visible')::bigint
  from public.private_conversations c
  join public.private_conversation_members mine
    on mine.conversation_id = c.id and mine.user_id = auth.uid()
  join public.private_conversation_members other
    on other.conversation_id = c.id and other.user_id <> auth.uid()
  join public.profiles p on p.id = other.user_id
  left join lateral (
    select message.body, message.created_at, message.sender_id
    from public.private_messages message
    where message.conversation_id = c.id
      and message.deleted_at is null
      and message.moderation_status = 'visible'
    order by message.created_at desc limit 1
  ) latest on true
  where public.can_view_student(other.user_id)
    and not public.is_muted_by_viewer(other.user_id)
  order by c.updated_at desc;
$$;

create function public.create_private_message_report(target_message_id uuid, report_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  reporter uuid := auth.uid();
  target_conversation_id uuid;
  message_author_id uuid;
  message_body text;
  report_id uuid;
  recent_count integer;
begin
  if reporter is null then raise exception 'Sign in to report a private message.'; end if;
  if char_length(btrim(coalesce(report_reason, ''))) not between 1 and 1000 then
    raise exception 'Explain the concern in 1–1,000 characters.';
  end if;
  select message.conversation_id, message.sender_id, message.body
    into target_conversation_id, message_author_id, message_body
  from public.private_messages message
  where message.id = target_message_id and message.deleted_at is null;
  if target_conversation_id is null then raise exception 'This message is no longer available.'; end if;
  if message_author_id = reporter then raise exception 'You cannot report your own message.'; end if;
  if not exists(select 1 from public.private_conversation_members
      where conversation_id = target_conversation_id and user_id = reporter) then
    raise exception 'Only conversation participants can report a message.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(reporter::text || ':message-reports', 0));
  select count(*) into recent_count from public.reports
    where reporter_id = reporter and created_at > now() - interval '1 hour';
  if recent_count >= 20 then raise exception 'Report limit reached. Please try again later.'; end if;
  insert into public.reports(message_id, message_snapshot, reporter_id, reason, target_type)
    values(target_message_id, message_body, reporter, btrim(report_reason), 'message')
    returning id into report_id;
  return report_id;
exception when unique_violation then
  raise exception 'You have already reported this message.';
end;
$$;

drop function public.admin_report_queue();
create function public.admin_report_queue()
returns table (
  report_id uuid,
  post_id uuid,
  story_id uuid,
  message_id uuid,
  target_type text,
  reporter_id uuid,
  reporter_username text,
  reason text,
  status text,
  reported_at timestamptz,
  post_body text,
  post_author_id uuid,
  post_author_username text,
  post_moderation_status text,
  post_media_url text,
  post_media_path text,
  story_body text,
  story_caption text,
  story_author_id uuid,
  story_author_username text,
  story_kind text,
  story_media_path text,
  story_moderation_status text,
  message_body text,
  message_author_id uuid,
  message_author_username text,
  message_moderation_status text,
  assigned_to uuid
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  return query
    select r.id, r.post_id, r.story_id, r.message_id,
      case
        when r.target_type = 'message' then 'message'
        when r.story_id is not null then 'story'
        when r.post_id is not null then 'post'
        else 'removed'
      end,
      r.reporter_id, reporter.username, r.reason, r.status, r.created_at,
      p.body, p.author_id, post_author.username, p.moderation_status, p.media_url, p.media_path,
      s.body, s.caption, s.user_id, story_author.username, s.story_kind, s.media_path, s.moderation_status,
      coalesce(message.body, r.message_snapshot), message.sender_id, message_author.username, message.moderation_status,
      assignment.assigned_to
    from public.reports r
    left join public.profiles reporter on reporter.id = r.reporter_id
    left join public.posts p on p.id = r.post_id
    left join public.profiles post_author on post_author.id = p.author_id
    left join public.stories s on s.id = r.story_id
    left join public.profiles story_author on story_author.id = s.user_id
    left join public.private_messages message on message.id = r.message_id
    left join public.profiles message_author on message_author.id = message.sender_id
    left join public.moderation_assignments assignment on assignment.report_id = r.id
    order by case when r.status = 'pending' then 0 else 1 end, r.created_at desc
    limit 250;
end;
$$;
revoke all on function public.admin_report_queue() from public, anon, authenticated;
grant execute on function public.admin_report_queue() to authenticated;

alter table public.moderation_audit_events drop constraint if exists moderation_audit_events_target_type_check;
alter table public.moderation_audit_events add constraint moderation_audit_events_target_type_check
  check (target_type in ('report', 'post', 'comment', 'story', 'message', 'account', 'moderator'));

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
  elsif target_kind = 'message' then
    update public.private_messages set moderation_status = next_status
      where id = target_content_id and deleted_at is null
        and exists(select 1 from public.reports where message_id = target_content_id);
  else
    raise exception 'Choose a post, reply, story, or private message.';
  end if;
  get diagnostics affected = row_count;
  if affected = 0 then raise exception 'That content no longer exists.'; end if;
  if char_length(btrim(coalesce(reason, ''))) not between 5 and 1000 then
    raise exception 'Provide a reason for this content decision.';
  end if;
  insert into public.moderation_audit_events(actor_id, action, target_type, target_id, reason, details)
    values(auth.uid(), case when make_visible then 'restore_content' else 'hide_content' end,
      target_kind, target_content_id, btrim(reason), jsonb_build_object('moderation_status', next_status));
end;
$$;

revoke all on function public.create_private_message_report(uuid, text) from public, anon, authenticated;
grant execute on function public.create_private_message_report(uuid, text) to authenticated;
revoke all on function public.admin_set_content_visibility(text, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_content_visibility(text, uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
commit;
