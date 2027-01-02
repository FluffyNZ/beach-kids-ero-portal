-- Undo 0166. Removes saved roster names; full names and everything else stay.
alter table public.staff drop constraint if exists staff_roster_name_valid;
alter table public.staff drop column if exists roster_name;
