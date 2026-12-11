-- Beach Kids ERO Self-Audit Portal
-- Migration 0092: fortnightly staff availability, "can open or close" days,
-- and the centre's usual opening hours.
--
-- staff_availability (0054) stays the one place a person's regular
-- availability lives. It is still availability only: nothing here creates,
-- changes or removes roster shifts, and approved leave (staff_leave) still
-- takes priority over it on any date.
--
--   repeat_weeks   1 = the same every week (everyone today, unchanged),
--                  2 = "Repeats every 2 weeks".
--   week1_starts   For a 2-week pattern: the Monday that is Week 1. The
--                  pattern counts whole weeks from this date, so closures,
--                  Christmas and the new year never reset it (e.g. Week 1
--                  starts 14 Dec 2026 -> 21 Dec is Week 2, 28 Dec Week 1,
--                  4 Jan 2027 Week 2).
--   mon_start..fri_end (existing) = Week 1, or every week.
--   w2_mon_start..w2_fri_end      = Week 2.
--   open_close_days  Days the person can do either the opening or the
--                  closing duty (not both), using the centre's opening and
--                  closing times for that date. Values look like 'w1_thu'
--                  or 'w2_mon'; those days have no start/end times.
--
-- marketing_settings (the 'default' row, which already holds the Christmas
-- closure) gains the centre's usual opening and closing times. Calendar
-- "Reduced hours" and part-day closures still override them on their dates.
--
-- Run this AFTER 0091_contact_postal_address.sql. Safe to run more than once.

alter table staff_availability
  add column if not exists repeat_weeks smallint not null default 1,
  add column if not exists week1_starts date,
  add column if not exists w2_mon_start time, add column if not exists w2_mon_end time,
  add column if not exists w2_tue_start time, add column if not exists w2_tue_end time,
  add column if not exists w2_wed_start time, add column if not exists w2_wed_end time,
  add column if not exists w2_thu_start time, add column if not exists w2_thu_end time,
  add column if not exists w2_fri_start time, add column if not exists w2_fri_end time,
  add column if not exists open_close_days text[] not null default '{}';

do $$ begin
  alter table staff_availability add constraint staff_availability_repeat_weeks
    check (repeat_weeks in (1, 2));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table staff_availability add constraint staff_availability_week1_monday
    check (week1_starts is null or extract(isodow from week1_starts) = 1);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table staff_availability add constraint staff_availability_fortnight_needs_start
    check (repeat_weeks = 1 or week1_starts is not null);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table staff_availability add constraint staff_availability_open_close_days_valid
    check (open_close_days <@ array['w1_mon','w1_tue','w1_wed','w1_thu','w1_fri','w2_mon','w2_tue','w2_wed','w2_thu','w2_fri']::text[]);
exception when duplicate_object then null; end $$;

alter table marketing_settings
  add column if not exists centre_opens time,
  add column if not exists centre_closes time;

do $$ begin
  alter table marketing_settings add constraint marketing_settings_centre_hours_order
    check (centre_opens is null or centre_closes is null or centre_closes > centre_opens);
exception when duplicate_object then null; end $$;
