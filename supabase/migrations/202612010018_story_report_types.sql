begin;

create or replace function public.create_story_report(target_story_id uuid, report_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_report_id uuid;
begin
  if auth.uid() is null or not public.can_participate() then
    raise exception 'Sign in to report a story.';
  end if;
  if char_length(btrim(coalesce(report_reason, ''))) not between 1 and 1000 then
    raise exception 'Explain your concern in 1–1,000 characters.';
  end if;
  if not public.can_view_story(target_story_id)
    or exists(select 1 from public.stories s where s.id = target_story_id and s.user_id = auth.uid()) then
    raise exception 'This story is not available to report.';
  end if;
  insert into public.reports(story_id, reporter_id, reason, target_type)
    values(target_story_id, auth.uid(), btrim(report_reason), 'story')
    returning id into new_report_id;
  return new_report_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
