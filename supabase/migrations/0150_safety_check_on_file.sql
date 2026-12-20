-- 0150: a completed safety check counts as "Safety Checking" on file.
--
-- Ethan (20 Dec): a completed safety check recorded in Earlydesk counts as on
-- file even when no PDF is attached. Safety checking records stay admin-only
-- (0134); this only tells management logins WHICH staff have one, the same way
-- police_vet_staff_on_file() does for Police vet results (0137).
--
-- Counts: a completed initial, periodic or early recheck that hasn't been
-- replaced by an amendment, and whose decision isn't "not suitable" (a recorded
-- check has no decision). Overseas convictions checks, checks in progress or
-- abandoned, and amended-away checks don't count. Nothing is changed or marked
-- complete; a due date that has passed still shows on the safety pages.
-- Read-only, adds one function. Safe to run more than once.

create or replace function public.safety_check_staff_on_file() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct c.staff_id
    from public.safety_checks c
   where (select public.is_management())
     and c.status = 'completed'
     and c.kind in ('initial', 'periodic', 'early_recheck')
     and c.completed_on is not null
     and coalesce(c.decision, '') <> 'not_suitable'
     and not exists (select 1 from public.safety_checks a where a.amends_id = c.id);
$$;

revoke all on function public.safety_check_staff_on_file() from public, anon;
grant execute on function public.safety_check_staff_on_file() to authenticated;
