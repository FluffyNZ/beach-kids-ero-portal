-- 0101: Centre billing details and a family's automatic-payment note.
--
-- Adds one new table (one row) and two new columns. It changes no invoice,
-- payment, fee or balance, and nothing is sent by running it.
--
--   billing_settings  — what goes on every invoice and the payment page:
--     centre name, service address, ECE licence number, GST number (these
--     are what a FamilyBoost claim needs from the provider), contact
--     details, the bank account families pay into, and whether card
--     payments have been asked for (they stay off until Stripe is
--     connected and tested).
--   bill_payers.pays_by_automatic_payment — a family has told the centre
--     they pay by automatic payment, so their invoice email says so
--     instead of asking them to pay again.
--   invoice_line_items.fee_detail — for invoices made from now on, how each
--     child's fee was worked out (hours, 20 Hours ECE, rate, discounts), so
--     the PDF can show it. Existing lines stay empty and unchanged.
--
-- Safe to run more than once.

create table if not exists public.billing_settings (
  id boolean primary key default true check (id),
  centre_name text,
  service_address text,
  ece_licence_number text,
  gst_registered boolean,
  gst_number text,
  contact_email text,
  contact_phone text,
  bank_account_name text,
  bank_account_number text,
  card_payments_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.billing_settings enable row level security;

-- Managers can see these details; only an admin login can change them,
-- because they include the bank account families are told to pay into.
drop policy if exists billing_settings_management on public.billing_settings;
drop policy if exists billing_settings_read on public.billing_settings;
drop policy if exists billing_settings_insert on public.billing_settings;
drop policy if exists billing_settings_update on public.billing_settings;
create policy billing_settings_read on public.billing_settings
  for select to authenticated
  using ((select public.is_management()));
create policy billing_settings_insert on public.billing_settings
  for insert to authenticated
  with check ((select public.is_fees_approver()));
create policy billing_settings_update on public.billing_settings
  for update to authenticated
  using ((select public.is_fees_approver()))
  with check ((select public.is_fees_approver()));

alter table public.bill_payers
  add column if not exists pays_by_automatic_payment boolean not null default false;

-- How each child's fee was worked out when the invoice line was made (hours,
-- 20 Hours ECE, rate, discounts), so the PDF can show it. Empty on every
-- existing line: nothing already issued is recalculated or changed.
alter table public.invoice_line_items
  add column if not exists fee_detail jsonb;

-- Check (should return the table with no rows yet, and the new column):
-- select count(*) from public.billing_settings;
-- select column_name from information_schema.columns where table_name = 'bill_payers' and column_name = 'pays_by_automatic_payment';
-- select count(*) filter (where fee_detail is not null) as lines_with_detail, count(*) as lines from public.invoice_line_items;  -- 0 with detail straight after running
