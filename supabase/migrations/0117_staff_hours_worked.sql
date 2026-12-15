-- 0117: Staff hours worked, confirmed each week
--
-- Adds one table. Running it changes no existing row: no shift, leave
-- record, balance or setting. Nothing is sent, and nothing is sent to
-- Smartly — Smartly still does the payroll.
--
--   staff_hours_worked — the hours someone actually worked each weekday
--     of a week, once a manager has checked them against the roster and
--     confirmed them (Roster → Hours & pay). Until a week is confirmed,
--     Earlydesk shows rostered hours and says they aren't verified.
--
-- Managers and admins only. Safe to run more than once.

create table if not exists public.staff_hours_worked (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  week_start date not null,
  mon_hours numeric(5, 2) not null default 0,
  tue_hours numeric(5, 2) not null default 0,
  wed_hours numeric(5, 2) not null default 0,
  thu_hours numeric(5, 2) not null default 0,
  fri_hours numeric(5, 2) not null default 0,
  notes text check (char_length(notes) <= 300),
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint staff_hours_worked_week unique (staff_id, week_start),
  constraint staff_hours_worked_monday check (extract(isodow from week_start) = 1),
  constraint staff_hours_worked_range check (
    mon_hours between 0 and 24 and tue_hours between 0 and 24 and wed_hours between 0 and 24
    and thu_hours between 0 and 24 and fri_hours between 0 and 24
  )
);

comment on table public.staff_hours_worked is
  'Hours worked each weekday, confirmed by a manager against the roster (Roster → Hours & pay). Smartly does the payroll.';

alter table public.staff_hours_worked enable row level security;

drop policy if exists staff_hours_worked_management on public.staff_hours_worked;
create policy staff_hours_worked_management on public.staff_hours_worked
  for all to authenticated
  using ((select public.is_management()))
  with check ((select public.is_management()));

revoke all on public.staff_hours_worked from anon;
grant select, insert, update on public.staff_hours_worked to authenticated;
