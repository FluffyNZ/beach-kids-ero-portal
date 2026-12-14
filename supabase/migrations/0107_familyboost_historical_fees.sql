-- 0107: Fees before Earlydesk (Discover, 1 October – 22 November 2026), for FamilyBoost statements only.
--
-- Run after 0103. Safe to run more than once. Running it changes no invoice,
-- payment, balance, fee arrangement, booking, attendance or 20 Hours ECE
-- record, and sends nothing. The table starts empty.
--
-- What goes in it: for each current child, one row per week from
-- 1 October to 22 November 2026, worked out in Earlydesk from their current
-- arrangements (Fees → FamilyBoost → "Work out estimates"). You review each
-- week, correct it if needed, and confirm it. Only confirmed weeks can go on
-- a FamilyBoost statement.
--
-- These rows are deliberately separate from everything financial:
--   • no link to invoices, payments, allocations or Xero;
--   • nothing reads them for balances, statements of account, overdue
--     reminders, card payments or Match payments;
--   • a row can only be for a week before 23 November 2026 (Earlydesk's
--     first billed week), so it can never overlap an Earlydesk invoice;
--   • one row per child per week, so a week can't be counted twice.

create table if not exists public.familyboost_historical_fees (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete restrict,
  bill_payer_id uuid not null references public.bill_payers (id) on delete restrict,
  week_start_date date not null,
  period_start date not null,
  period_end date not null,
  fees numeric(10, 2) not null,
  discounts numeric(10, 2) not null default 0,
  winz numeric(10, 2) not null default 0,
  net_fees numeric(10, 2) not null,
  source text not null default 'discover_estimate',
  status text not null default 'estimate',
  edited boolean not null default false,
  basis jsonb,
  note text,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  constraint familyboost_hist_one_per_week unique (child_id, week_start_date),
  constraint familyboost_hist_before_earlydesk check (week_start_date < date '2026-11-23' and period_end < date '2026-11-23'),
  constraint familyboost_hist_monday check (extract(isodow from week_start_date) = 1),
  constraint familyboost_hist_period check (period_start <= period_end and period_start >= week_start_date and period_end <= week_start_date + 4),
  constraint familyboost_hist_amounts check (fees >= 0 and discounts >= 0 and winz >= 0 and net_fees >= 0 and net_fees = fees - discounts - winz),
  constraint familyboost_hist_source check (source in ('discover_estimate')),
  constraint familyboost_hist_status check (status in ('estimate', 'confirmed', 'excluded')),
  constraint familyboost_hist_confirmed check ((status = 'confirmed') = (confirmed_at is not null))
);

create index if not exists familyboost_hist_payer on public.familyboost_historical_fees (bill_payer_id);

-- A confirmed week keeps its amounts: put it back to "estimate" first to change them.
create or replace function public.familyboost_hist_guard()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if old.status = 'confirmed' and new.status = 'confirmed'
     and (new.fees, new.discounts, new.winz, new.net_fees, new.child_id, new.bill_payer_id, new.week_start_date, new.period_start, new.period_end)
         is distinct from (old.fees, old.discounts, old.winz, old.net_fees, old.child_id, old.bill_payer_id, old.week_start_date, old.period_start, old.period_end) then
    raise exception 'familyboost_confirmed: this week is confirmed — set it back to estimate before changing it';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_familyboost_hist_guard on public.familyboost_historical_fees;
create trigger trg_familyboost_hist_guard
  before update on public.familyboost_historical_fees
  for each row execute function public.familyboost_hist_guard();

-- A confirmed week can't be deleted.
create or replace function public.familyboost_hist_no_delete_confirmed()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if old.status = 'confirmed' then
    raise exception 'familyboost_confirmed: a confirmed week can''t be deleted';
  end if;
  return old;
end $$;

drop trigger if exists trg_familyboost_hist_no_delete on public.familyboost_historical_fees;
create trigger trg_familyboost_hist_no_delete
  before delete on public.familyboost_historical_fees
  for each row execute function public.familyboost_hist_no_delete_confirmed();

alter table public.familyboost_historical_fees enable row level security;

drop policy if exists familyboost_hist_management on public.familyboost_historical_fees;
create policy familyboost_hist_management on public.familyboost_historical_fees
  for all
  using ((select public.is_management()))
  with check ((select public.is_management()));

-- Checks (read-only):
--   select count(*) from public.familyboost_historical_fees;   -- 0 straight after running
