-- 0114: Planned time away for children
--
-- Adds one table and one view. Running it changes no existing row: no
-- booking, attendance, fee, invoice or 20 Hours ECE record. Nothing is
-- sent.
--
--   child_time_away — a child the family has said will be away, from one
--     date to another (a holiday, a family trip, a medical reason…). Their
--     bookings stay exactly as they are and carry on afterwards. While
--     they're away they aren't counted as expected on the roll, in ratios
--     or on My day, and Attendance pre-fills those days as 0 hours for
--     someone to confirm (nothing is recorded as attendance in advance).
--     Cancelling keeps the record (cancelled_at), it isn't deleted.
--   children_away — dates only (no reason or note), for every staff login,
--     so kaiako see who isn't coming on My day.
--
-- Managers and admins can add and cancel; kaiako see dates only.
-- Safe to run more than once.

create table if not exists public.child_time_away (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  reason text not null default 'holiday' check (reason in ('holiday', 'family', 'medical', 'other')),
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  constraint child_time_away_dates check (start_date <= end_date and end_date <= start_date + 366)
);

create index if not exists child_time_away_child on public.child_time_away (child_id, start_date);
create index if not exists child_time_away_dates on public.child_time_away (start_date, end_date) where cancelled_at is null;

comment on table public.child_time_away is
  'A child''s planned time away (dates). Bookings stay as they are; not counted as expected while away; Attendance pre-fills 0 hours for confirming.';

alter table public.child_time_away enable row level security;

drop policy if exists child_time_away_management on public.child_time_away;
create policy child_time_away_management on public.child_time_away
  for all to authenticated
  using ((select public.is_management()))
  with check ((select public.is_management()));

create or replace view public.children_away as
  select a.id, a.child_id, a.start_date, a.end_date
  from public.child_time_away a
  join public.children c on c.id = a.child_id and c.status = 'active'
  where a.cancelled_at is null
    and public.is_staff_login();

comment on view public.children_away is 'Planned time away as dates only (no reason or note), for staff logins: who isn''t expected.';

revoke all on public.children_away from public, anon, authenticated;
grant select on public.children_away to authenticated, service_role;
