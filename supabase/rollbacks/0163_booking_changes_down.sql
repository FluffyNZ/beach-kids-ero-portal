-- Rollback for 0163. Refuses while any scheduled booking change is still
-- waiting, so a family's agreed change is never silently lost: cancel those
-- from each child's Bookings tab (or let them start) first. Changes that have
-- already started stay in the child's booking and its history; only the
-- record of having scheduled them is removed.
do $$
begin
  if to_regclass('public.child_booking_changes') is not null and exists (select 1 from public.child_booking_changes where cancelled_at is null and applied_at is null) then
    raise exception 'There are scheduled booking changes still waiting. Cancel them or let them start before rolling 0163 back.';
  end if;
end $$;
drop function if exists public.booking_changes_apply_due();
drop function if exists public.booking_change_cancel(uuid);
drop function if exists public.booking_change_schedule(uuid, date, jsonb, uuid);
drop table if exists public.child_booking_changes;
