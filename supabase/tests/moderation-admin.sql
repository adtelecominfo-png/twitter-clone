\echo 'Checking MFA-gated moderation and administrative actions'
insert into auth.users(id, raw_user_meta_data) values
('77777777-7777-4777-8777-777777777777', '{"school":"Test campus"}'),
('88888888-8888-4888-8888-888888888888', '{"school":"Test campus"}'),
('99999999-9999-4999-8999-999999999999', '{"school":"Test campus"}'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{"school":"Test campus"}');
insert into public.moderators(user_id, role) values
('77777777-7777-4777-8777-777777777777', 'admin'),
('88888888-8888-4888-8888-888888888888', 'moderator');
insert into public.account_restrictions(user_id, reason)
values ('99999999-9999-4999-8999-999999999999', 'Test-only active restriction');

set role authenticated;
set request.jwt.claim.sub = '77777777-7777-4777-8777-777777777777';
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
do $$
begin
  if public.is_moderator() or public.is_admin() then
    raise exception 'A password-only session received moderator access';
  end if;
  begin
    perform public.admin_dashboard_summary();
    raise exception 'A password-only session read the admin dashboard';
  exception when raise_exception then
    if SQLERRM = 'A password-only session read the admin dashboard' then raise; end if;
  end;
end $$;

set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
do $$
declare summary jsonb;
restriction_count bigint;
begin
  if not public.is_moderator() or not public.is_admin() then
    raise exception 'MFA session did not receive the assigned admin role';
  end if;
  summary := public.admin_dashboard_summary();
  if not (summary ? 'pending_reports') then raise exception 'Admin dashboard summary is incomplete'; end if;
  select count(*) into restriction_count from public.account_restrictions;
  if restriction_count < 1 then
    raise exception 'Admin restriction count was %, admin=%', restriction_count, public.is_admin();
  end if;
end $$;

set request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
insert into public.posts(author_id, body)
values (auth.uid(), 'Report queue test content.');
set request.jwt.claim.sub = '77777777-7777-4777-8777-777777777777';
insert into public.reports(post_id, reporter_id, reason)
select id, auth.uid(), 'Test report for the protected review queue.'
from public.posts where body = 'Report queue test content.';
do $$
declare target_id uuid;
begin
  select id into target_id from public.reports
  where reason = 'Test report for the protected review queue.';
  if not exists(select 1 from public.admin_report_queue() as q where q.report_id = target_id) then
    raise exception 'The MFA-protected report queue omitted its reported post';
  end if;
  perform public.admin_add_report_note(target_id, 'Internal moderation test note.');
  if (select count(*) from public.admin_report_notes(target_id)) <> 1 then
    raise exception 'Internal report notes were not saved';
  end if;
  perform public.admin_resolve_report(target_id, 'resolved', 'Test resolution recorded.');
  if (select status from public.reports where id = target_id) <> 'resolved' then
    raise exception 'Report resolution was not recorded';
  end if;
end $$;

select public.admin_set_content_visibility(
  'post',
  (select id from public.posts where body = 'Report queue test content.'),
  false,
  'Test-only content visibility change.'
);
do $$
begin
  if not exists(select 1 from public.posts where body = 'Report queue test content.') then
    raise exception 'Administrator cannot inspect content hidden for moderation';
  end if;
end $$;

set request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select public.create_story('text','Story report queue test content.',null,null,null,'everyone') as test_story_id \gset
set app.test_story_id = :'test_story_id';
set request.jwt.claim.sub = '88888888-8888-4888-8888-888888888888';
select public.create_story_report(current_setting('app.test_story_id')::uuid,'Test story report for staff review.') as story_report_id \gset
set app.test_story_report_id = :'story_report_id';
set request.jwt.claim.sub = '77777777-7777-4777-8777-777777777777';
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
do $$
begin
  if not exists(select 1 from public.admin_report_queue() q
      where q.report_id=current_setting('app.test_story_report_id')::uuid
        and q.target_type='story' and q.story_id=current_setting('app.test_story_id')::uuid
        and q.story_body='Story report queue test content.') then
    raise exception 'The staff queue did not return the reported story';
  end if;
end $$;
select public.admin_set_content_visibility(
  'story',current_setting('app.test_story_id')::uuid,false,'Test-only story moderation.'
);
do $$
begin
  if exists(select 1 from public.list_story_feed() where story_id=current_setting('app.test_story_id')::uuid) then
    raise exception 'A story hidden by staff remained in the student feed';
  end if;
  if (select story_moderation_status from public.admin_report_queue()
      where report_id=current_setting('app.test_story_report_id')::uuid) <> 'hidden' then
    raise exception 'The story moderation status did not reach the report queue';
  end if;
end $$;

do $$
begin
  if not exists(select 1 from public.admin_report_queue() q
      join public.reports r on r.id = q.report_id
      where r.reason = 'The other student shared a harmful message.'
        and q.target_type = 'message'
        and q.message_body = 'Hello from an anonymous campus account.') then
    raise exception 'The report queue did not expose only the reported private message';
  end if;
  if not exists(select 1 from public.admin_report_queue() q
      join public.reports r on r.id = q.report_id
      where r.reason = 'A reply for the private-message moderation test.'
        and q.target_type = 'message'
        and q.message_body = 'A reply tied to the earlier message.') then
    raise exception 'The report queue omitted a second, individually reported private message';
  end if;
end $$;
select public.admin_set_content_visibility(
  'message',
  (select message_id from public.reports where reason = 'A reply for the private-message moderation test.'),
  false,
  'Test-only private message moderation.'
);
set request.jwt.claim.sub = 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4';
do $$
begin
  if exists(select 1 from public.private_messages
      where id = (select message_id from public.reports
        where reason = 'A reply for the private-message moderation test.')) then
    raise exception 'A message hidden by staff remained visible to conversation participants';
  end if;
end $$;
set request.jwt.claim.sub = '77777777-7777-4777-8777-777777777777';
do $$
begin
  if not exists(select 1 from public.admin_report_queue() q
      join public.reports r on r.id = q.report_id
      where r.reason = 'A reply for the private-message moderation test.'
        and q.target_type = 'message' and q.message_moderation_status = 'hidden'
        and q.message_body = 'A reply tied to the earlier message.') then
    raise exception 'Hiding a private message removed its report evidence or status';
  end if;
end $$;

set request.jwt.claim.sub = '88888888-8888-4888-8888-888888888888';
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
do $$
begin
  if not public.is_moderator() or public.is_admin() then
    raise exception 'Moderator and administrator roles are not separated';
  end if;
  if exists(select 1 from public.account_restrictions) then
    raise exception 'A standard moderator can inspect private account restrictions';
  end if;
  begin
    perform public.admin_search_users('test');
    raise exception 'A standard moderator can search accounts';
  exception when raise_exception then
    if SQLERRM = 'A standard moderator can search accounts' then raise; end if;
  end;
end $$;

select public.admin_add_report_note(
  (select id from public.reports where reason = 'Test report for the protected review queue.'),
  'Staff note retained after access removal.'
);
set request.jwt.claim.sub = '77777777-7777-4777-8777-777777777777';
select public.admin_set_moderator('88888888-8888-4888-8888-888888888888', null);
set request.jwt.claim.sub = '88888888-8888-4888-8888-888888888888';
do $$
begin
  if public.is_moderator() then raise exception 'Deactivated staff still has moderator access'; end if;
  begin
    perform public.admin_report_queue();
    raise exception 'Deactivated staff can still read the report queue';
  exception when raise_exception then
    if SQLERRM = 'Deactivated staff can still read the report queue' then raise; end if;
  end;
end $$;
reset role;
do $$
begin
  if (select count(*) from public.moderation_notes where body = 'Staff note retained after access removal.') <> 1 then
    raise exception 'Removing staff access deleted their historical note';
  end if;
end $$;
set role authenticated;
set request.jwt.claim.sub = '77777777-7777-4777-8777-777777777777';
set request.jwt.claims = '{"aal":"aal2","role":"authenticated"}';
select public.admin_set_moderator('88888888-8888-4888-8888-888888888888', 'moderator');
set request.jwt.claim.sub = '88888888-8888-4888-8888-888888888888';
do $$
begin
  if not public.is_moderator() then raise exception 'Reactivated moderator did not regain access'; end if;
end $$;

reset role;
set role anon;
set request.jwt.claim.sub = '';
set request.jwt.claims = '{"role":"anon","aal":"aal1"}';
do $$
begin
  if exists(select 1 from public.posts where body = 'Report queue test content.') then
    raise exception 'Guests can see hidden posts';
  end if;
end $$;
reset role;
\echo 'MFA gates, role separation, report review and content visibility passed'
