-- Beach Kids ERO Self-Audit Portal
-- Migration 0077: allow more than one shift for a person on the same day
-- (for example 8am–12pm Float, then 1pm–5pm Admin).
--
-- Run in the Supabase SQL editor after 0076. Changes no existing rows and
-- is safe to run more than once. The app checks that a person's shifts on
-- one day don't overlap before saving.

-- 1. Remove the one-shift-per-person-per-day rule.
alter table roster_shifts drop constraint if exists roster_shifts_week_id_staff_id_shift_date_key;

-- 2. Keep looking up a person's shifts by date quick (roster history).
create index if not exists idx_roster_shifts_staff_date on roster_shifts (staff_id, shift_date);
