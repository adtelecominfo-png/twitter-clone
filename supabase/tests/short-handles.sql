\echo 'Checking short handles, account-ID independence and collision recovery'
begin;
do $$
begin
  if exists (select 1 from public.profiles where username !~ '^[a-z]+_[a-z0-9]{4}$') then
    raise exception 'Legacy automatic handle was not shortened';
  end if;
end;
$$;
insert into auth.users(id, raw_user_meta_data)
select gen_random_uuid(), '{}'::jsonb from generate_series(1, 500);
do $$
begin
  if exists (select 1 from public.profiles where username !~ '^[a-z]+_[a-z0-9]{4}$') then
    raise exception 'Signup did not produce short handles';
  end if;
  if exists (select 1 from public.profiles where position(replace(id::text, '-', '') in username) > 0) then
    raise exception 'Handle contains account ID';
  end if;
end;
$$;
-- Force a collision rather than relying on chance.
insert into auth.users(id, raw_user_meta_data)
values ('44444444-4444-4444-8444-444444444444', '{}');
update public.profiles set username = 'orbit_aaaa'
where id = '44444444-4444-4444-8444-444444444444';
create sequence public.handle_collision_attempt;
create or replace function public.generate_student_tag(alias text)
returns text language sql volatile set search_path = '' as $$
  select case when nextval('public.handle_collision_attempt') = 1
    then 'orbit_aaaa' else 'orbit_7k2p' end;
$$;
insert into auth.users(id, raw_user_meta_data)
values ('55555555-5555-4555-8555-555555555555', '{}');
do $$
begin
  if (select username from public.profiles where id = '55555555-5555-4555-8555-555555555555') <> 'orbit_7k2p'
     or (select last_value from public.handle_collision_attempt) <> 2 then
    raise exception 'Handle collision was not retried';
  end if;
end;
$$;
rollback;
