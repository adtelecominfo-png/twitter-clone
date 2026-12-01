\echo 'Checking anonymous polls, private votes and vote rules'
insert into auth.users(id, raw_user_meta_data) values
('56565656-5656-4565-8565-565656565656', '{"school":"Poll test campus"}'),
('78787878-7878-4787-8787-787878787878', '{"school":"Poll test campus"}');

set role authenticated;
set request.jwt.claim.sub = '56565656-5656-4565-8565-565656565656';
select public.create_poll_post(
  'Which campus snack wins?',
  array['Plantain chips','Puff puff','Chin chin'],
  24,
  null
) as poll_post_id \gset
set app.test_poll_id = :'poll_post_id';
select option_id as first_option_id
from public.get_poll_details(array[:'poll_post_id'::uuid])
where option_position = 0 \gset
select option_id as second_option_id
from public.get_poll_details(array[:'poll_post_id'::uuid])
where option_position = 1 \gset

do $$
begin
  if (select count(*) from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])) <> 3 then
    raise exception 'Poll choices were not returned to the post owner';
  end if;
  if exists(select 1 from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])
      where results_visible or vote_count is not null or total_votes is not null) then
    raise exception 'Unvoted students can see poll results early';
  end if;
  begin
    perform 1 from public.poll_votes where post_id = current_setting('app.test_poll_id')::uuid;
    raise exception 'Direct poll-vote access exposed private voter data';
  exception when insufficient_privilege then null;
  end;
end $$;

select public.cast_poll_vote(:'poll_post_id'::uuid, :'first_option_id'::uuid);
do $$
begin
  if not exists(select 1 from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])
      where viewer_option_id = option_id and vote_count = 1 and total_votes = 1 and results_visible) then
    raise exception 'A submitted vote did not reveal private aggregate results to its owner';
  end if;
end $$;

set request.jwt.claim.sub = '78787878-7878-4787-8787-787878787878';
do $$
begin
  if (select count(*) from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])) <> 3 then
    raise exception 'Another student cannot view the public poll';
  end if;
  if exists(select 1 from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])
      where results_visible or vote_count is not null or total_votes is not null) then
    raise exception 'Poll results are exposed before this student votes';
  end if;
end $$;
select public.cast_poll_vote(:'poll_post_id'::uuid, :'second_option_id'::uuid);
select public.cast_poll_vote(:'poll_post_id'::uuid, :'first_option_id'::uuid);
do $$
begin
  if not exists(select 1 from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])
      where option_position = 0 and vote_count = 2 and total_votes = 2) then
    raise exception 'Changing a poll answer duplicated or lost the student''s vote';
  end if;
end $$;

reset role;
set role anon;
set request.jwt.claim.sub = '';
do $$
begin
  if exists(select 1 from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])
      where results_visible or vote_count is not null or total_votes is not null) then
    raise exception 'Guest visitors can see live poll results without voting';
  end if;
  begin
    perform public.cast_poll_vote(
      current_setting('app.test_poll_id')::uuid,
      gen_random_uuid()
    );
    raise exception 'Guest visitors were allowed to vote';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = '78787878-7878-4787-8787-787878787878';
do $$
declare rejected boolean := false;
begin
  begin
    perform public.create_poll_post('Too few choices?', array['Only one'], 24, null);
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'The poll creator accepted fewer than two choices'; end if;

  rejected := false;
  begin
    perform public.create_poll_post('Duplicate answers?', array['Yes','yes'], 24, null);
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'The poll creator accepted duplicate choices'; end if;
end $$;

reset role;
update public.post_polls set ends_at = now() - interval '1 second'
where post_id = current_setting('app.test_poll_id')::uuid;
set role authenticated;
set request.jwt.claim.sub = '56565656-5656-4565-8565-565656565656';
do $$
begin
  if exists(select 1 from public.get_poll_details(array[current_setting('app.test_poll_id')::uuid])
      where not results_visible or vote_count is null) then
    raise exception 'Closed poll results were not released';
  end if;
  begin
    perform public.cast_poll_vote(
      current_setting('app.test_poll_id')::uuid,
      gen_random_uuid()
    );
    raise exception 'A closed poll accepted a vote';
  exception when raise_exception then
    if sqlerrm = 'A closed poll accepted a vote' then raise; end if;
  end;
end $$;
reset role;
\echo 'Anonymous poll and vote privacy assertions passed'
