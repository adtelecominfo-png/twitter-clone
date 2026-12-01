-- Keep block-list writes behind a narrow authenticated function. The function
-- derives the blocker from auth.uid() and never accepts an owner identifier.
begin;

revoke all on public.user_blocks from anon, authenticated;
drop policy "block another student" on public.user_blocks;
drop policy "unblock own student" on public.user_blocks;

create or replace function public.set_user_block(target_profile_id uuid, should_block boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to manage blocked accounts.'; end if;
  if target_profile_id is null or target_profile_id = auth.uid() then
    raise exception 'Choose another student.';
  end if;
  if should_block then
    insert into public.user_blocks(blocker_id, blocked_id)
    values (auth.uid(), target_profile_id)
    on conflict (blocker_id, blocked_id) do nothing;
  else
    delete from public.user_blocks
    where blocker_id = auth.uid() and blocked_id = target_profile_id;
  end if;
end;
$$;
revoke all on function public.set_user_block(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_user_block(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
