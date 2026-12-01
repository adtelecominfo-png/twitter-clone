\echo 'Checking student blocks and mutes'
insert into auth.users(id, raw_user_meta_data) values
('12121212-1212-4121-8121-121212121212', '{"school":"Test campus"}'),
('34343434-3434-4343-8434-343434343434', '{"school":"Test campus"}');

set role authenticated;
set request.jwt.claim.sub = '12121212-1212-4121-8121-121212121212';
insert into public.posts(author_id, body)
values (auth.uid(), 'Block and mute owner post.');
insert into public.follows(follower_id, following_id)
values (auth.uid(), '34343434-3434-4343-8434-343434343434');

set request.jwt.claim.sub = '34343434-3434-4343-8434-343434343434';
insert into public.posts(author_id, body)
values (auth.uid(), 'Post from the other student.');
insert into public.comments(post_id, author_id, body)
select id, auth.uid(), 'A comment that can be muted.'
from public.posts where body = 'Block and mute owner post.';

set request.jwt.claim.sub = '12121212-1212-4121-8121-121212121212';
insert into public.account_preferences(user_id, private_account)
values (auth.uid(), true);
set request.jwt.claim.sub = '34343434-3434-4343-8434-343434343434';
insert into public.follow_requests(requester_id, target_id)
values (auth.uid(), '12121212-1212-4121-8121-121212121212');
set request.jwt.claim.sub = '12121212-1212-4121-8121-121212121212';
insert into public.user_mutes(muter_id, muted_id)
values (auth.uid(), '34343434-3434-4343-8434-343434343434');
do $$
begin
  if exists(select 1 from public.posts where body = 'Post from the other student.') then
    raise exception 'Muted account post is visible in the feed';
  end if;
  if exists(select 1 from public.comments where body = 'A comment that can be muted.') then
    raise exception 'Muted account comment is visible';
  end if;
  if not exists(select 1 from public.profiles where id = '34343434-3434-4343-8434-343434343434') then
    raise exception 'Muting unexpectedly hid the profile';
  end if;
  if (select count(*) from public.user_mutes) <> 1 then
    raise exception 'Student cannot see their own muted-account list';
  end if;
end $$;
delete from public.user_mutes where muted_id = '34343434-3434-4343-8434-343434343434';
do $$
begin
  if not exists(select 1 from public.posts where body = 'Post from the other student.') then
    raise exception 'Unmuting did not restore feed visibility';
  end if;
end $$;

select public.set_user_block('34343434-3434-4343-8434-343434343434', true);
do $$
begin
  if public.can_view_student('34343434-3434-4343-8434-343434343434') then
    raise exception 'Blocking did not hide the target from the blocker';
  end if;
  if exists(select 1 from public.posts where body = 'Post from the other student.') then
    raise exception 'Blocked student post is still visible';
  end if;
  if exists(select 1 from public.follows
      where (follower_id, following_id) in (
        ('12121212-1212-4121-8121-121212121212'::uuid,'34343434-3434-4343-8434-343434343434'::uuid),
        ('34343434-3434-4343-8434-343434343434'::uuid,'12121212-1212-4121-8121-121212121212'::uuid)
      )) then
    raise exception 'Blocking did not remove the follow relationship';
  end if;
  if exists(select 1 from public.follow_requests
      where (requester_id, target_id) in (
        ('12121212-1212-4121-8121-121212121212'::uuid,'34343434-3434-4343-8434-343434343434'::uuid),
        ('34343434-3434-4343-8434-343434343434'::uuid,'12121212-1212-4121-8121-121212121212'::uuid)
      )) then
    raise exception 'Blocking did not remove pending follow requests';
  end if;
  if exists(select 1 from public.profiles where id = '34343434-3434-4343-8434-343434343434') then
    raise exception 'Blocking did not hide the target profile from both students';
  end if;
  if not exists(select 1 from public.my_safety_list('blocked')
      where profile_id = '34343434-3434-4343-8434-343434343434') then
    raise exception 'Block owner cannot review their private blocked-account list';
  end if;
  begin
    insert into public.user_blocks(blocker_id, blocked_id)
    values (auth.uid(), '34343434-3434-4343-8434-343434343434');
    raise exception 'Direct writes bypassed the block-control function';
  exception when insufficient_privilege then null;
  end;
end $$;

set request.jwt.claim.sub = '34343434-3434-4343-8434-343434343434';
do $$
begin
  if public.can_view_student('12121212-1212-4121-8121-121212121212') then
    raise exception 'The blocked student can still view the blocker';
  end if;
  if exists(select 1 from public.profiles where id = '12121212-1212-4121-8121-121212121212') then
    raise exception 'The blocked student can still find the blocker profile';
  end if;
  if exists(select 1 from public.my_safety_list('blocked')
      where profile_id = '12121212-1212-4121-8121-121212121212') then
    raise exception 'A student can read another account''s private block list';
  end if;
  if exists(select 1 from public.posts where body = 'Block and mute owner post.') then
    raise exception 'The blocked student can still view the blocker post';
  end if;
  begin
    insert into public.follows(follower_id, following_id)
    values (auth.uid(), '12121212-1212-4121-8121-121212121212');
    raise exception 'The blocked student could follow the blocker again';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role anon;
set request.jwt.claim.sub = '';
do $$
begin
  if not exists(select 1 from public.posts where body = 'Post from the other student.') then
    raise exception 'Public feed access changed for logged-out visitors';
  end if;
  begin
    perform 1 from public.my_safety_list('blocked');
    raise exception 'A guest can access a private safety list';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
\echo 'Student safety-control assertions passed'
