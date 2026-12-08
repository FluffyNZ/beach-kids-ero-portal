-- Beach Kids ERO Self-Audit Portal
-- Migration 0076: Float as a shift role (not a room), and an optional
-- recorded period when a float covers a specific room.
--
-- Run in the Supabase SQL editor after 0075. Changes no existing rows:
-- shifts already saved in the old "Float" room are left exactly as they
-- were and the app reads them as Float shifts. Safe to run more than once.

-- 1. Allow "float" alongside the existing Admin and Event roles.
alter table roster_shifts drop constraint if exists roster_shifts_role_valid;
alter table roster_shifts add constraint roster_shifts_role_valid
  check (role is null or role in ('admin', 'event', 'float'));

-- 2. When a float covers one room for part of the shift, record which room
--    and when. Coverage counts that period in that room only.
alter table roster_shifts add column if not exists cover_room_id uuid references roster_rooms(id);
alter table roster_shifts add column if not exists cover_start time;
alter table roster_shifts add column if not exists cover_end time;

alter table roster_shifts drop constraint if exists roster_shifts_cover_valid;
alter table roster_shifts add constraint roster_shifts_cover_valid check (
  (cover_room_id is null and cover_start is null and cover_end is null)
  or (role = 'float' and cover_room_id is not null and cover_start is not null and cover_end is not null
      and cover_end > cover_start and cover_start >= start_time and cover_end <= end_time)
);
