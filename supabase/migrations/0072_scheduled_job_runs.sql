-- Earlydesk (Beach Kids ERO Portal)
-- Migration 0072: a record of each scheduled job run.
--
-- The weekly draft-invoice job (Vercel Cron, Tuesday mornings NZ time)
-- writes one row here every time it runs, whether it worked or not.
-- Settings reads it to show "Last successful run" from evidence, kept
-- separate from "Scheduled for Tuesdays", which is only the plan.
--
-- Only the job itself writes here (with the service-role key, which isn't
-- subject to RLS). Signed-in staff can read it; nobody can edit it from
-- the site. Nothing existing is changed. Safe to run more than once.

create table if not exists scheduled_job_runs (
  id uuid primary key default gen_random_uuid(),
  job text not null check (job in ('weekly-invoices')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  succeeded boolean not null default false,
  week_start_date date,
  created_count integer not null default 0,
  already_existed_count integer not null default 0,
  skipped_no_fee_count integer not null default 0,
  unassigned_children_count integer not null default 0,
  failed_count integer not null default 0,
  error text
);

create index if not exists idx_scheduled_job_runs_job_started
  on scheduled_job_runs(job, started_at desc);

alter table scheduled_job_runs enable row level security;

drop policy if exists "scheduled_job_runs_read_authenticated" on scheduled_job_runs;
create policy "scheduled_job_runs_read_authenticated" on scheduled_job_runs
  for select using (auth.role() = 'authenticated');
