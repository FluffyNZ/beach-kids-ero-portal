-- Beach Kids ERO Self-Audit Portal
-- Migration 0067: Centre events — the one place for dates that belong to
-- the centre itself (events, closures, excursions, staff meetings) and
-- aren't already recorded somewhere else.
--
-- Run in the Supabase SQL editor. Independent of 0066 (either can be run
-- first). Creates one new table; changes no existing data. Safe to run
-- more than once.
--
-- Deliberately NOT stored here (they're shown on the Calendar from their
-- own records instead, so nothing is copied or duplicated):
--   - NZ public holidays (calculated in src/lib/nz-public-holidays.ts)
--   - staff leave (staff_leave), birthdays (staff/children date_of_birth)
--   - children's start/leaving dates, policy review dates, staff document
--     expiries and qualification reviews
--   - the Christmas break (marketing_settings)
--
-- Nothing here sends invitations or notifications, and an event is never
-- turned into a social post automatically.

create table if not exists centre_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'event',
  start_date date not null,
  end_date date not null,
  all_day boolean not null default true,
  start_time time,
  end_time time,
  location text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  constraint centre_events_title_present check (length(btrim(title)) > 0),
  constraint centre_events_category_valid check (category in ('event', 'closure', 'excursion', 'meeting', 'other')),
  constraint centre_events_dates_valid check (end_date >= start_date),
  constraint centre_events_times_valid check (
    (all_day and start_time is null and end_time is null)
    or (not all_day and start_time is not null and (end_time is null or start_date < end_date or end_time > start_time))
  )
);

create index if not exists idx_centre_events_dates on centre_events(start_date, end_date);

drop trigger if exists trg_centre_events_updated on centre_events;
create trigger trg_centre_events_updated before update on centre_events
  for each row execute procedure set_updated_at();

-- Same "any authenticated Beach Kids user" access as every other table (0002_rls.sql).
alter table centre_events enable row level security;
drop policy if exists "authenticated_all_centre_events" on centre_events;
create policy "authenticated_all_centre_events" on centre_events
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
