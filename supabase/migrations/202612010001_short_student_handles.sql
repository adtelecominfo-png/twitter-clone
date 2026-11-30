begin;

-- Public tags are independent of private account IDs. The unique username
-- index arbitrates collisions, including simultaneous account creation.
create or replace function public.generate_student_tag(alias text)
returns text language sql volatile set search_path = '' as $$
  select lower(alias) || '_' || string_agg(
    substr('abcdefghijklmnopqrstuvwxyz0123456789', 1 + floor(random() * 36)::int, 1), ''
  ) from generate_series(1, 4);
$$;
revoke all on function public.generate_student_tag(text) from public, anon, authenticated;

create or replace function public.handle_new_student()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  alias text;
begin
  alias := (array['Shadow','Cosmic','Velvet','Echo','Nova','Midnight','Orbit','Indigo'])[1 + floor(random() * 8)::int];
  for attempt in 1..100 loop
    begin
      insert into public.profiles(id, username, display_name, avatar_seed, school)
      values (
        new.id, public.generate_student_tag(alias), alias,
        replace(gen_random_uuid()::text, '-', ''),
        left(coalesce(nullif(btrim(new.raw_user_meta_data->>'school'), ''), 'RUN campus'), 100)
      );
      return new;
    exception when unique_violation then
      if attempt = 100 then raise exception 'Could not allocate a unique student handle'; end if;
    end;
  end loop;
  return new;
end;
$$;

-- Only replace the old automatic UUID-based handles. Keep account IDs,
-- display names, custom handles, posts, relationships and avatar seeds intact.
do $$
declare
  student record;
begin
  for student in
    select id, split_part(username, '_', 1) as alias from public.profiles
    where username ~ '^(shadow|cosmic|velvet|echo|nova|midnight|orbit|indigo)_[a-f0-9]{32}$'
      and split_part(username, '_', 2) = replace(id::text, '-', '')
  loop
    for attempt in 1..100 loop
      begin
        update public.profiles set username = public.generate_student_tag(student.alias)
        where id = student.id;
        exit;
      exception when unique_violation then
        if attempt = 100 then raise exception 'Could not shorten a student handle'; end if;
      end;
    end loop;
  end loop;
end;
$$;

commit;
