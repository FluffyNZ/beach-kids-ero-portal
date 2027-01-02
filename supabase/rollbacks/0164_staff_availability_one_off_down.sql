-- Undo 0164. Removes one-off availability and its history (nothing else refers
-- to them). Regular availability, shifts, leave and rosters are untouched.
-- Export the two tables first if the history is wanted.
drop function if exists public.staff_availability_save(uuid, jsonb, boolean, uuid[]);
drop table if exists public.staff_availability_exception_log;
drop table if exists public.staff_availability_exceptions;
