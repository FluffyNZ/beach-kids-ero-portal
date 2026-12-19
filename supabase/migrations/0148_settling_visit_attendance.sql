-- 0148: Settling visits on Attendance (Settling-in Plan, stage 3).
-- Run after 0146.
--
-- What this adds
--   * settling_visit_record(): marks one settling visit as planned,
--     confirmed, attended, did not attend or cancelled, with the actual
--     arrival and leaving times when it was attended. Manager and admin
--     logins only.
--       - Attended / did not attend only for a visit today or earlier.
--       - Arrival and leaving times only for an attended visit; leaving
--         must be after arrival. They're what happened, kept apart from the
--         planned times (which never change here).
--       - A rescheduled visit is history and can't be changed here.
--       - The child's plan moves on a version, so a plan open elsewhere
--         can't save over this without reloading.
--
-- What it does not touch: weekly confirmed hours, bookings, fees, invoices,
-- 20 Hours ECE, free weeks, the roster, and anything a family has been sent.
-- A settling visit is never a booking and never goes on an invoice.
--
-- Safe to run twice.

create or replace function public.settling_visit_record(p_visit uuid, p_status text, p_arrived time, p_left time) returns integer
language plpgsql security definer set search_path = '' as $$
declare v public.child_settling_visits; v_new integer;
begin
  if not public.is_management() then raise exception 'settling_not_authorised' using errcode = '42501'; end if;
  select * into v from public.child_settling_visits where id = p_visit for update;
  if not found then raise exception 'settling_bad_visit' using errcode = '22023'; end if;
  if v.status = 'rescheduled' then raise exception 'settling_visit_moved' using errcode = '22023'; end if;
  if p_status is null or p_status not in ('planned', 'confirmed', 'attended', 'did_not_attend', 'cancelled') then raise exception 'settling_bad_status' using errcode = '22023'; end if;
  if p_status in ('attended', 'did_not_attend') and v.visit_date > public.nz_today() then raise exception 'settling_not_yet' using errcode = '22023'; end if;
  if p_status <> 'attended' and (p_arrived is not null or p_left is not null) then raise exception 'settling_times_need_attended' using errcode = '22023'; end if;
  if p_arrived is not null and p_left is not null and p_left <= p_arrived then raise exception 'settling_bad_times' using errcode = '22023'; end if;
  update public.child_settling_visits
     set status = p_status, arrived_at = p_arrived, left_at = p_left, updated_at = now(), updated_by = auth.uid()
   where id = p_visit;
  update public.child_settling_plans set version = version + 1, updated_at = now(), updated_by = auth.uid()
   where child_id = v.child_id returning version into v_new;
  return coalesce(v_new, 0);
end $$;

revoke all on function public.settling_visit_record(uuid, text, time, time) from public, anon;
grant execute on function public.settling_visit_record(uuid, text, time, time) to authenticated;
