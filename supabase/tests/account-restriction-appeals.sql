\echo 'Checking private student appeals and MFA-protected administrator review'
insert into auth.users(id, raw_user_meta_data) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', '{}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '{}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', '{}');
insert into public.moderators(user_id, role)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', 'admin');
insert into public.account_restrictions(user_id, reason)
values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'Test-only appeal restriction'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Second test-only restriction');

set role authenticated;
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
do $$
declare
  appeal_id uuid;
  own_status record;
begin
  select * into own_status from public.my_account_restriction_appeal();
  if not own_status.restricted or own_status.appeal_id is not null then
    raise exception 'The student did not receive their own active restriction state';
  end if;
  appeal_id := public.submit_account_restriction_appeal(
    'I believe this restriction was applied in error. Please review the context.'
  );
  select * into own_status from public.my_account_restriction_appeal();
  if own_status.appeal_id <> appeal_id or own_status.appeal_status <> 'pending'
     or own_status.appeal_text not like 'I believe this restriction%' then
    raise exception 'The submitted appeal was not visible to its owner';
  end if;
  begin
    perform public.submit_account_restriction_appeal('A second appeal should not work.');
    raise exception 'A student submitted a duplicate appeal for the same restriction';
  exception when raise_exception then
    if sqlerrm = 'A student submitted a duplicate appeal for the same restriction' then raise; end if;
  end;
  if has_table_privilege('authenticated', 'public.account_restriction_appeals', 'select') then
    raise exception 'Students can query the private appeals table directly';
  end if;
end $$;

set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
do $$
declare own_status record;
begin
  select * into own_status from public.my_account_restriction_appeal();
  if not own_status.restricted or own_status.appeal_id is not null or own_status.appeal_text is not null then
    raise exception 'One student received another student’s private appeal';
  end if;
  begin
    perform public.admin_restriction_appeal_queue();
    raise exception 'A non-staff student read the appeal queue';
  exception when raise_exception then
    if sqlerrm = 'A non-staff student read the appeal queue' then raise; end if;
  end;
end $$;

set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
do $$
declare queue_count integer;
begin
  begin
    perform public.admin_restriction_appeal_queue();
    raise exception 'An administrator without MFA read the appeal queue';
  exception when raise_exception then
    if sqlerrm = 'An administrator without MFA read the appeal queue' then raise; end if;
  end;
end $$;

set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
do $$
declare
  appeal_uuid uuid;
  resolved_status text;
begin
  select appeal_id into appeal_uuid from public.admin_restriction_appeal_queue()
    where student_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  if appeal_uuid is null then raise exception 'MFA admin queue omitted the pending appeal'; end if;
  resolved_status := public.admin_resolve_restriction_appeal(
    appeal_uuid, 'accepted', 'The restriction was applied in error; restored participation.'
  );
  if resolved_status <> 'accepted'
     or exists(select 1 from public.account_restrictions
       where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1') then
    raise exception 'Accepting the appeal did not clear the matching restriction';
  end if;
  if not exists(select 1 from public.moderation_audit_events
      where action = 'accept_restriction_appeal' and target_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1') then
    raise exception 'The appeal decision did not create an audit event';
  end if;

end $$;

set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
select public.submit_account_restriction_appeal(
  'I would like the second restriction reviewed by the team.'
) as declined_appeal_id \gset
set app.declined_appeal_id = :'declined_appeal_id';
set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
select public.admin_resolve_restriction_appeal(
  current_setting('app.declined_appeal_id')::uuid,
  'declined',
  'The review confirmed the restriction was correctly applied.'
);
set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
do $$
declare own_status record;
begin
  select * into own_status from public.my_account_restriction_appeal();
  if not own_status.restricted or own_status.appeal_status <> 'declined' then
    raise exception 'Declining an appeal incorrectly lifted its restriction';
  end if;
  begin
    perform public.submit_account_restriction_appeal('A second appeal for the same sanction.');
    raise exception 'A student appealed the same restriction more than once';
  exception when raise_exception then
    if sqlerrm = 'A student appealed the same restriction more than once' then raise; end if;
  end;
end $$;
reset role;
update public.account_restrictions
  set reason = 'Updated test-only restriction', created_at = now() + interval '1 second'
  where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
select public.submit_account_restriction_appeal(
  'Please review this changed restriction and its updated context.'
) as stale_appeal_id \gset
set app.stale_appeal_id = :'stale_appeal_id';
reset role;
update public.account_restrictions
  set reason = 'Newer test-only restriction', created_at = now() + interval '2 seconds'
  where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
do $$
declare result_status text;
begin
  result_status := public.admin_resolve_restriction_appeal(
    current_setting('app.stale_appeal_id')::uuid, 'accepted',
    'Review the updated restriction before deciding.'
  );
  if result_status <> 'superseded'
     or not exists(select 1 from public.account_restrictions
       where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2') then
    raise exception 'A stale appeal incorrectly cleared a newer restriction';
  end if;
end $$;

reset role;
delete from auth.users where id in (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'
);
\echo 'Private appeals, account ownership, MFA review, stale sanctions and audit checks passed'
