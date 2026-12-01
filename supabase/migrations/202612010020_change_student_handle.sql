-- Allow students to change their anonymous public handle without exposing
-- account IDs or creating a public history between old and new identities.
begin;

alter table public.profiles
  add column handle_changed_at timestamptz;

create table public.reserved_student_handles (
  username text primary key
    check (username ~ '^[a-z0-9_]{3,24}$'),
  reserved_at timestamptz not null default now()
);

alter table public.reserved_student_handles enable row level security;
revoke all on public.reserved_student_handles from public, anon, authenticated;

-- Keep profile fields editable, but route username changes through the
-- validated RPC below.
revoke update on public.profiles from public, anon, authenticated;
grant update(display_name, bio, school) on public.profiles to authenticated;

create or replace function public.change_student_handle(requested_handle text)
returns table (username text, changed_at timestamptz, next_change_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  desired_handle text := lower(regexp_replace(btrim(coalesce(requested_handle, '')), '^@', ''));
  current_handle text;
  previous_change timestamptz;
  change_time timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in before changing your handle.';
  end if;
  if desired_handle !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Handles must be 3–24 characters using letters, numbers, or underscores.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(desired_handle, 0));

  select p.username, p.handle_changed_at
    into current_handle, previous_change
    from public.profiles p
    where p.id = auth.uid()
    for update;

  if not found then
    raise exception 'Your public profile could not be found.';
  end if;
  if not public.can_participate() then
    raise exception 'This account cannot change its handle right now.';
  end if;
  if desired_handle = current_handle then
    return query select current_handle, previous_change,
      case when previous_change is null then null else previous_change + interval '30 days' end;
    return;
  end if;
  if previous_change is not null and previous_change > now() - interval '30 days' then
    raise exception 'You can change your handle again after %.',
      to_char(previous_change + interval '30 days', 'FMMonth DD, YYYY');
  end if;
  if exists (
      select 1 from public.profiles p
      where p.username = desired_handle and p.id <> auth.uid()
    ) or exists (
      select 1 from public.reserved_student_handles r
      where r.username = desired_handle
    ) then
    raise exception 'That handle is taken or has been used before.';
  end if;

  -- Reserve old public handles without retaining an owner-to-alias map.
  insert into public.reserved_student_handles(username) values (current_handle);
  change_time := clock_timestamp();
  update public.profiles
    set username = desired_handle, handle_changed_at = change_time
    where id = auth.uid();

  return query select desired_handle, change_time, change_time + interval '30 days';
exception
  when unique_violation then
    raise exception 'That handle is unavailable. Try a different one.';
end;
$$;

revoke all on function public.change_student_handle(text) from public, anon;
grant execute on function public.change_student_handle(text) to authenticated;

commit;
