-- 0116: Public holiday leave types
--
-- Adds three leave types, matching Smartly's own:
--   stat_taken  — Statutory Holiday Taken (a paid public holiday off)
--   alt_taken   — Alternative Holiday Taken (a day in lieu)
--   ph_worked   — Public Holiday Worked (hours worked on a public holiday;
--                 Smartly applies time and a half)
-- and the paid hours for those days (staff_leave.paid_hours).
--
-- Each of the three is one day with its hours recorded. None of them is ever
-- taken off annual or sick leave; Smartly does the final payroll.
--
-- Running it changes no existing leave record, shift or balance. Nothing is
-- sent. Safe to run more than once.
--
-- Public Holiday Worked isn't time away, so the roster's absences view
-- (what kaiako see as "away") leaves it out.

alter type public.staff_leave_type add value if not exists 'stat_taken';
alter type public.staff_leave_type add value if not exists 'alt_taken';
alter type public.staff_leave_type add value if not exists 'ph_worked';

alter table public.staff_leave add column if not exists paid_hours numeric(5, 2);

comment on column public.staff_leave.paid_hours is
  'Paid hours for a Statutory Holiday Taken or Alternative Holiday Taken day, or hours worked for Public Holiday Worked. Earlydesk records it; Smartly calculates the pay.';

alter table public.staff_leave drop constraint if exists staff_leave_paid_hours_range;
alter table public.staff_leave add constraint staff_leave_paid_hours_range
  check (paid_hours is null or (paid_hours > 0 and paid_hours <= 24));

-- The three public holiday types are one whole day each, with hours.
-- (Compared as text so this works in the same run as adding the values.)
alter table public.staff_leave drop constraint if exists staff_leave_public_holiday_day;
alter table public.staff_leave add constraint staff_leave_public_holiday_day
  check (
    leave_type::text not in ('stat_taken', 'alt_taken', 'ph_worked')
    or (start_date = end_date and paid_hours is not null and start_time is null and end_time is null)
  );

create or replace view public.roster_absences as
  select l.id, l.staff_id, l.start_date, l.end_date, l.start_time, l.end_time
  from public.staff_leave l
  where l.status = 'approved'
    and l.leave_type::text not in ('unavailable', 'day_off', 'ph_worked')
    and public.is_staff_login();

comment on view public.roster_absences is 'Approved leave as dates only, for showing who is away on the roster. Availability notes (not available, day off) and Public Holiday Worked are left out.';
