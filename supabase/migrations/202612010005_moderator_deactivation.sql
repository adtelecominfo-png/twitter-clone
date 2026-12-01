-- Revoke staff access without deleting historical notes or case records.
begin;

alter table public.moderators
  add column active boolean not null default true;
create index moderators_active_role_idx on public.moderators(active, role);

create or replace function public.is_moderator()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and auth.jwt()->>'aal' = 'aal2'
    and exists(
      select 1 from public.moderators
      where user_id = auth.uid() and active
    );
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and auth.jwt()->>'aal' = 'aal2'
    and exists(
      select 1 from public.moderators
      where user_id = auth.uid() and role = 'admin' and active
    );
$$;

create or replace function public.admin_dashboard_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_moderator() then raise exception 'MFA-protected moderator access is required.'; end if;
  return jsonb_build_object(
    'total_students', (select count(*) from public.profiles),
    'posts_today', (select count(*) from public.posts where created_at >= date_trunc('day', now())),
    'pending_reports', (select count(*) from public.reports where status = 'pending'),
    'active_restrictions', (select count(*) from public.account_restrictions where expires_at is null or expires_at > now()),
    'moderators', (select count(*) from public.moderators where active)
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
      p.body, p.author_id, author.username, p.moderation_status, p.media_url, p.media_path,
      case when assigned_moderator.active then assignment.assigned_to else null end
    from public.reports r
    left join public.profiles reporter on reporter.id = r.reporter_id
    left join public.posts p on p.id = r.post_id
    left join public.profiles author on author.id = p.author_id
    left join public.moderation_assignments assignment on assignment.report_id = r.id
    left join public.moderators assigned_moderator on assigned_moderator.user_id = assignment.assigned_to
    order by case when r.status = 'pending' then 0 else 1 end, r.created_at desc
    limit 250;
end;
$$;

create or replace function public.admin_assign_report(target_report_id uuid, target_moderator_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if not exists(select 1 from public.reports where id = target_report_id) then
    raise exception 'That report no longer exists.';
  end if;
  if not exists(select 1 from public.moderators where user_id = target_moderator_id and active) then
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
  if exists(select 1 from public.moderators where user_id = target_user_id and active) then
    raise exception 'Staff accounts must have staff access removed before they can be restricted.';
  end if;
  insert into public.account_restrictions(user_id,reason,expires_at)
    values(target_user_id,btrim(restriction_reason),restriction_expires_at)
    on conflict (user_id) do update set reason = excluded.reason, expires_at = excluded.expires_at, created_at = now();
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'restrict_account','account',target_user_id,btrim(restriction_reason),
      jsonb_build_object('expires_at',restriction_expires_at));
end;
$$;

create or replace function public.admin_set_moderator(target_user_id uuid, new_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare previous_role text; previous_active boolean;
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if target_user_id = auth.uid() then raise exception 'You cannot change your own administrator role.'; end if;
  if new_role is not null and new_role not in ('admin','moderator','school_reviewer') then
    raise exception 'Choose a supported moderator role.';
  end if;
  select role, active into previous_role, previous_active
  from public.moderators where user_id = target_user_id for update;
  if previous_role is null and new_role is null then raise exception 'That account has no staff role.'; end if;
  if previous_role = 'admin' and previous_active and new_role is distinct from 'admin'
     and (select count(*) from public.moderators where role = 'admin' and active) <= 1 then
    raise exception 'At least one administrator must remain.';
  end if;
  if new_role is null then
    update public.moderators set active = false where user_id = target_user_id;
  else
    insert into public.moderators(user_id,role,granted_by,active)
      values(target_user_id,new_role,auth.uid(),true)
      on conflict (user_id) do update
        set role = excluded.role, granted_by = excluded.granted_by, active = true;
  end if;
  insert into public.moderation_audit_events(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),case when new_role is null then 'revoke_moderator' else 'change_moderator_role' end,
      'moderator',target_user_id,'Moderator role updated.',
      jsonb_build_object('previous_role',previous_role,'previous_active',previous_active,
        'new_role',new_role,'active',new_role is not null));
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
    where m.active
    order by m.created_at;
end;
$$;

notify pgrst, 'reload schema';
commit;
