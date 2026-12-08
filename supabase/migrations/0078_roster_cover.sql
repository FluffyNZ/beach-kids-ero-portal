-- Beach Kids ERO Self-Audit Portal
-- Migration 0078: Arrange cover. A shift can record whose leave it covers,
-- so the roster can show "Covered by …" on the absent person's leave and
-- "Covering …" on the replacement's shift.
--
-- Run in the Supabase SQL editor after 0077. Changes no existing rows and
-- never touches leave records. Safe to run more than once.

alter table roster_shifts add column if not exists covering_for_staff_id uuid references staff(id) on delete set null;
-- If the leave record is later deleted, the shift stays with the replacement.
alter table roster_shifts add column if not exists covering_for_leave_id uuid references staff_leave(id) on delete set null;
-- True when the absent person's own shift was handed to the replacement, so
-- "Remove cover" can hand it back exactly as it was rostered.
alter table roster_shifts add column if not exists covering_for_was_rostered boolean not null default false;

alter table roster_shifts drop constraint if exists roster_shifts_cover_not_self;
alter table roster_shifts add constraint roster_shifts_cover_not_self
  check (covering_for_staff_id is null or covering_for_staff_id <> staff_id);

create index if not exists idx_roster_shifts_covering_for on roster_shifts (covering_for_staff_id, shift_date);
