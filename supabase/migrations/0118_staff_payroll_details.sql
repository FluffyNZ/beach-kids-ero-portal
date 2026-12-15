-- 0118: Staff payroll details (IRD number and bank account)
--
-- Adds one table. Running it changes no existing row. Nothing is sent, and
-- nothing goes to Smartly — Smartly still pays everyone.
--
--   staff_payroll_details — each staff member's IRD number and the bank
--     account their pay goes to, as recorded in Smartly.
--
-- Only an admin login can read or change these (is_fees_approver(), the same
-- people who can see pay rates and Smartly leave balances). Managers and
-- kaiako can't, and they're never shown on the roster, in emails or in any
-- export. Safe to run more than once.

create table if not exists public.staff_payroll_details (
  staff_id uuid primary key references public.staff (id) on delete cascade,
  ird_number text check (ird_number is null or ird_number ~ '^[0-9]{3}-[0-9]{3}-[0-9]{3}$'),
  bank_account text check (bank_account is null or bank_account ~ '^[0-9]{2}-[0-9]{4}-[0-9]{7}-[0-9]{2,3}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

comment on table public.staff_payroll_details is
  'IRD number and bank account per staff member, as in Smartly. Admin logins only.';

alter table public.staff_payroll_details enable row level security;

drop policy if exists staff_payroll_details_admin on public.staff_payroll_details;
create policy staff_payroll_details_admin on public.staff_payroll_details
  for all to authenticated
  using ((select public.is_fees_approver()))
  with check ((select public.is_fees_approver()));

revoke all on public.staff_payroll_details from anon;
grant select, insert, update, delete on public.staff_payroll_details to authenticated;
