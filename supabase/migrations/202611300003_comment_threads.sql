-- Preserve existing comments as roots; replies can only target the same post.
alter table public.comments
  add column parent_comment_id uuid references public.comments(id) on delete set null,
  add column reply_count integer not null default 0 check (reply_count >= 0),
  add constraint comments_not_own_parent check (parent_comment_id is distinct from id);

create index comments_thread_page_idx
  on public.comments(post_id, parent_comment_id, created_at desc, id desc);

grant insert(parent_comment_id) on public.comments to authenticated;

create function public.check_comment_parent()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.parent_comment_id is not null and not exists (
    select 1 from public.comments
    where id = new.parent_comment_id and post_id = new.post_id
  ) then
    raise exception 'The comment being replied to is unavailable for this post.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger comments_parent_guard before insert on public.comments
  for each row execute function public.check_comment_parent();

create function public.maintain_comment_thread()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  parent_author uuid;
  post_author uuid;
begin
  if TG_OP = 'DELETE' then
    if old.parent_comment_id is not null then
      update public.comments set reply_count = greatest(0, reply_count - 1)
        where id = old.parent_comment_id;
    end if;
    return old;
  end if;
  if new.parent_comment_id is not null then
    update public.comments set reply_count = reply_count + 1
      where id = new.parent_comment_id;
    select c.author_id, p.author_id into parent_author, post_author
      from public.comments c join public.posts p on p.id = new.post_id
      where c.id = new.parent_comment_id;
    -- The existing social trigger already alerts the post owner.
    if parent_author is distinct from new.author_id
       and parent_author is distinct from post_author then
      insert into public.notifications(recipient_id, actor_id, kind, post_id)
        values(parent_author, new.author_id, 'comment', new.post_id);
    end if;
  end if;
  return new;
end;
$$;

create trigger comments_thread_activity after insert or delete on public.comments
  for each row execute function public.maintain_comment_thread();

revoke all on function public.check_comment_parent() from public, anon, authenticated;
revoke all on function public.maintain_comment_thread() from public, anon, authenticated;

notify pgrst, 'reload schema';
