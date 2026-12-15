-- 0119: Pay parity tracker (stage 2) — settings, salary scales, teachers,
-- verified starting figures, and pay history imported from Smartly.
--
-- Adds six tables. Running it changes no existing row: no staff record,
-- pay rate, shift, leave or balance. Nothing is sent, and nothing goes to
-- Smartly — Smartly still pays everyone.
--
--   pay_parity_settings     — the scale the centre attests to (Full Parity
--                              for Beach Kids), and hours per step (2,080).
--   pay_parity_scale_rates  — minimum salaries by scale, step and the date
--                              they took effect (Ministry Appendix 4). Kept as
--                              data so a new scale or a new date is a new row,
--                              never a code change.
--   pay_parity_teachers     — who's tracked, and their qualification group
--                              (P1–P5, P3+), which sets their top step.
--   pay_parity_balances     — a verified starting point for each teacher:
--                              their step, and hours towards the next step as
--                              at a date. A draft until an admin approves it;
--                              a newer approved one replaces (supersedes) the
--                              old, which is kept.
--   pay_history_imports     — each approved Smartly pay-history import.
--   pay_history_rows        — the pay lines as Smartly reported them (period
--                              end, hours paid, leave hours, pay). Kept
--                              separate from anything calculated, and never
--                              imported twice (row_key).
--
-- Only an admin login can read or change any of it (is_fees_approver(), the
-- same people who see pay rates). Safe to run more than once.

create table if not exists public.pay_parity_settings (
  id text primary key default 'default' check (id = 'default'),
  funding_level text not null default 'full_parity' check (funding_level in ('base', 'parity', 'extended_parity', 'full_parity')),
  attested_since date,
  hours_per_step numeric(7, 2) not null default 2080 check (hours_per_step > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table if not exists public.pay_parity_scale_rates (
  id uuid primary key default gen_random_uuid(),
  scale text not null check (scale in ('base', 'parity', 'extended_parity', 'full_parity')),
  step text not null check (step ~ '^([1-9]|1[01]|K[234])$'),
  annual_salary numeric(10, 2) not null check (annual_salary > 0),
  effective_from date not null,
  source text check (char_length(source) <= 300),
  created_at timestamptz not null default now(),
  constraint pay_parity_scale_rates_one unique (scale, step, effective_from)
);

create table if not exists public.pay_parity_teachers (
  staff_id uuid primary key references public.staff (id) on delete cascade,
  tracked boolean not null default true,
  qualification_group text check (qualification_group in ('P1', 'P2', 'P3', 'P3+', 'P4', 'P5')),
  notes text check (char_length(notes) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table if not exists public.pay_parity_balances (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  step integer not null check (step between 1 and 11),
  on_step_since date,
  hours_towards_next numeric(8, 2) not null default 0 check (hours_towards_next >= 0),
  as_at date not null,
  count_part_week boolean not null default false,
  source text not null check (source in ('signed_confirmation', 'pay_parity_agreement', 'employment_agreement', 'payroll', 'manual')),
  evidence text check (char_length(evidence) <= 500),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  approved_by uuid references auth.users (id) on delete set null,
  superseded_at timestamptz,
  constraint pay_parity_balances_approved check (status = 'draft' or approved_at is not null)
);

create unique index if not exists pay_parity_balances_current
  on public.pay_parity_balances (staff_id) where status = 'approved' and superseded_at is null;

create table if not exists public.pay_history_imports (
  id uuid primary key default gen_random_uuid(),
  file_sha256 text not null,
  file_name text check (char_length(file_name) <= 200),
  period_from date,
  period_to date,
  row_count integer not null default 0,
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users (id) on delete set null
);

create table if not exists public.pay_history_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.pay_history_imports (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade,
  period_end date not null,
  hours_paid numeric(8, 2),
  leave_hours numeric(8, 2),
  days_paid numeric(6, 2),
  normal_pay numeric(12, 2),
  gross_pay numeric(12, 2),
  row_key text not null,
  constraint pay_history_rows_once unique (row_key)
);

create index if not exists pay_history_rows_staff on public.pay_history_rows (staff_id, period_end);

comment on table public.pay_history_rows is
  'Pay lines exactly as Smartly reported them. Pay parity hours are calculated from these, never stored over them.';

-- Admin logins only.
do $$
declare t text;
begin
  foreach t in array array['pay_parity_settings', 'pay_parity_scale_rates', 'pay_parity_teachers', 'pay_parity_balances', 'pay_history_imports', 'pay_history_rows'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.is_fees_approver())) with check ((select public.is_fees_approver()))', t || '_admin', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Ministry of Education, ECE Funding Handbook Appendix 4: Full Parity minimum
-- salary scale from 1 December 2023 (still current at December 2026).
insert into public.pay_parity_scale_rates (scale, step, annual_salary, effective_from, source) values
  ('full_parity', '1', 57358, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '2', 59544, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '3', 61948, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '4', 64133, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '5', 67794, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '6', 71869, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '7', 76261, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '8', 81566, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '9', 85915, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '10', 92175, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', '11', 96820, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', 'K2', 101120, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', 'K3', 106427, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4'),
  ('full_parity', 'K4', 115123, '2023-12-01', 'MoE ECE Funding Handbook, Appendix 4')
on conflict (scale, step, effective_from) do nothing;

insert into public.pay_parity_settings (id, funding_level, attested_since, hours_per_step)
values ('default', 'full_parity', null, 2080)
on conflict (id) do nothing;
