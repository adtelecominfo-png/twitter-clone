\echo 'Checking quote reposts and changing source visibility'
insert into auth.users(id, raw_user_meta_data) values
('81818181-8181-4181-8181-818181818181', '{"school":"Quote test campus"}'),
('92929292-9292-4292-8292-929292929292', '{"school":"Quote test campus"}'),
('a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3', '{"school":"Quote test campus"}');

set role authenticated;
set request.jwt.claim.sub = '81818181-8181-4181-8181-818181818181';
insert into public.posts(author_id, body, content_warning)
values (auth.uid(), 'The source post for a quote.', 'Sensitive source') returning id \gset
set app.quote_source_id = :'id';

set request.jwt.claim.sub = '92929292-9292-4292-8292-929292929292';
select public.create_quote_post('Adding a thought to the source.', current_setting('app.quote_source_id')::uuid, null)
  as quote_post_id \gset
set app.quote_post_id = :'quote_post_id';
do $$
begin
  if (select count(*) from public.get_quote_details(array[current_setting('app.quote_post_id')::uuid])
      where post_id = current_setting('app.quote_post_id')::uuid
        and quoted_post_id = current_setting('app.quote_source_id')::uuid
        and quoted_body = 'The source post for a quote.'
        and quoted_content_warning = 'Sensitive source'
        and quoted_author_id = '81818181-8181-4181-8181-818181818181') <> 1 then
    raise exception 'A student could not view an accessible quoted post';
  end if;
  if (select quote_count from public.get_quote_details(array[current_setting('app.quote_source_id')::uuid])) <> 1 then
    raise exception 'The source post did not count its quote repost';
  end if;
  if not exists(select 1 from public.get_quote_details(array[current_setting('app.quote_source_id')::uuid])
      where viewer_quoted) then
    raise exception 'A quote author was not identified for their own quoted post';
  end if;
  begin
    insert into public.posts(author_id, body, quote_post_id)
    values (auth.uid(), 'A direct quote write', current_setting('app.quote_source_id')::uuid);
    raise exception 'Direct quote references bypassed the quote creation RPC';
  exception when insufficient_privilege then null;
  end;
end $$;

set request.jwt.claim.sub = '81818181-8181-4181-8181-818181818181';
insert into public.account_preferences(user_id, private_account) values (auth.uid(), true);

set request.jwt.claim.sub = '92929292-9292-4292-8292-929292929292';
do $$
declare hidden_source boolean := false;
begin
  if exists(select 1 from public.get_quote_details(array[current_setting('app.quote_source_id')::uuid])) then
    raise exception 'The RPC exposed a private source post by ID';
  end if;
  if not exists(select 1 from public.get_quote_details(array[current_setting('app.quote_post_id')::uuid])
      where quoted_post_id = current_setting('app.quote_source_id')::uuid
        and quoted_body is null and quoted_author_id is null) then
    raise exception 'A quote revealed its source after the original account became private';
  end if;
  begin
    perform public.create_quote_post(
      'A second quote of a private source.',
      current_setting('app.quote_source_id')::uuid,
      null
    );
  exception when raise_exception then hidden_source := true;
  end;
  if not hidden_source then raise exception 'A student quoted a post that is no longer visible'; end if;
end $$;

reset role;
set role anon;
set request.jwt.claim.sub = '';
do $$
begin
  if exists(select 1 from public.get_quote_details(array[current_setting('app.quote_source_id')::uuid])) then
    raise exception 'A guest accessed a private source through the quote-details RPC';
  end if;
  if not exists(select 1 from public.get_quote_details(array[current_setting('app.quote_post_id')::uuid])
      where quoted_body is null and quoted_author_id is null) then
    raise exception 'The quote card disclosed a private source to a guest';
  end if;
end $$;
reset role;
\echo 'Quote privacy and visibility assertions passed'
