-- Beach Kids ERO Self-Audit Portal
-- Migration 0073: Centre notes — short internal notes on a Calendar date,
-- e.g. "Bring spare sunhats for outdoor play."
--
-- Run in the Supabase SQL editor after 0072. Creates one new table; changes
-- no existing data. Safe to run more than once.
--
-- Kept separate from centre_events on purpose: a note has no title, time,
-- location or category, and nothing else reads this table — so notes never
-- appear in Marketing ideas, Home's "Coming up", fee estimates, closure
-- checks or any notification. Only the Calendar shows them.

create table if not exists centre_notes (
  id uuid primary key default gen_random_uuid(),
  note_date date not null,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  constraint centre_notes_body_present check (length(btrim(body)) > 0),
  constraint centre_notes_body_short check (char_length(body) <= 500)
);

create index if not exists idx_centre_notes_date on centre_notes(note_date);

drop trigger if exists trg_centre_notes_updated on centre_notes;
create trigger trg_centre_notes_updated before update on centre_notes
  for each row execute procedure set_updated_at();

-- Same "any authenticated Beach Kids user" access as every other table
-- (0002_rls.sql, and centre_events in 0067).
alter table centre_notes enable row level security;
drop policy if exists "authenticated_all_centre_notes" on centre_notes;
create policy "authenticated_all_centre_notes" on centre_notes
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
