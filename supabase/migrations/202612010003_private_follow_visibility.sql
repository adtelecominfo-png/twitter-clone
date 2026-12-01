-- Follower/following lists and their counts obey protected-account visibility.
begin;

drop policy "read follows" on public.follows;
create policy "read visible account follows" on public.follows
  for select using (
    follower_id = auth.uid()
    or (
      public.can_view_student(follower_id)
      and public.can_view_student(following_id)
    )
  );

notify pgrst, 'reload schema';
commit;
