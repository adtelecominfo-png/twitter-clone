\echo 'Checking same-post comment threads and notification ownership'
insert into auth.users(id, raw_user_meta_data) values
('33333333-3333-4333-8333-333333333333', '{}'),
('44444444-4444-4444-8444-444444444444', '{}');

set role authenticated;
set request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';
insert into public.posts(author_id,body) values(auth.uid(),'Thread test post'),(auth.uid(),'Other thread test post');
set request.jwt.claim.sub = '44444444-4444-4444-8444-444444444444';
insert into public.comments(post_id,author_id,body)
select id,auth.uid(),'Thread root' from public.posts where body='Thread test post';

set request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';
insert into public.comments(post_id,author_id,body,parent_comment_id)
select post_id,auth.uid(),'Thread child',id from public.comments where body='Thread root';
update public.comments set body='Edited thread child' where body='Thread child';
do $$
begin
  if (select reply_count from public.comments where body='Thread root') <> 1 then
    raise exception 'Parent reply count did not update';
  end if;
  if not exists(select 1 from public.comments
      where body='Edited thread child' and edited_at is not null and parent_comment_id is not null) then
    raise exception 'A student could not edit their own comment with a server timestamp';
  end if;
  if (select reply_count from public.comments where body='Thread root') <> 1 then
    raise exception 'Editing a comment changed the parent reply count';
  end if;
  begin
    update public.comments set body='Email me at reply@example.invalid'
      where body='Edited thread child';
    raise exception 'An edited comment accepted an email address';
  exception when raise_exception then
    if sqlerrm = 'An edited comment accepted an email address' then raise; end if;
  end;
  begin
    insert into public.comments(post_id,author_id,body,parent_comment_id)
    select p.id,auth.uid(),'Invalid cross-post reply',c.id
    from public.posts p cross join public.comments c
    where p.body='Other thread test post' and c.body='Thread root';
    raise exception 'Cross-post parent was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.comments(post_id,author_id,body,reply_count)
    select id,auth.uid(),'Forged reply count',100 from public.posts where body='Thread test post';
    raise exception 'Reply count could be forged';
  exception when insufficient_privilege then null;
  end;
end $$;

set request.jwt.claim.sub = '44444444-4444-4444-8444-444444444444';
do $$
begin
  update public.comments set body='Foreign edit attempt' where body='Edited thread child';
  if found then raise exception 'A student could edit another account''s reply'; end if;
  if (select count(*) from public.notifications where recipient_id=auth.uid() and kind='comment') <> 1 then
    raise exception 'Reply author notification missing or duplicated';
  end if;
end $$;
insert into public.comments(post_id,author_id,body,parent_comment_id)
select post_id,auth.uid(),'Thread grandchild',id from public.comments where body='Edited thread child';

set request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';
do $$
begin
  if (select count(*) from public.notifications where recipient_id=auth.uid() and kind='comment') <> 2 then
    raise exception 'Post owner was notified twice for the same reply';
  end if;
end $$;

set request.jwt.claim.sub = '44444444-4444-4444-8444-444444444444';
delete from public.comments where body='Thread grandchild';
do $$
begin
  if (select reply_count from public.comments where body='Edited thread child') <> 0 then
    raise exception 'Reply count did not decrease after deletion';
  end if;
end $$;
delete from public.comments where body='Thread root';
do $$
begin
  if not exists(select 1 from public.comments where body='Edited thread child' and parent_comment_id is null) then
    raise exception 'Deleting a parent removed another student reply';
  end if;
end $$;
reset role;
\echo 'Comment thread assertions passed'
