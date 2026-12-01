-- Students may edit only the text of their own visible comments. The public
-- edit timestamp is server-owned; author, post, parent and reply counters stay fixed.
begin;

alter table public.comments add column edited_at timestamptz;
grant update(body) on public.comments to authenticated;

create policy "edit own visible comments" on public.comments
  for update to authenticated
  using (
    author_id = auth.uid()
    and moderation_status = 'visible'
    and public.can_participate()
    and exists (
      select 1 from public.posts
      where posts.id = comments.post_id
        and posts.moderation_status = 'visible'
        and public.can_view_student(posts.author_id)
        and not public.is_muted_by_viewer(posts.author_id)
    )
  )
  with check (
    author_id = auth.uid()
    and moderation_status = 'visible'
    and public.can_participate()
    and exists (
      select 1 from public.posts
      where posts.id = comments.post_id
        and posts.moderation_status = 'visible'
        and public.can_view_student(posts.author_id)
        and not public.is_muted_by_viewer(posts.author_id)
    )
  );

create function public.validate_comment_edit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or new.author_id <> auth.uid() then
    raise exception 'You can edit only your own reply.';
  end if;
  if not public.can_participate() then
    raise exception 'This account cannot edit replies right now.';
  end if;
  if char_length(btrim(coalesce(new.body, ''))) not between 1 and 1000 then
    raise exception 'Keep your reply between 1 and 1,000 characters.';
  end if;
  if new.body ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
    raise exception 'Remove email addresses before posting. Do not publish personal contact information.';
  end if;
  new.body := btrim(new.body);
  new.edited_at := now();
  return new;
end;
$$;

create trigger comments_edit_guard
  before update of body on public.comments
  for each row execute function public.validate_comment_edit();
revoke all on function public.validate_comment_edit() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
