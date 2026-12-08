-- Beach Kids ERO Self-Audit Portal
-- Migration 0070: Health & Safety — daily room checks, the Friday weekly
-- sign-off, and hazard follow-ups.
--
-- Adds columns only. No rows are created, changed or deleted, and every new
-- column starts empty (or false), so nothing here claims a check, sign-off
-- or follow-up happened.
--
-- 1. hazard_check_daily_signoffs (one row per room per weekday)
--    - items_checked: the checklist items ticked on THAT day (ids from
--      hazard_check_items). Until now ticks were kept once per week, so a
--      Monday record and a Thursday record showed the same ticks. Existing
--      rows stay null, meaning "not recorded per day"; the week's ticks are
--      left exactly as they are.
--    - notes: anything worth noting from that day's walk-through.
--    - saved_at: when the day's record was first saved, so "saved but not
--      signed off yet" can be told apart from "not recorded".
--
-- 2. hazard_checks (one row per room per week)
--    - week_signed_off / week_signed_off_by / week_signed_off_at /
--      week_signoff_notes: the centre's Friday weekly sign-off, kept
--      separate from the five daily sign-offs. Signing one never signs the
--      other.
--
-- 3. hazard_log_entries (hazards found during a check)
--    - found_on: the day the hazard was found (existing rows stay null and
--      keep showing on the week's chart).
--    - owner, due_date: who is following it up and by when.
--    - action_taken: what was done when the follow-up was completed.
--
-- Permissions are unchanged: these tables keep their existing
-- "authenticated users" row level security policies.
--
-- Run this in the Supabase SQL editor after 0069. Safe to run more than once.

begin;

alter table hazard_check_daily_signoffs add column if not exists items_checked uuid[];
alter table hazard_check_daily_signoffs add column if not exists notes text;
alter table hazard_check_daily_signoffs add column if not exists saved_at timestamptz;

alter table hazard_checks add column if not exists week_signed_off boolean not null default false;
alter table hazard_checks add column if not exists week_signed_off_by uuid references staff(id) on delete set null;
alter table hazard_checks add column if not exists week_signed_off_at timestamptz;
alter table hazard_checks add column if not exists week_signoff_notes text;

alter table hazard_log_entries add column if not exists found_on date;
alter table hazard_log_entries add column if not exists owner text;
alter table hazard_log_entries add column if not exists due_date date;
alter table hazard_log_entries add column if not exists action_taken text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hazard_daily_signoffs_notes_length') then
    alter table hazard_check_daily_signoffs
      add constraint hazard_daily_signoffs_notes_length check (notes is null or length(notes) <= 2000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hazard_checks_week_signoff_notes_length') then
    alter table hazard_checks
      add constraint hazard_checks_week_signoff_notes_length check (week_signoff_notes is null or length(week_signoff_notes) <= 2000);
  end if;
  -- A week can only be marked signed off with a sign-off time.
  if not exists (select 1 from pg_constraint where conname = 'hazard_checks_week_signoff_complete') then
    alter table hazard_checks
      add constraint hazard_checks_week_signoff_complete check (not week_signed_off or week_signed_off_at is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hazard_log_entries_owner_length') then
    alter table hazard_log_entries
      add constraint hazard_log_entries_owner_length check (owner is null or length(owner) <= 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hazard_log_entries_action_length') then
    alter table hazard_log_entries
      add constraint hazard_log_entries_action_length check (action_taken is null or length(action_taken) <= 2000);
  end if;
end $$;

create index if not exists idx_hazard_log_entries_open on hazard_log_entries(resolved) where not resolved;
create index if not exists idx_hazard_log_entries_found_on on hazard_log_entries(check_id, found_on);

comment on column hazard_check_daily_signoffs.items_checked is 'Checklist items (hazard_check_items.id) ticked on this day. Null = not recorded per day.';
comment on column hazard_check_daily_signoffs.saved_at is 'When this day''s record was first saved. Signing off is separate (signed_off).';
comment on column hazard_checks.week_signed_off is 'The Friday weekly sign-off. Independent of the daily sign-offs.';
comment on column hazard_log_entries.found_on is 'The day the hazard was found. Null for hazards logged before migration 0070.';
comment on column hazard_log_entries.action_taken is 'What was done when the follow-up was completed.';

commit;
