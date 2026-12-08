-- Beach Kids ERO Self-Audit Portal
-- Migration 0069: Policy owner and review records
--
-- Run in the Supabase SQL editor after 0068. Safe to run more than once.
-- Adds to the Policies register (0004) without changing any existing data:
--
--   policies.owner             who looks after the policy (free text, optional)
--   policies.last_reviewed_at  date of the most recent recorded review
--   policies.last_reviewed_by  who recorded it
--   policy_reviews             one row per recorded review, kept as history
--
-- Recording a review never approves a document and never changes the
-- policy's wording or review cycle. Approving a version (0004) stays a
-- separate step.

alter table policies add column if not exists owner text;
alter table policies add column if not exists last_reviewed_at date;
alter table policies add column if not exists last_reviewed_by uuid references profiles(id);

do $$ begin
  alter table policies add constraint policies_owner_length check (owner is null or length(owner) <= 120);
exception when duplicate_object then null; end $$;

create table if not exists policy_reviews (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid not null references policies(id) on delete cascade,
  reviewed_on date not null,
  -- The next review date set at the time of this review.
  next_review_date date,
  -- The approved version that was current when the review was recorded, if any.
  reviewed_version_id uuid references policy_versions(id) on delete set null,
  notes text,
  reviewed_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  constraint policy_reviews_dates_valid check (next_review_date is null or next_review_date >= reviewed_on),
  constraint policy_reviews_notes_length check (notes is null or length(notes) <= 2000)
);

create index if not exists idx_policy_reviews_policy on policy_reviews(policy_id, reviewed_on desc);

-- Same "any signed-in Beach Kids user" rule as the rest of the Policies
-- register (0004). Recording reviews and approving versions are limited to
-- authorised management in the app (profiles.role = 'admin').
alter table policy_reviews enable row level security;
drop policy if exists "policy_reviews_all_authenticated" on policy_reviews;
create policy "policy_reviews_all_authenticated" on policy_reviews
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
