-- Rollback for 0156 (professional growth). NOT a migration: run by hand only
-- if 0156 must be undone, and only BEFORE anyone has used it.
--
-- It refuses to run if any work, check-in, review or assignment exists, so it
-- can never erase someone's professional growth records. (If records exist,
-- leave 0156 in place: the app works with it, and turning the feature off is
-- a code change, not a database one.)
--
-- Leaves the 0056 cycles and goals exactly as they were, except the
-- is_focus column, which is removed only if no goal is marked as a focus.

do $$
begin
  if exists (select 1 from public.growth_entries) or exists (select 1 from public.growth_checkins)
     or exists (select 1 from public.growth_reviews) or exists (select 1 from public.growth_assignments) then
    raise exception 'Professional growth records exist. Rollback refused so nothing is lost.';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'growth-files') then
    raise exception 'Files exist in growth-files. Rollback refused so nothing is lost.';
  end if;
end $$;

drop policy if exists growth_files_read on storage.objects;
drop policy if exists growth_files_upload on storage.objects;
drop policy if exists growth_files_cleanup on storage.objects;
delete from storage.buckets where id = 'growth-files';

drop table if exists public.growth_audit, public.growth_suggestion_decisions, public.growth_review_acks, public.growth_review_items,
  public.growth_reviews, public.growth_checkins, public.growth_replies, public.growth_entry_audience, public.growth_entry_versions,
  public.growth_entries, public.growth_assignments;

drop function if exists public.growth_share(uuid, integer, uuid[], boolean), public.growth_unshare(uuid), public.growth_issue_review(uuid, integer, text, date),
  public.growth_cycle_summaries(uuid), public.growth_people(uuid), public.growth_my_assignments(), public.growth_can_read_file(text),
  public.growth_can_add_to(uuid), public.growth_entry_open(uuid), public.growth_can_see_entry(uuid), public.growth_eligible(uuid, uuid),
  public.growth_related(uuid), public.growth_has(text, uuid), public.growth_is_admin(),
  public.growth_entries_guard(), public.growth_checkins_guard(), public.growth_reviews_guard(), public.growth_assignments_guard(),
  public.growth_audit_row(), public.growth_audit_ack(), public.growth_review_items_fill();

drop index if exists public.staff_growth_goals_one_focus;
do $$ begin
  if not exists (select 1 from public.staff_growth_goals where is_focus) then
    alter table public.staff_growth_goals drop column if exists is_focus;
  end if;
end $$;
