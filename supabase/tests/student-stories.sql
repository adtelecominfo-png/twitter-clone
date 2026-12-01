\echo 'Checking story audiences, expiry, private activity and reports'
insert into auth.users(id, raw_user_meta_data) values
('e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1', '{"school":"Story test campus"}'),
('f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2', '{"school":"Story test campus"}'),
('b7b7b7b7-b7b7-47b7-87b7-b7b7b7b7b7b7', '{"school":"Story test campus"}');

set role authenticated;
set request.jwt.claim.sub = 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1';
insert into public.account_preferences(user_id,story_visibility) values (auth.uid(),'followers');
select public.create_story('text', 'A temporary text story with no public viewers list.', null, null, null, null) as story_id \gset
set app.test_story_id = :'story_id';
do $$
begin
  if (select count(*) from public.list_story_feed() where story_id=current_setting('app.test_story_id')::uuid) <> 1 then
    raise exception 'The story owner could not see their live story';
  end if;
  begin
    insert into public.stories(user_id,story_kind,body,audience)
    values (auth.uid(),'text','Direct writes must be rejected.','everyone');
    raise exception 'A student bypassed the story creation function';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_story('text','Contact me at student@example.edu.',null,null,null,null);
    raise exception 'A student posted an email address in a story';
  exception when raise_exception then
    if sqlerrm = 'A student posted an email address in a story' then raise; end if;
  end;
end $$;

do $$
declare n integer; denied boolean := false;
begin
  for n in 1..19 loop
    perform public.create_story('text','Rate-limit test story ' || n,null,null,null,null);
  end loop;
  begin
    perform public.create_story('text','One story too many.',null,null,null,null);
    raise exception 'The story rate limit was bypassed';
  exception when raise_exception then
    if sqlerrm = 'The story rate limit was bypassed' then raise; end if;
    denied := true;
  end;
  if not denied then raise exception 'The story rate limit was not enforced'; end if;
end $$;

set request.jwt.claim.sub = 'f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2';
do $$
begin
  if exists(select 1 from public.list_story_feed() where story_id=current_setting('app.test_story_id')::uuid) then
    raise exception 'A non-follower read a followers-only story';
  end if;
  begin
    perform public.record_story_view(current_setting('app.test_story_id')::uuid);
    raise exception 'A non-follower recorded a view of a protected story';
  exception when raise_exception then
    if sqlerrm = 'A non-follower recorded a view of a protected story' then raise; end if;
  end;
end $$;
insert into public.follows(follower_id,following_id)
values (auth.uid(),'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1');
select public.record_story_view(current_setting('app.test_story_id')::uuid);
select public.toggle_story_reaction(current_setting('app.test_story_id')::uuid,'💜');
select public.send_story_reply(current_setting('app.test_story_id')::uuid,'A private story reply.');
select public.create_story_report(current_setting('app.test_story_id')::uuid,'This story needs a safety review.') as story_report_id \gset
set app.test_story_report_id = :'story_report_id';
do $$
declare views_protected boolean := false; reactions_protected boolean := false;
begin
  begin perform 1 from public.story_views; exception when insufficient_privilege then views_protected := true; end;
  begin perform 1 from public.story_reactions; exception when insufficient_privilege then reactions_protected := true; end;
  if not views_protected then raise exception 'A viewer could see the private story-view identities'; end if;
  if not reactions_protected then raise exception 'A viewer could see private story-reaction identities'; end if;
  if (select count(*) from public.story_replies where body='A private story reply.') <> 1 then
    raise exception 'A story reply sender could not read their own reply';
  end if;
  if not exists(select 1 from public.reports where id=current_setting('app.test_story_report_id')::uuid
      and story_id=current_setting('app.test_story_id')::uuid) then
    raise exception 'A story report was not stored in the moderation queue';
  end if;
  if exists(select 1 from public.notifications where recipient_id=auth.uid() and kind='story_reply') then
    raise exception 'A story reply notified the wrong student';
  end if;
end $$;

set request.jwt.claim.sub = 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1';
do $$
begin
  if (select view_count from public.list_story_feed() where story_id=current_setting('app.test_story_id')::uuid) <> 1 then
    raise exception 'The story owner did not receive an aggregate view count';
  end if;
  if (select reaction_count from public.list_story_feed() where story_id=current_setting('app.test_story_id')::uuid) <> 1 then
    raise exception 'Story reaction counts were not aggregated';
  end if;
  if (select reply_count from public.list_story_feed() where story_id=current_setting('app.test_story_id')::uuid) <> 1 then
    raise exception 'Story reply counts were not aggregated';
  end if;
  if (select count(*) from public.story_replies where story_id=current_setting('app.test_story_id')::uuid) <> 1 then
    raise exception 'The story owner could not read replies to their story';
  end if;
  if (select count(*) from public.notifications where recipient_id=auth.uid() and kind='story_reply') <> 1 then
    raise exception 'The story owner did not receive a reply notification';
  end if;
end $$;

reset role;
update public.stories set expires_at=now()-interval '1 minute'
where id=current_setting('app.test_story_id')::uuid;
set role authenticated;
set request.jwt.claim.sub = 'f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2';
do $$
begin
  if exists(select 1 from public.list_story_feed() where story_id=current_setting('app.test_story_id')::uuid) then
    raise exception 'An expired story remained visible in the feed';
  end if;
  begin
    perform public.create_story_report(current_setting('app.test_story_id')::uuid,'A report after expiry.');
    raise exception 'An expired story was still reportable';
  exception when raise_exception then
    if sqlerrm = 'An expired story was still reportable' then raise; end if;
  end;
end $$;
set request.jwt.claim.sub = 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1';
select public.cleanup_my_expired_stories();
do $$
begin
  if exists(select 1 from public.stories where id=current_setting('app.test_story_id')::uuid) then
    raise exception 'The story owner could not clean up expired stories';
  end if;
end $$;
reset role;
\echo 'Story privacy, expiration and activity assertions passed'
