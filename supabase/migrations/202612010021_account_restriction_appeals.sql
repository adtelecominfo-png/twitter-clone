-- Private student appeals for account restrictions. Only the account owner can
-- submit/read their appeal; only MFA-approved administrators can review it.
begin;

create table public.account_restriction_appeals (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  restriction_created_at timestamptz not null,
  restriction_reason text not null check (char_length(btrim(restriction_reason)) between 5 and 1000),
  restriction_expires_at timestamptz,
  appeal_text text not null check (char_length(btrim(appeal_text)) between 10 and 2000),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'superseded')),
  decision_reason text,
  decided_by uuid references public.moderators(user_id) on delete set null,
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (student_id, restriction_created_at),
  check (
    (status = 'pending' and decision_reason is null and decided_at is null)
    or (status <> 'pending' and char_length(btrim(coalesce(decision_reason, ''))) between 5 and 1000
      and decided_at is not null)
  )
);
create index account_restriction_appeals_pending_idx
  on public.account_restriction_appeals(submitted_at) where status = 'pending';
alter table public.account_restriction_appeals enable row level security;
revoke all on public.account_restriction_appeals from public, anon, authenticated;

create or replace function public.my_account_restriction_appeal()
returns table (
  restricted boolean,
  restriction_reason text,
  restriction_expires_at timestamptz,
  appeal_id uuid,
  appeal_text text,
  appeal_status text,
  submitted_at timestamptz,
  decision_reason text,
  decided_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  own_id uuid := auth.uid();
  active_reason text;
  active_expiry timestamptz;
  latest public.account_restriction_appeals%rowtype;
begin
  if own_id is null then raise exception 'Sign in to view account restrictions.'; end if;
  select r.reason, r.expires_at into active_reason, active_expiry
    from public.account_restrictions r
    where r.user_id = own_id and (r.expires_at is null or r.expires_at > now());
  select a.* into latest from public.account_restriction_appeals a
    where a.student_id = own_id order by a.submitted_at desc limit 1;
  return query select
    active_reason is not null, active_reason, active_expiry,
    latest.id, latest.appeal_text, latest.status, latest.submitted_at,
    latest.decision_reason, latest.decided_at;
end;
$$;

create or replace function public.submit_account_restriction_appeal(appeal_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  own_id uuid := auth.uid();
  active_restriction public.account_restrictions%rowtype;
  appeal_id uuid;
begin
  if own_id is null then raise exception 'Sign in to submit an appeal.'; end if;
  if char_length(btrim(coalesce(appeal_body, ''))) not between 10 and 2000 then
    raise exception 'Write an appeal between 10 and 2,000 characters.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(own_id::text || ':restriction-appeal', 0));
  select * into active_restriction from public.account_restrictions
    where user_id = own_id and (expires_at is null or expires_at > now())
    for update;
  if not found then raise exception 'There is no active account restriction to appeal.'; end if;
  insert into public.account_restriction_appeals(
    student_id, restriction_created_at, restriction_reason, restriction_expires_at, appeal_text
  ) values (
    own_id, active_restriction.created_at, active_restriction.reason,
    active_restriction.expires_at, btrim(appeal_body)
  ) returning id into appeal_id;
  return appeal_id;
exception when unique_violation then
  raise exception 'An appeal has already been submitted for this restriction.';
end;
$$;

create or replace function public.admin_restriction_appeal_queue()
returns table (
  appeal_id uuid,
  student_id uuid,
  username text,
  display_name text,
  school text,
  restriction_reason text,
  restriction_expires_at timestamptz,
  appeal_text text,
  submitted_at timestamptz,
  restriction_still_active boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  return query
    select a.id, a.student_id, p.username, p.display_name, p.school,
      a.restriction_reason, a.restriction_expires_at, a.appeal_text, a.submitted_at,
      exists(select 1 from public.account_restrictions r
        where r.user_id = a.student_id and r.created_at = a.restriction_created_at
          and (r.expires_at is null or r.expires_at > now()))
    from public.account_restriction_appeals a
    join public.profiles p on p.id = a.student_id
    where a.status = 'pending'
    order by a.submitted_at asc
    limit 200;
end;
$$;

create or replace function public.admin_resolve_restriction_appeal(
  target_appeal_id uuid, target_decision text, resolution_reason text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  appeal public.account_restriction_appeals%rowtype;
  restriction_created timestamptz;
  next_status text;
begin
  if not public.is_admin() then raise exception 'MFA-protected administrator access is required.'; end if;
  if target_decision not in ('accepted', 'declined')
     or char_length(btrim(coalesce(resolution_reason, ''))) not between 5 and 1000 then
    raise exception 'Choose a decision and provide a reason between 5 and 1,000 characters.';
  end if;
  select * into appeal from public.account_restriction_appeals
    where id = target_appeal_id and status = 'pending' for update;
  if not found then raise exception 'This appeal is no longer awaiting a decision.'; end if;

  select r.created_at into restriction_created from public.account_restrictions r
    where r.user_id = appeal.student_id
      and (r.expires_at is null or r.expires_at > now())
    for update;
  if restriction_created is distinct from appeal.restriction_created_at then
    next_status := 'superseded';
    update public.account_restriction_appeals
      set status = next_status,
          decision_reason = 'The restriction changed or expired while this appeal was waiting.',
          decided_by = auth.uid(), decided_at = now()
      where id = appeal.id;
    insert into public.moderation_audit_events(actor_id, action, target_type, target_id, reason, details)
      values(auth.uid(), 'supersede_restriction_appeal', 'account', appeal.student_id,
        'The restriction changed or expired while the appeal was waiting.',
        jsonb_build_object('appeal_id', appeal.id, 'submitted_decision', target_decision));
    return next_status;
  end if;

  if target_decision = 'accepted' then
    delete from public.account_restrictions
      where user_id = appeal.student_id and created_at = appeal.restriction_created_at;
  end if;
  update public.account_restriction_appeals
    set status = target_decision, decision_reason = btrim(resolution_reason),
        decided_by = auth.uid(), decided_at = now()
    where id = appeal.id;
  insert into public.moderation_audit_events(actor_id, action, target_type, target_id, reason, details)
    values(auth.uid(),
      case when target_decision = 'accepted' then 'accept_restriction_appeal' else 'decline_restriction_appeal' end,
      'account', appeal.student_id, btrim(resolution_reason),
      jsonb_build_object('appeal_id', appeal.id, 'restriction_expires_at', appeal.restriction_expires_at));
  return target_decision;
end;
$$;

revoke all on function public.my_account_restriction_appeal(),
  public.submit_account_restriction_appeal(text), public.admin_restriction_appeal_queue(),
  public.admin_resolve_restriction_appeal(uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.my_account_restriction_appeal(),
  public.submit_account_restriction_appeal(text), public.admin_restriction_appeal_queue(),
  public.admin_resolve_restriction_appeal(uuid,text,text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
