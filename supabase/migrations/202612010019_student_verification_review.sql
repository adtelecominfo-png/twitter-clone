begin;

-- School reviewers are not general moderators. Keep the existing moderator
-- gate limited to administrators and content moderators.
create or replace function public.is_moderator()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and auth.jwt()->>'aal' = 'aal2'
    and exists(
      select 1 from public.moderators
      where user_id = auth.uid() and active and role in ('admin', 'moderator')
    );
$$;

create function public.is_school_reviewer()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and auth.jwt()->>'aal' = 'aal2'
    and exists(
      select 1 from public.moderators
      where user_id = auth.uid() and active and role in ('admin', 'school_reviewer')
    );
$$;

alter table public.profiles
  add column student_verified boolean not null default false;

create function public.protect_student_verification_flag()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.student_verified is distinct from old.student_verified
     and not public.is_school_reviewer() then
    raise exception 'Only an MFA-approved school reviewer can change student verification.';
  end if;
  return new;
end;
$$;
create trigger protect_student_verification_flag
  before update of student_verified on public.profiles
  for each row execute function public.protect_student_verification_flag();

create table public.student_verification_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.profiles(id) on delete cascade,
  institution_email text,
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id) on delete set null,
  decision_reason text,
  check (
    (status = 'pending' and institution_email is not null
      and reviewed_at is null and reviewer_id is null and decision_reason is null)
    or
    (status in ('verified', 'rejected') and institution_email is null
      and reviewed_at is not null and decision_reason is not null)
  )
);
create index student_verification_pending_idx
  on public.student_verification_requests(submitted_at)
  where status = 'pending';
alter table public.student_verification_requests enable row level security;
revoke all on public.student_verification_requests from public, anon, authenticated;

create function public.my_student_verification_status()
returns table (status text, submitted_at timestamptz, reviewed_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to view your verification status.'; end if;
  return query
    select coalesce(r.status, 'unverified'), r.submitted_at, r.reviewed_at
    from (select 1) as singleton
    left join public.student_verification_requests r on r.student_id = auth.uid();
end;
$$;

create function public.submit_student_verification(school_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existing public.student_verification_requests%rowtype;
  request_id uuid;
  address text := lower(btrim(coalesce(school_email, '')));
begin
  if auth.uid() is null then raise exception 'Sign in to request student verification.'; end if;
  if char_length(address) > 254
     or address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email issued by your school.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 7121));
  select * into existing
    from public.student_verification_requests
    where student_id = auth.uid()
    for update;
  if found then
    if existing.status = 'verified' then
      raise exception 'Your student status is already verified.';
    end if;
    if existing.status = 'pending' then
      raise exception 'Your request is already waiting for a school reviewer.';
    end if;
    if existing.reviewed_at > now() - interval '7 days' then
      raise exception 'Wait seven days after a decision before requesting another review.';
    end if;
    update public.student_verification_requests
      set institution_email = address, status = 'pending', submitted_at = now(),
          reviewed_at = null, reviewer_id = null, decision_reason = null
      where id = existing.id
      returning id into request_id;
  else
    insert into public.student_verification_requests(student_id, institution_email)
      values(auth.uid(), address)
      returning id into request_id;
  end if;
  return request_id;
end;
$$;

create function public.admin_school_verification_queue()
returns table (
  request_id uuid,
  username text,
  school text,
  institution_email text,
  submitted_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_school_reviewer() then
    raise exception 'MFA-protected school reviewer access is required.';
  end if;
  return query
    select r.id, p.username, p.school, r.institution_email, r.submitted_at
    from public.student_verification_requests r
    join public.profiles p on p.id = r.student_id
    where r.status = 'pending'
    order by r.submitted_at asc
    limit 100;
end;
$$;

create function public.admin_review_student_verification(
  target_request_id uuid,
  decision text,
  decision_reason text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target_student_id uuid;
  clean_reason text := btrim(coalesce(decision_reason, ''));
begin
  if not public.is_school_reviewer() then
    raise exception 'MFA-protected school reviewer access is required.';
  end if;
  if decision is null or decision not in ('verified', 'rejected') then
    raise exception 'Choose verified or rejected.';
  end if;
  if char_length(clean_reason) not between 5 and 1000 then
    raise exception 'Record a decision reason of 5–1,000 characters.';
  end if;
  select r.student_id into target_student_id
    from public.student_verification_requests r
    where r.id = target_request_id and r.status = 'pending'
    for update;
  if target_student_id is null then raise exception 'That request is no longer pending.'; end if;

  update public.student_verification_requests
    set status = decision, institution_email = null, reviewed_at = now(),
        reviewer_id = auth.uid(), decision_reason = clean_reason
    where id = target_request_id;
  update public.profiles
    set student_verified = (decision = 'verified')
    where id = target_student_id;
  insert into public.moderation_audit_events(actor_id, action, target_type, target_id, reason, details)
    values(auth.uid(), 'school_verification_' || decision, 'account', target_student_id,
      clean_reason, jsonb_build_object('request_id', target_request_id, 'decision', decision));
end;
$$;

revoke all on function public.is_school_reviewer(),
  public.protect_student_verification_flag(),
  public.my_student_verification_status(),
  public.submit_student_verification(text),
  public.admin_school_verification_queue(),
  public.admin_review_student_verification(uuid, text, text)
from public, anon, authenticated;
grant execute on function public.is_school_reviewer(),
  public.my_student_verification_status(),
  public.submit_student_verification(text),
  public.admin_school_verification_queue(),
  public.admin_review_student_verification(uuid, text, text)
to authenticated;

notify pgrst, 'reload schema';
commit;
