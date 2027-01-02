-- 0166: The name a staff member goes by on the shared roster.
--
-- Safe to run more than once. It adds one empty column, so no saved record
-- changes. Their full name is untouched everywhere, and an empty roster name
-- means the shared roster uses their first name, as it does now.
-- Access is the staff table's own: managers and admins only (0096). The
-- staff_directory view that other logins read does not include it.

alter table public.staff add column if not exists roster_name text;

alter table public.staff drop constraint if exists staff_roster_name_valid;
alter table public.staff add constraint staff_roster_name_valid
  check (roster_name is null or (char_length(roster_name) between 1 and 40 and roster_name = btrim(roster_name)));

comment on column public.staff.roster_name is 'The name they go by on the shared roster image, when it isn''t their first name. Their full name is kept in full_name.';
