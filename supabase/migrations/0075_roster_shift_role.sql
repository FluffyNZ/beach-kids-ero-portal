-- Beach Kids ERO Self-Audit Portal
-- Migration 0075: a role for roster shifts that aren't in a room — "admin"
-- (office/admin work) or "event" (e.g. the Christmas party). Rooms stay
-- Tainui / Pukewa / Ohinemuri / Float; Admin is a kind of shift, not a room.
--
-- Run in the Supabase SQL editor. Adds one nullable column; changes no
-- existing room shifts. Safe to run more than once.
--
-- A shift with a role has no room, so it never counts towards any room's
-- staffing, ratios or coverage. It still counts towards the person's
-- worked hours.

alter table roster_shifts add column if not exists role text;

alter table roster_shifts drop constraint if exists roster_shifts_role_valid;
alter table roster_shifts add constraint roster_shifts_role_valid
  check (role is null or role in ('admin', 'event'));

alter table roster_shifts drop constraint if exists roster_shifts_role_has_no_room;
alter table roster_shifts add constraint roster_shifts_role_has_no_room
  check (role is null or room_id is null);

-- Label the room-less shifts entered before this column existed
-- (Amy's admin days, 13–14 Oct; the Christmas party, 4 Dec).
update roster_shifts set role = 'admin' where role is null and room_id is null and notes = 'Admin';
update roster_shifts set role = 'event' where role is null and room_id is null and notes like 'Christmas party%';
