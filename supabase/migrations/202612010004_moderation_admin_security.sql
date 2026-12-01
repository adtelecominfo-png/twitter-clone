-- Secure moderation primitives for the separate RUNSecrets Admin app.
-- Privileged UI actions are MFA-gated in Postgres and leave append-only audit events.
begin;

alter table public.moderators
  add column role text not null default 'moderator'
    check (role in ('admin','moderator','school_reviewer')),
  add column created_at timestamptz not null default now(),
  add column granted_by uuid references public.profiles(id) on delete set null;

create or replace function public.is_moderator()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and auth.jwt()->>'aal' = 'aal2'
    and exists(select 1 from public.moderators where user_id = auth.uid());
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and auth.jwt()->>'aal' = 'aal2'
    and exists(
      select 1 from public.moderators
      where user_id = auth.uid() and role = 'admin'
    );
$$;

drop policy "read visible protected post media" on storage.objects;
create policy "read protected media as owner follower or admin" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'protected-post-media'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.posts
        where posts.media_path = storage.objects.name
          and (public.can_view_student(posts.author_id) or public.is_admin())
      )
    )
  );

create table public.moderation_assignments (
  report_id uuid primary key references public.reports(id) on delete cascade,
  assigned_to uuid not null references public.moderators(user_id) on delete cascade,
  assigned_by uuid not null references public.moderators(user_id) on delete restrict,
  assigned_at timestamptz not null default now()
);

create table public.moderation_notes (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  moderator_id uuid not null references public.moderators(user_id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now()
);
create index moderation_notes_report_idx on public.moderation_notes(report_id, created_at);

create table public.moderation_audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null check (target_type in ('report','post','comment','account','moderator')),
  target_id uuid,
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index moderation_audit_recent_idx on public.moderation_audit_events(created_at desc);
create index moderation_audit_target_idx on public.moderation_audit_events(target_type, target_id, created_at desc);

alter table public.posts add column moderation_status text not null default 'visible'
  check (moderation_status in ('visible','hidden'));
alter table public.comments add column moderation_status text not null default 'visible'
  check (moderation_status in ('visible','hidden'));

drop policy "read visible student posts" on public.posts;
create policy "read visible posts" on public.posts
  for select using (
    (moderation_status = 'visible' and public.can_view_student(author_id))
    or public.is_admin()
  );
drop policy "read comments on visible posts" on public.comments;
create policy "read visible comments" on public.comments
  for select using (
    moderation_status = 'visible'
    and exists (
      select 1 from public.posts
      where posts.id = comments.post_id
        and (
          (posts.moderation_status = 'visible' and public.can_view_student(posts.author_id))
          or public.is_admin()
        )
    )
  );

alter table public.moderation_assignments enable row level security;
alter table public.moderation_notes enable row level security;
alter table public.moderation_audit_events enable row level security;
grant select on public.moderation_assignments, public.moderation_notes, public.moderation_audit_events to authenticated;
create policy "moderators read case assignments" on public.moderation_assignments
  for select to authenticated using (public.is_moderator());
create policy "moderators read case notes" on public.moderation_notes
  for select to authenticated using (public.is_moderator());
create policy "moderators add case notes" on public.moderation_notes
  for insert to authenticated with check (moderator_id = auth.uid() and public.is_moderator());
create policy "moderators read audit history" on public.moderation_audit_events
  for select to authenticated using (public.is_moderator());
create policy "admins read account restrictions" on public.account_restrictions
  for select to authenticated using (public.is_admin());
grant select on public.account_restrictions to authenticated;

create or replace function public.admin_dashboard_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  return jsonb_build_object(
    'total_students', (select count(*) from public.profiles),
    'posts_today', (select count(*) from public.posts where created_at >= date_trunc('day', now())),
    'pending_reports', (select count(*) from public.reports where status = 'pending'),
    'active_restrictions', (select count(*) from public.account_restrictions where expires_at is null or expires_at > now()),
    'moderators', (select count(*) from public.moderators)
  );
end;
$$;

create or replace function public.admin_report_queue()
returns table (
  report_id uuid,
  post_id uuid,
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
  assigned_to uuid
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  return query
    select r.id, r.post_id, r.reporter_id, reporter.username, r.reason, r.status, r.created_at,
      p.body, p.author_id, author.username, p.moderation_status, p.media_url, p.media_path, assignment.assigned_to
    from public.reports r
    left join public.profiles reporter on reporter.id = r.reporter_id
    left join public.posts p on p.id = r.post_id
    left join public.profiles author on author.id = p.author_id
    left join public.moderation_assignments assignment on assignment.report_id = r.id
    order by case when r.status = 'pending' then 0 else 1 end, r.created_at desc
    limit 250;
end;
$$;

create or replace function public.admin_search_users(search_text text)
returns table (
  profile_id uuid,
  username text,
  display_name text,
  school text,
  joined_at timestamptz,
  restricted boolean,
  restriction_reason text,
  restriction_expires_at timestamptz
) language plpgsql stable security definer set search_path = '' as $$
declare needle text := lower(btrim(coalesce(search_text,'')));
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if char_length(needle) < 2 or char_length(needle) > 80 then
    raise exception 'Enter at least two characters to search.';
  end if;
  return query
    select p.id, p.username, p.display_name, p.school, p.created_at,
      r.user_id is not null, r.reason, r.expires_at
    from public.profiles p
    left join public.account_restrictions r on r.user_id = p.id
    where p.username ilike '%' || needle || '%'
      or p.display_name ilike '%' || needle || '%'
    order by p.created_at desc
    limit 50;
end;
$$;

create or replace function public.admin_recent_audit(max_rows integer default 100)
returns table (
  event_id uuid,
  actor_username text,
  action text,
  target_type text,
  target_id uuid,
  reason text,
  details jsonb,
  created_at timestamptz
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  return query
    select e.id, p.username, e.action, e.target_type, e.target_id, e.reason, e.details, e.created_at
    from public.moderation_audit_events e
    left join public.profiles p on p.id = e.actor_id
    order by e.created_at desc
    limit greatest(1, least(coalesce(max_rows,100), 200));
end;
$$;

create or replace function public.admin_report_notes(target_report_id uuid)
returns table (note_id uuid, moderator_username text, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  return query
    select n.id, p.username, n.body, n.created_at
    from public.moderation_notes n
    join public.profiles p on p.id = n.moderator_id
    where n.report_id = target_report_id
    order by n.created_at;
end;
$$;

create or replace function public.admin_resolve_report(target_report_id uuid, resolution text, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  if resolution not in ('resolved','dismissed')
     or char_length(btrim(coalesce(reason,''))) not between 5 and 1000 then
    raise exception 'Choose a valid resolution and provide a short decision reason.';
  end if;
  update public.reports set status = resolution where id = target_report_id;
  get diagnostics affected = row_count;
  if affected = 0 then raise exception 'That report no longer exists.'; end if;
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'resolve_report','report',target_report_id,btrim(reason),jsonb_build_object('status',resolution));
end;
$$;

create or replace function public.admin_assign_report(target_report_id uuid, target_moderator_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if not exists(select 1 from public.reports where id = target_report_id) then
    raise exception 'That report no longer exists.';
  end if;
  if not exists(select 1 from public.moderators where user_id = target_moderator_id) then
    raise exception 'Choose an active moderator.';
  end if;
  insert into public.moderation_assignments(report_id,assigned_to,assigned_by)
    values(target_report_id,target_moderator_id,auth.uid())
    on conflict (report_id) do update
      set assigned_to = excluded.assigned_to, assigned_by = excluded.assigned_by, assigned_at = now();
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'assign_report','report',target_report_id,'Case assigned to a moderator.',
      jsonb_build_object('assigned_to',target_moderator_id));
end;
$$;

create or replace function public.admin_add_report_note(target_report_id uuid, note_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  if char_length(btrim(coalesce(note_body,''))) not between 1 and 3000 then
    raise exception 'Notes must be between 1 and 3000 characters.';
  end if;
  if not exists(select 1 from public.reports where id = target_report_id) then
    raise exception 'That report no longer exists.';
  end if;
  insert into public.moderation_notes(report_id,moderator_id,body)
    values(target_report_id,auth.uid(),btrim(note_body));
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason)
    values(auth.uid(),'add_report_note','report',target_report_id,'Added an internal case note.');
end;
$$;

create or replace function public.admin_set_user_restriction(
  target_user_id uuid, restriction_reason text, restriction_expires_at timestamptz default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if target_user_id = auth.uid() or char_length(btrim(coalesce(restriction_reason,''))) not between 5 and 1000 then
    raise exception 'Choose another account and provide a valid reason.';
  end if;
  if restriction_expires_at is not null
     and (restriction_expires_at <= now() or restriction_expires_at > now() + interval '365 days') then
    raise exception 'A temporary restriction must end within the next 365 days.';
  end if;
  if exists(select 1 from public.moderators where user_id = target_user_id and role = 'admin') then
    raise exception 'Administrator accounts cannot be restricted from this screen.';
  end if;
  insert into public.account_restrictions(user_id,reason,expires_at)
    values(target_user_id,btrim(restriction_reason),restriction_expires_at)
    on conflict (user_id) do update set reason = excluded.reason, expires_at = excluded.expires_at, created_at = now();
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'restrict_account','account',target_user_id,btrim(restriction_reason),
      jsonb_build_object('expires_at',restriction_expires_at));
end;
$$;

create or replace function public.admin_clear_user_restriction(target_user_id uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if char_length(btrim(coalesce(reason,''))) not between 5 and 1000 then
    raise exception 'Provide a reason for lifting the restriction.';
  end if;
  delete from public.account_restrictions where user_id = target_user_id;
  get diagnostics affected = row_count;
  if affected = 0 then raise exception 'That account has no active restriction.'; end if;
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason)
    values(auth.uid(),'lift_restriction','account',target_user_id,btrim(reason));
end;
$$;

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
  else
    raise exception 'Only posts and replies can be changed from this console.';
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

create or replace function public.admin_set_moderator(target_user_id uuid, new_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare previous_role text;
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if target_user_id = auth.uid() then raise exception 'You cannot change your own administrator role.'; end if;
  if new_role is not null and new_role not in ('admin','moderator','school_reviewer') then
    raise exception 'Choose a supported moderator role.';
  end if;
  select role into previous_role from public.moderators where user_id = target_user_id for update;
  if previous_role = 'admin' and new_role is distinct from 'admin'
     and (select count(*) from public.moderators where role = 'admin') <= 1 then
    raise exception 'At least one administrator must remain.';
  end if;
  if new_role is null then
    delete from public.moderators where user_id = target_user_id;
  else
    insert into public.moderators(user_id,role,granted_by)
      values(target_user_id,new_role,auth.uid())
      on conflict (user_id) do update set role = excluded.role, granted_by = excluded.granted_by;
  end if;
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'change_moderator_role','moderator',target_user_id,'Moderator role updated.',
      jsonb_build_object('previous_role',previous_role,'new_role',new_role));
end;
$$;

create or replace function public.admin_list_moderators()
returns table (user_id uuid, username text, display_name text, role text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  return query
    select m.user_id, p.username, p.display_name, m.role, m.created_at
    from public.moderators m join public.profiles p on p.id = m.user_id
    order by m.created_at;
end;
$$;

revoke all on function public.is_moderator(), public.is_admin(),
  public.admin_dashboard_summary(), public.admin_report_queue(), public.admin_search_users(text),
  public.admin_recent_audit(integer), public.admin_report_notes(uuid),
  public.admin_resolve_report(uuid,text,text), public.admin_assign_report(uuid,uuid),
  public.admin_add_report_note(uuid,text), public.admin_set_user_restriction(uuid,text,timestamptz),
  public.admin_clear_user_restriction(uuid,text), public.admin_set_content_visibility(text,uuid,boolean,text),
  public.admin_set_moderator(uuid,text), public.admin_list_moderators()
  from public, anon, authenticated;
grant execute on function public.is_moderator(), public.is_admin(),
  public.admin_dashboard_summary(), public.admin_report_queue(), public.admin_search_users(text),
  public.admin_recent_audit(integer), public.admin_report_notes(uuid),
  public.admin_resolve_report(uuid,text,text), public.admin_assign_report(uuid,uuid),
  public.admin_add_report_note(uuid,text), public.admin_set_user_restriction(uuid,text,timestamptz),
  public.admin_clear_user_restriction(uuid,text), public.admin_set_content_visibility(text,uuid,boolean,text),
  public.admin_set_moderator(uuid,text), public.admin_list_moderators()
  to authenticated;
-- Post visibility policies call this boolean helper for guest queries; it only
-- reports the caller's own assurance level and never exposes role-table rows.
grant execute on function public.is_admin() to anon;

notify pgrst, 'reload schema';
commit;
