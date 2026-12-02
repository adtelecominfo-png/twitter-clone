\echo 'Creating two independent student accounts'
insert into auth.users(id, raw_user_meta_data) values
('11111111-1111-4111-8111-111111111111', '{"school":"Test campus"}'),
('22222222-2222-4222-8222-222222222222', '{"school":"Test campus"}');

do $$
begin
  if (select count(*) from public.profiles) <> 2 then raise exception 'Identity trigger failed'; end if;
  if (select count(distinct username) from public.profiles) <> 2 then raise exception 'Duplicate identity'; end if;
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name in ('email','phone','password')) then
    raise exception 'Private fields exposed in profiles';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
insert into public.posts(author_id,body) values('11111111-1111-4111-8111-111111111111','A safe campus conversation.');
insert into public.bookmarks(post_id,user_id)
select id,'11111111-1111-4111-8111-111111111111' from public.posts limit 1;

do $$
begin
  begin
    insert into public.posts(author_id,body) values('22222222-2222-4222-8222-222222222222','Forged author');
    raise exception 'Author impersonation was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set username='hijacked' where id=auth.uid();
    raise exception 'Username restriction bypassed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.posts(author_id,body,created_at) values(auth.uid(),'Backdated spam',now()-interval '1 day');
    raise exception 'Timestamp forgery was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.moderators(user_id) values(auth.uid());
    raise exception 'Role escalation was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.posts(author_id,body) values(auth.uid(),'Contact a.person@example.invalid');
    raise exception 'Email-address check was bypassed';
  exception when raise_exception then
    if SQLERRM = 'Email-address check was bypassed' then raise; end if;
  end;
end $$;

\echo 'Checking private bookmarks and owner-only deletes'
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
do $$
begin
  if exists(select 1 from public.bookmarks) then raise exception 'Another student can read private bookmarks'; end if;
  delete from public.posts where author_id='11111111-1111-4111-8111-111111111111';
  if not exists(select 1 from public.posts) then raise exception 'Another student deleted a post'; end if;
end $$;

insert into public.likes(post_id,user_id)
select id,auth.uid() from public.posts limit 1;
insert into public.comments(post_id,author_id,body)
select id,auth.uid(),'A considerate reply.' from public.posts limit 1;
insert into public.reposts(post_id,user_id)
select id,auth.uid() from public.posts limit 1;
insert into public.follows(follower_id,following_id)
values(auth.uid(),'11111111-1111-4111-8111-111111111111');
insert into public.reports(post_id,reporter_id,reason)
select id,auth.uid(),'Please review this content.' from public.posts limit 1;
insert into public.community_members(community_id,user_id)
select id,auth.uid() from public.communities limit 1;

do $$
begin
  if exists(select 1 from public.notifications) then raise exception 'Notification privacy failed'; end if;
  begin
    insert into storage.objects(bucket_id,name) values('post-media','11111111-1111-4111-8111-111111111111/forged.png');
    raise exception 'Media namespace forgery was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into storage.objects(bucket_id,name,metadata) values(
  'post-media','22222222-2222-4222-8222-222222222222/own.png',
  '{"mimetype":"image/png","size":1024}'::jsonb
);

\echo 'Checking recipient notifications and confidential reporting'
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$
begin
  if (select count(*) from public.notifications) <> 4 then raise exception 'Activity notifications did not arrive'; end if;
  if exists(select 1 from public.reports) then raise exception 'Reported student can identify the reporter'; end if;
  begin
    update public.notifications set actor_id=auth.uid();
    raise exception 'Notification actor forgery allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
update public.notifications set read=true;

reset role;
insert into public.account_restrictions(user_id,reason) values('22222222-2222-4222-8222-222222222222','Test restriction');
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
do $$
begin
  begin
    insert into public.posts(author_id,body) values(auth.uid(),'Restricted post');
    raise exception 'Restricted account posted content';
  exception when insufficient_privilege then null;
  end;
end $$;

\echo 'Checking guest access does not expose saved posts or notifications'
reset role;
set role anon;
set request.jwt.claim.sub = '';
do $$
begin
  if not exists(select 1 from public.posts) then raise exception 'Public feed is inaccessible'; end if;
  if exists(select 1 from public.bookmarks) then raise exception 'Guest read private bookmarks'; end if;
  begin
    perform 1 from public.notifications;
    raise exception 'Guest could query notifications';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
\echo 'All access-control assertions passed'
