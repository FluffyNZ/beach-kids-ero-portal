-- Beach Kids ERO Self-Audit Portal
-- Migration 0074: "Reduced hours" Calendar entries — the centre's opening
-- hours for one or more days, e.g. 8:30am–2:30pm over the summer holidays.
--
-- Run in the Supabase SQL editor (after 0067; independent of 0073). Allows
-- one more value in centre_events.category and checks its times. Changes no
-- existing rows. Safe to run more than once.
--
-- A reduced-hours entry stores the OPENING time in start_time and the
-- CLOSING time in end_time; they apply to every date from start_date to
-- end_date. Fee estimates and Sunblock charts treat the rest of each of
-- those days as closed. Reduced hours are not suggested in Marketing and
-- send no notifications.

alter table centre_events drop constraint if exists centre_events_category_valid;
alter table centre_events add constraint centre_events_category_valid
  check (category in ('event', 'closure', 'reduced_hours', 'excursion', 'meeting', 'other'));

alter table centre_events drop constraint if exists centre_events_reduced_hours_times;
alter table centre_events add constraint centre_events_reduced_hours_times
  check (category <> 'reduced_hours' or (not all_day and start_time is not null and end_time is not null and end_time > start_time));
