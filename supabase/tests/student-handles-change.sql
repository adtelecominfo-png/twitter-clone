\echo 'Checking private, cooldown-limited student handle changes'
insert into auth.users(id, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '{}'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '{}');

set role authenticated;
set request.jwt.claims = '{"aal":"aal1","role":"authenticated"}';
set request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
do $$
declare
  original_handle text;
  changed_handle text;
  next_change timestamptz;
begin
  select username into original_handle
    from public.profiles where id = auth.uid();
  perform set_config('app.test_original_handle', original_handle, false);
  select username, next_change_at into changed_handle, next_change
    from public.change_student_handle('New_Campus_7');
  if changed_handle <> 'new_campus_7' or next_change <= now() then
    raise exception 'A valid handle change did not return the normalized handle and cooldown';
  end if;
  if (select username from public.profiles where id = auth.uid()) <> changed_handle then
    raise exception 'The public profile did not adopt the new handle';
  end if;

  begin
    perform * from public.change_student_handle('another_name');
    raise exception 'A student bypassed the handle-change cooldown';
  exception when raise_exception then
    if sqlerrm = 'A student bypassed the handle-change cooldown' then raise; end if;
  end;

  begin
    perform * from public.change_student_handle(original_handle);
    raise exception 'A student reclaimed their previous handle';
  exception when raise_exception then
    if sqlerrm = 'A student reclaimed their previous handle' then raise; end if;
  end;

  begin
    perform * from public.change_student_handle('bad-handle');
    raise exception 'A student selected a handle outside the allowed format';
  exception when raise_exception then
    if sqlerrm = 'A student selected a handle outside the allowed format' then raise; end if;
  end;
end $$;

set request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
do $$
declare other_handle text;
begin
  select username into other_handle from public.profiles
    where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  begin
    perform * from public.change_student_handle(other_handle);
    raise exception 'A student claimed another account’s handle';
  exception when raise_exception then
    if sqlerrm = 'A student claimed another account’s handle' then raise; end if;
  end;

  begin
    update public.profiles set username = 'direct_edit'
      where id = auth.uid();
    raise exception 'A student changed their handle outside the RPC';
  exception when insufficient_privilege then
    null;
  end;
end $$;

do $$
begin
  if has_table_privilege('authenticated', 'public.reserved_student_handles', 'select')
     or has_table_privilege('anon', 'public.reserved_student_handles', 'select') then
    raise exception 'Anonymous clients can inspect reserved handle history';
  end if;
end $$;
reset role;
do $$
begin
  if not exists (
    select 1 from public.reserved_student_handles
    where username = current_setting('app.test_original_handle')
  ) then
    raise exception 'The previous handle was not reserved';
  end if;
end $$;
delete from public.reserved_student_handles
  where username = current_setting('app.test_original_handle');
delete from auth.users where id in (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
);

\echo 'Private handle history, uniqueness, validation and cooldown checks passed'
