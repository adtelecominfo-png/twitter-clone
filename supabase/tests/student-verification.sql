\echo 'Checking private student verification requests and school-reviewer access'
insert into auth.users(id, raw_user_meta_data) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '{"school":"Test University"}'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '{"school":"Test University"}'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '{"school":"Test University"}'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '{"school":"Test University"}');
insert into public.moderators(user_id, role) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'school_reviewer'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'moderator');

set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
do $$
declare request_id uuid; status_value text;
begin
  if (select student_verified from public.profiles where id = auth.uid()) then
    raise exception 'A new account was incorrectly marked as a verified student';
  end if;
  request_id := public.submit_student_verification('student@university.example');
  perform set_config('app.test_verification_request_id', request_id::text, false);
  select status into status_value from public.my_student_verification_status();
  if status_value <> 'pending' then raise exception 'Student request status was %, expected pending', status_value; end if;
  begin
    perform public.submit_student_verification('another@university.example');
    raise exception 'A student created duplicate pending verification requests';
  exception when raise_exception then
    if sqlerrm = 'A student created duplicate pending verification requests' then raise; end if;
  end;
  begin
    update public.profiles set student_verified = true where id = auth.uid();
    raise exception 'A student directly changed their verified badge';
  exception when raise_exception or insufficient_privilege then
    if sqlerrm = 'A student directly changed their verified badge' then raise; end if;
  end;
end $$;
do $$
begin
  if has_table_privilege('authenticated', 'public.student_verification_requests', 'select') then
    raise exception 'Authenticated users can directly read school email evidence';
  end if;
end $$;

set request.jwt.claim.sub = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
do $$
begin
  if not public.is_moderator() or public.is_school_reviewer() then
    raise exception 'Content moderation and school review were not isolated';
  end if;
  begin
    perform * from public.admin_school_verification_queue();
    raise exception 'A content moderator opened the private school queue';
  exception when raise_exception then
    if sqlerrm = 'A content moderator opened the private school queue' then raise; end if;
  end;
end $$;

set request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
do $$
begin
  if public.is_school_reviewer() then raise exception 'A reviewer without MFA received access'; end if;
end $$;
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
do $$
declare queue_count bigint;
begin
  if not public.is_school_reviewer() or public.is_moderator() then
    raise exception 'School-review access was not isolated from general moderation';
  end if;
  select count(*) into queue_count from public.admin_school_verification_queue()
    where username = (select username from public.profiles where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
      and school = 'Test University' and institution_email = 'student@university.example';
  if queue_count <> 1 then raise exception 'The school reviewer did not receive the pending private evidence'; end if;
  begin
    perform * from public.admin_report_queue();
    raise exception 'A school reviewer opened the general content report queue';
  exception when raise_exception then
    if sqlerrm = 'A school reviewer opened the general content report queue' then raise; end if;
  end;
  perform public.admin_review_student_verification(
    current_setting('app.test_verification_request_id')::uuid,
    'verified',
    'Confirmed current enrollment using the school directory.'
  );
  if exists(select 1 from public.admin_school_verification_queue()) then
    raise exception 'A reviewed request stayed in the pending queue';
  end if;
end $$;

set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
do $$
declare status_value text; review_time timestamptz;
begin
  select status, reviewed_at into status_value, review_time
    from public.my_student_verification_status();
  if status_value <> 'verified' or review_time is null then
    raise exception 'The student cannot see the final verification status';
  end if;
  if not (select student_verified from public.profiles where id = auth.uid()) then
    raise exception 'Approved verification did not set the public student badge';
  end if;
  begin
    perform public.submit_student_verification('again@university.example');
    raise exception 'An already verified student submitted another request';
  exception when raise_exception then
    if sqlerrm = 'An already verified student submitted another request' then raise; end if;
  end;
end $$;

reset role;
do $$
begin
  if exists(select 1 from public.student_verification_requests
      where student_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
        and institution_email is not null) then
    raise exception 'The school email remained stored after the review decision';
  end if;
  if not exists(select 1 from public.moderation_audit_events
      where action = 'school_verification_verified'
        and target_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
        and details->>'decision' = 'verified'
        and details::text not like '%student@university.example%') then
    raise exception 'Verification decision audit is missing or retained school email evidence';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
select set_config(
  'app.test_rejected_request_id',
  public.submit_student_verification('rejected@university.example')::text,
  false
);
set request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
select public.admin_review_student_verification(
  current_setting('app.test_rejected_request_id')::uuid,
  'rejected',
  'Unable to confirm active enrollment.'
);
set request.jwt.claim.sub = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
do $$
begin
  begin
    perform public.submit_student_verification('retry@university.example');
    raise exception 'A rejected student bypassed the seven-day retry wait';
  exception when raise_exception then
    if sqlerrm = 'A rejected student bypassed the seven-day retry wait' then raise; end if;
  end;
end $$;
reset role;
update public.student_verification_requests
  set reviewed_at = now() - interval '8 days'
  where student_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
set role authenticated;
select public.submit_student_verification('retry@university.example');
do $$
declare status_value text;
begin
  select status into status_value from public.my_student_verification_status();
  if status_value <> 'pending' then raise exception 'An eligible retry did not reopen a request'; end if;
end $$;
reset role;

\echo 'Student verification privacy, retention and reviewer role checks passed'
