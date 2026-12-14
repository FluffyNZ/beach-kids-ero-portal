-- 0113: Smartly payroll links and leave balances (staff stages 1 and 2)
--
-- Adds four new tables, one view for staff to see their own published
-- balances, and one function that applies an approved import in a single
-- transaction. Running this file changes no existing row: no staff profile,
-- login, role, contract, document, qualification, roster or leave record.
-- Nothing is imported, published or emailed by running it.
--
--   payroll_settings      — one row: the Smartly employer this centre's
--                           payroll file must name (set by the first
--                           approved import).
--   staff_payroll_links   — a staff profile's Smartly employee code (kept as
--                           text, so "009", "AB12" and "42" stay exactly as
--                           printed), plus position and tenure for reference
--                           only. One code per profile; a code can belong to
--                           only one profile. A link never grants a login.
--   payroll_imports       — one row per approved import: kind, employer,
--                           printed date, pay-period end, a fingerprint of
--                           the file (not the file), counts, who approved and
--                           when, and when it was published to staff. The
--                           original export is never stored.
--   staff_leave_balances  — Smartly's printed balances for one employee at
--                           one pay-period end. Annual leave in weeks with the
--                           equivalent hours Smartly printed; sick leave in
--                           days. "Reported" flags keep "not in the export"
--                           apart from a real zero. A correction for the same
--                           period replaces the current row and keeps the old
--                           one (superseded). Never written to Smartly.
--
-- Who can see what (row level security):
--   • Only an admin login (is_fees_approver(), the same people who can see
--     pay rates) can see or change links, imports and balances.
--   • Managers without admin access, kaiako and families see none of it.
--   • A staff member sees only their OWN balances, and only once published,
--     through the my_leave_balances view (linked login, active staff record).
--
-- Safe to run more than once.

-- 1. The centre's Smartly employer -------------------------------------------

create table if not exists public.payroll_settings (
  id boolean primary key default true check (id),
  employer_name text not null check (char_length(employer_name) between 1 and 200),
  source text not null default 'Smartly' check (source = 'Smartly'),
  -- Which columns of Smartly's Leave Balances CSV hold which figure (header
  -- names only, chosen once in "Refresh leave balances").
  leave_csv_columns jsonb,
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid references auth.users (id) on delete set null
);

alter table public.payroll_settings enable row level security;
drop policy if exists payroll_settings_admin on public.payroll_settings;
create policy payroll_settings_admin on public.payroll_settings
  for all to authenticated
  using ((select public.is_fees_approver()))
  with check ((select public.is_fees_approver()));

-- 2. Payroll codes on staff profiles ------------------------------------------

create table if not exists public.staff_payroll_links (
  staff_id uuid primary key references public.staff (id) on delete restrict,
  employer_name text not null,
  employee_code text not null check (employee_code ~ '^[A-Za-z0-9]{1,20}$'),
  payroll_position text check (char_length(payroll_position) <= 100),
  payroll_tenure text check (char_length(payroll_tenure) <= 60),
  linked_at timestamptz not null default now(),
  linked_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create unique index if not exists staff_payroll_links_code
  on public.staff_payroll_links (employer_name, employee_code);

comment on table public.staff_payroll_links is
  'Smartly employee code for a staff profile (text, leading zeroes kept). Position and tenure are reference only. Never grants a login.';

alter table public.staff_payroll_links enable row level security;
drop policy if exists staff_payroll_links_admin on public.staff_payroll_links;
create policy staff_payroll_links_admin on public.staff_payroll_links
  for all to authenticated
  using ((select public.is_fees_approver()))
  with check ((select public.is_fees_approver()));

-- 3. Approved imports (no file contents) --------------------------------------

create table if not exists public.payroll_imports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('staff_review', 'leave_refresh')),
  employer_name text not null,
  printed_on date,
  period_end date not null,
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  rows_applied integer not null default 0,
  -- Names and dates changed on profiles, for the record: [{staff_id, field, from, to}].
  profile_changes jsonb not null default '[]'::jsonb,
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users (id) on delete set null,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null
);

create index if not exists payroll_imports_sha on public.payroll_imports (file_sha256);

alter table public.payroll_imports enable row level security;
drop policy if exists payroll_imports_admin on public.payroll_imports;
create policy payroll_imports_admin on public.payroll_imports
  for all to authenticated
  using ((select public.is_fees_approver()))
  with check ((select public.is_fees_approver()));

-- 4. Leave balances at each pay-period end -------------------------------------

create table if not exists public.staff_leave_balances (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete restrict,
  employer_name text not null,
  employee_code text not null,
  period_end date not null,
  import_id uuid not null references public.payroll_imports (id) on delete restrict,
  annual_reported boolean not null,
  annual_earned_weeks numeric(8, 2),
  annual_accrued_weeks numeric(8, 2),
  annual_taken_weeks numeric(8, 2),
  annual_balance_weeks numeric(8, 2),
  annual_equivalent_hours numeric(9, 2),
  annual_reported_anniversary date,
  sick_reported boolean not null,
  sick_earned_days numeric(8, 2),
  sick_taken_days numeric(8, 2),
  sick_balance_days numeric(8, 2),
  sick_reported_anniversary date,
  created_at timestamptz not null default now(),
  superseded_at timestamptz,
  superseded_by_import uuid references public.payroll_imports (id) on delete restrict,
  constraint staff_leave_balances_annual check (annual_reported or (annual_earned_weeks is null and annual_accrued_weeks is null and annual_taken_weeks is null and annual_balance_weeks is null and annual_equivalent_hours is null and annual_reported_anniversary is null)),
  constraint staff_leave_balances_sick check (sick_reported or (sick_earned_days is null and sick_taken_days is null and sick_balance_days is null and sick_reported_anniversary is null)),
  constraint staff_leave_balances_some check (annual_reported or sick_reported),
  constraint staff_leave_balances_superseded check ((superseded_at is null) = (superseded_by_import is null))
);

-- One current row per person per pay period; corrections keep the old row.
create unique index if not exists staff_leave_balances_current
  on public.staff_leave_balances (staff_id, period_end)
  where superseded_at is null;
create index if not exists staff_leave_balances_staff on public.staff_leave_balances (staff_id, period_end desc);

comment on table public.staff_leave_balances is
  'Smartly leave balances as printed for a pay-period end. Annual in weeks (+ equivalent hours, includes accrued leave); sick in days. Not reported ≠ zero.';

alter table public.staff_leave_balances enable row level security;
drop policy if exists staff_leave_balances_admin on public.staff_leave_balances;
create policy staff_leave_balances_admin on public.staff_leave_balances
  for all to authenticated
  using ((select public.is_fees_approver()))
  with check ((select public.is_fees_approver()));

-- 5. A staff member's own published balances -----------------------------------
-- Rows from published imports only. A correction replaces the old figures
-- for that period only once the correction itself is published.

create or replace view public.my_leave_balances as
  select b.id, b.period_end, b.annual_reported, b.annual_earned_weeks, b.annual_accrued_weeks, b.annual_taken_weeks,
         b.annual_balance_weeks, b.annual_equivalent_hours, b.sick_reported, b.sick_earned_days, b.sick_taken_days,
         b.sick_balance_days, i.published_at
  from public.staff_leave_balances b
  join public.payroll_imports i on i.id = b.import_id and i.published_at is not null
  left join public.payroll_imports s on s.id = b.superseded_by_import
  where b.staff_id = public.my_staff_id()
    and (b.superseded_by_import is null or s.published_at is null);

comment on view public.my_leave_balances is 'The signed-in staff member''s own published Smartly leave balances. No employee code, employer or anyone else''s figures.';

revoke all on public.my_leave_balances from public, anon, authenticated;
grant select on public.my_leave_balances to authenticated, service_role;

-- 6. Applying an approved import, all or nothing --------------------------------
-- The app works out the plan and shows it; this re-checks every profile it
-- touches against what was shown (name, Started, active) and every code link,
-- then applies it in one transaction. Any difference: nothing is changed.

create or replace function public.apply_payroll_import(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_employer text := p->>'employer_name';
  v_configured text;
  v_import uuid;
  v_row jsonb;
  v_staff record;
  v_staff_id uuid;
  v_code text;
  v_changes jsonb := '[]'::jsonb;
  v_applied integer := 0;
  v_bal jsonb;
  v_n integer;
begin
  if not public.is_fees_approver() then
    raise exception 'not_allowed: only an admin login can approve a payroll import';
  end if;
  if p->>'kind' not in ('staff_review', 'leave_refresh') then
    raise exception 'bad_kind';
  end if;
  if v_employer is null or btrim(v_employer) = '' then
    raise exception 'bad_employer';
  end if;

  select employer_name into v_configured from public.payroll_settings where id;
  if v_configured is null then
    if coalesce((p->>'set_employer')::boolean, false) is not true or p->>'kind' <> 'staff_review' then
      raise exception 'employer_not_set';
    end if;
    insert into public.payroll_settings (id, employer_name, confirmed_by) values (true, v_employer, auth.uid());
  elsif v_configured <> v_employer then
    raise exception 'employer_mismatch';
  end if;

  insert into public.payroll_imports (kind, employer_name, printed_on, period_end, file_sha256, approved_by)
  values (p->>'kind', v_employer, nullif(p->>'printed_on', '')::date, (p->>'period_end')::date, p->>'file_sha256', auth.uid())
  returning id into v_import;

  for v_row in select * from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) loop
    v_staff_id := (v_row->>'staff_id')::uuid;
    v_code := v_row->>'employee_code';

    select id, full_name, start_date, status::text as status into v_staff from public.staff where id = v_staff_id for update;
    if not found or v_staff.status <> 'active' then
      raise exception 'changed: % is no longer an active profile', v_code;
    end if;
    if v_staff.full_name is distinct from (v_row->>'expect_name') or v_staff.start_date is distinct from nullif(v_row->>'expect_start', '')::date then
      raise exception 'changed: the profile for % was edited after the preview', v_code;
    end if;

    -- The code link: a new link, or the one shown.
    if v_row->>'link' = 'new' then
      if p->>'kind' <> 'staff_review' then
        raise exception 'changed: % is not linked', v_code;
      end if;
      if exists (select 1 from public.staff_payroll_links where staff_id = v_staff_id)
         or exists (select 1 from public.staff_payroll_links where employer_name = v_employer and employee_code = v_code) then
        raise exception 'changed: the link for % was made or changed after the preview', v_code;
      end if;
      insert into public.staff_payroll_links (staff_id, employer_name, employee_code, payroll_position, payroll_tenure, linked_by)
      values (v_staff_id, v_employer, v_code, nullif(v_row->>'position', ''), nullif(v_row->>'tenure', ''), auth.uid());
    else
      perform 1 from public.staff_payroll_links where staff_id = v_staff_id and employer_name = v_employer and employee_code = v_code;
      if not found then
        raise exception 'changed: the link for % changed after the preview', v_code;
      end if;
      if p->>'kind' = 'staff_review' then
        update public.staff_payroll_links
           set payroll_position = nullif(v_row->>'position', ''), payroll_tenure = nullif(v_row->>'tenure', ''), updated_at = now()
         where staff_id = v_staff_id
           and (payroll_position is distinct from nullif(v_row->>'position', '') or payroll_tenure is distinct from nullif(v_row->>'tenure', ''));
      end if;
    end if;

    -- Profile changes (staff review only): the corrected name and Started.
    if p->>'kind' = 'staff_review' then
      if nullif(v_row->>'set_name', '') is not null and v_row->>'set_name' <> v_staff.full_name then
        update public.staff set full_name = v_row->>'set_name', updated_at = now() where id = v_staff_id;
        v_changes := v_changes || jsonb_build_object('staff_id', v_staff_id, 'field', 'full_name', 'from', v_staff.full_name, 'to', v_row->>'set_name');
      end if;
      if nullif(v_row->>'set_start', '') is not null and (v_row->>'set_start')::date is distinct from v_staff.start_date then
        update public.staff set start_date = (v_row->>'set_start')::date, updated_at = now() where id = v_staff_id;
        v_changes := v_changes || jsonb_build_object('staff_id', v_staff_id, 'field', 'start_date', 'from', v_staff.start_date, 'to', v_row->>'set_start');
      end if;
    end if;

    -- Balances for the period: new, or a correction of the current row shown.
    v_bal := v_row->'balance';
    if v_bal is not null and jsonb_typeof(v_bal) = 'object' then
      if nullif(v_row->>'supersede_id', '') is not null then
        update public.staff_leave_balances
           set superseded_at = now(), superseded_by_import = v_import
         where id = (v_row->>'supersede_id')::uuid and staff_id = v_staff_id
           and period_end = (p->>'period_end')::date and superseded_at is null;
        get diagnostics v_n = row_count;
        if v_n <> 1 then
          raise exception 'changed: the balances for % changed after the preview', v_code;
        end if;
      elsif exists (select 1 from public.staff_leave_balances where staff_id = v_staff_id and period_end = (p->>'period_end')::date and superseded_at is null) then
        raise exception 'changed: balances for % were added after the preview', v_code;
      end if;
      insert into public.staff_leave_balances (
        staff_id, employer_name, employee_code, period_end, import_id,
        annual_reported, annual_earned_weeks, annual_accrued_weeks, annual_taken_weeks, annual_balance_weeks, annual_equivalent_hours, annual_reported_anniversary,
        sick_reported, sick_earned_days, sick_taken_days, sick_balance_days, sick_reported_anniversary)
      values (
        v_staff_id, v_employer, v_code, (p->>'period_end')::date, v_import,
        (v_bal->>'annual_reported')::boolean, (v_bal->>'annual_earned_weeks')::numeric, (v_bal->>'annual_accrued_weeks')::numeric, (v_bal->>'annual_taken_weeks')::numeric,
        (v_bal->>'annual_balance_weeks')::numeric, (v_bal->>'annual_equivalent_hours')::numeric, nullif(v_bal->>'annual_reported_anniversary', '')::date,
        (v_bal->>'sick_reported')::boolean, (v_bal->>'sick_earned_days')::numeric, (v_bal->>'sick_taken_days')::numeric, (v_bal->>'sick_balance_days')::numeric,
        nullif(v_bal->>'sick_reported_anniversary', '')::date);
    end if;
    v_applied := v_applied + 1;
  end loop;

  if v_applied = 0 then
    raise exception 'nothing_to_apply';
  end if;
  update public.payroll_imports set rows_applied = v_applied, profile_changes = v_changes where id = v_import;
  return jsonb_build_object('import_id', v_import, 'rows', v_applied, 'profile_changes', jsonb_array_length(v_changes));
end;
$function$;

revoke all on function public.apply_payroll_import(jsonb) from public, anon;
grant execute on function public.apply_payroll_import(jsonb) to authenticated;
