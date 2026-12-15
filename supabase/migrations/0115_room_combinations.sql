-- 0115: Combined rooms
--
-- Adds one table. Running it changes no existing row: no room, child,
-- staff member, booking, shift, attendance, fee or invoice. Nothing is
-- sent.
--
--   room_combinations — on set days, two or more rooms are together in one
--     of them (for example Pukewa and Ohinemuri in Pukewa over the
--     holidays). Every child and staff member keeps their own room. On
--     those days ratios, the booked sessions roll, My day and Home count
--     the rooms as one group. Cancelling keeps the record (cancelled_at),
--     it isn't deleted.
--
-- Managers and admins add and cancel; every staff login can read them (room
-- names and dates only), so kaiako see the combined group on My day.
-- Safe to run more than once.

create table if not exists public.room_combinations (
  id uuid primary key default gen_random_uuid(),
  room_ids uuid[] not null,
  host_room_id uuid not null references public.roster_rooms (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  constraint room_combinations_rooms check (cardinality(room_ids) >= 2 and host_room_id = any (room_ids)),
  constraint room_combinations_dates check (start_date <= end_date and end_date <= start_date + 366)
);

create index if not exists room_combinations_dates on public.room_combinations (start_date, end_date) where cancelled_at is null;

comment on table public.room_combinations is
  'Rooms combined on set days, together in host_room_id. Children and staff keep their own rooms; ratios, the roll and My day count the group together.';

alter table public.room_combinations enable row level security;

drop policy if exists room_combinations_read on public.room_combinations;
create policy room_combinations_read on public.room_combinations
  for select to authenticated
  using ((select public.is_staff_login()));

drop policy if exists room_combinations_management on public.room_combinations;
create policy room_combinations_management on public.room_combinations
  for all to authenticated
  using ((select public.is_management()))
  with check ((select public.is_management()));

revoke all on public.room_combinations from anon;
grant select, insert, update on public.room_combinations to authenticated;
