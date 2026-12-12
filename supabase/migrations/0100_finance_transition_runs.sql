-- 0100: A record of each "starting balances" run, so it can be undone.
--
-- Adds one new table and one new column. It changes no existing invoice,
-- payment or balance. Nothing is created or voided by running this file:
-- that only happens when you press the button on Fees → Starting balances.
--
-- Each run keeps: who ran it and when, the figures that were approved, a
-- copy of any invoice it set aside, and which invoices it created (they
-- carry the run's id), so "Undo this run" can put things back.
--
-- Safe to run more than once.

create table if not exists public.finance_transition_runs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  start_date date not null,
  reference_week date not null,
  status text not null default 'applying' check (status in ('applying', 'applied', 'failed', 'undone')),
  fingerprint text not null,
  -- What was approved: each invoice to create, by family and week.
  summary jsonb not null default '{}'::jsonb,
  -- A copy of every invoice (and its lines) this run set aside.
  backup jsonb not null default '[]'::jsonb,
  created_count integer not null default 0,
  created_total numeric(12, 2) not null default 0,
  set_aside_count integer not null default 0,
  error text,
  undone_at timestamptz,
  undone_by uuid references auth.users (id) on delete set null
);

alter table public.finance_transition_runs enable row level security;

drop policy if exists finance_transition_runs_management on public.finance_transition_runs;
create policy finance_transition_runs_management on public.finance_transition_runs
  for all to authenticated
  using ((select public.is_management()))
  with check ((select public.is_management()));

-- Which run created an invoice (empty for every ordinary invoice).
alter table public.invoices
  add column if not exists transition_run_id uuid references public.finance_transition_runs (id) on delete set null;

create index if not exists idx_invoices_transition_run on public.invoices (transition_run_id) where transition_run_id is not null;

-- Check (should show the table, and the new column):
-- select count(*) from public.finance_transition_runs;
-- select column_name from information_schema.columns where table_name = 'invoices' and column_name = 'transition_run_id';
