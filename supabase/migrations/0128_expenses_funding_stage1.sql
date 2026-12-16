-- 0128: Finance — funding periods and expense matching, Stage 1.
--
-- Read-only towards Xero: nothing here (or in the code that uses it) ever
-- writes to Xero. Every new table is visible only to the authorised Fees
-- approver (admin), like the bank feed it reads from (fee_bank_receipts),
-- because that account also carries drawings and personal payments.
--
-- Nothing existing is changed or deleted. The bank sync table gains four
-- columns for Xero's own line detail; the next sync fills them.
-- Safe to run more than once.

-- 1. Xero line detail on the bank sync ------------------------------------

alter table public.fee_bank_receipts
  add column if not exists xero_lines jsonb,
  add column if not exists line_amount_types text,
  add column if not exists sub_total numeric(12,2),
  add column if not exists total_tax numeric(12,2);

comment on column public.fee_bank_receipts.xero_lines is
  'Xero''s own line items as read: [{account_code, account_name, description, line_amount, tax_type, tax_amount}]. Read-only copy.';

-- 2. Funding periods --------------------------------------------------------

create table if not exists public.funding_periods (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(trim(label)) > 0),
  period_start date not null,
  period_end date not null,
  payment_date date not null,
  next_payment_date date,
  receipt_id uuid references public.fee_bank_receipts(id) on delete set null,
  receipt_confirmed_at timestamptz,
  receipt_confirmed_by uuid references public.profiles(id),
  opening_balance numeric(12,2),
  opening_balance_date date,
  opening_balance_source text,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  constraint funding_periods_dates check (period_end >= period_start),
  constraint funding_periods_next check (next_payment_date is null or next_payment_date > payment_date),
  constraint funding_periods_opening check ((opening_balance is null) = (opening_balance_date is null)),
  constraint funding_periods_start_once unique (period_start)
);
create unique index if not exists funding_periods_receipt_once on public.funding_periods (receipt_id) where receipt_id is not null;

create table if not exists public.funding_receipt_parts (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.funding_periods(id) on delete cascade,
  kind text not null check (kind in ('moe_advance', 'moe_washup', 'moe_deduction', 'equity', 'other_moe')),
  -- Always positive; a deduction is subtracted.
  amount numeric(12,2) not null check (amount > 0),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

-- 3. Expense categories -------------------------------------------------------

create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  parent_id uuid references public.expense_categories(id) on delete restrict,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create unique index if not exists expense_categories_name_once on public.expense_categories (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(name)));

insert into public.expense_categories (name, sort_order)
select n, o from (values
  ('Wages and salaries', 10), ('Employment costs', 20), ('Rent and property', 30), ('Electricity and utilities', 40),
  ('Consumables', 50), ('Food and baking', 60), ('Learning resources', 70), ('Repairs and maintenance', 80),
  ('Outdoor and grounds', 90), ('Professional development', 100), ('Software and subscriptions', 110), ('Administration', 120),
  ('Marketing', 130), ('Insurance', 140), ('Professional services', 150), ('Events and celebrations', 160),
  ('Capital purchases', 170), ('Tax and statutory payments', 180), ('Other', 190)
) v(n, o)
where not exists (select 1 from public.expense_categories c where c.parent_id is null and lower(c.name) = lower(v.n));

-- 4. Bank statement CSV imports (for lines not yet in Xero) --------------------

create table if not exists public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_sha256 text not null unique,
  line_count integer not null default 0,
  added_count integer not null default 0,
  duplicate_count integer not null default 0,
  imported_at timestamptz not null default now(),
  imported_by uuid references public.profiles(id)
);

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.bank_statement_imports(id) on delete restrict,
  -- date|amount|direction|payee|particulars|code|reference|balance|n — the
  -- same bank line in two exports gets the same key, so it's stored once.
  line_key text not null unique,
  txn_date date not null,
  direction text not null check (direction in ('in', 'out')),
  amount numeric(12,2) not null check (amount > 0),
  payee text,
  particulars text,
  code text,
  reference text,
  description text,
  balance numeric(14,2),
  matched_receipt_id uuid references public.fee_bank_receipts(id) on delete set null,
  matched_at timestamptz,
  matched_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index if not exists bank_statement_lines_match_once on public.bank_statement_lines (matched_receipt_id) where matched_receipt_id is not null;

-- 5. Expense reviews and their history ------------------------------------------

create table if not exists public.expense_reviews (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid unique references public.fee_bank_receipts(id) on delete restrict,
  statement_line_id uuid unique references public.bank_statement_lines(id) on delete restrict,
  status text not null default 'awaiting' check (status in ('awaiting', 'approved', 'excluded')),
  category_id uuid references public.expense_categories(id),
  exclude_type text check (exclude_type in ('transfer', 'financing', 'drawings', 'tax', 'refund', 'duplicate', 'personal', 'other')),
  exclude_reason text,
  -- What was approved: amount and the bank record's fingerprint, so a later
  -- change in Xero is flagged rather than silently counted.
  amount numeric(12,2),
  approved_fingerprint text,
  needs_recheck boolean not null default false,
  recheck_reason text,
  version integer not null default 1,
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_reviews_one_source check ((receipt_id is not null) <> (statement_line_id is not null)),
  constraint expense_reviews_approved check (status <> 'approved' or (category_id is not null and amount is not null)),
  constraint expense_reviews_excluded check (status <> 'excluded' or (exclude_type is not null and length(trim(coalesce(exclude_reason, ''))) > 0))
);

create table if not exists public.expense_review_events (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.expense_reviews(id) on delete restrict,
  action text not null check (action in ('approved', 'excluded', 'reopened', 'linked', 'recheck_cleared')),
  from_status text,
  to_status text,
  category_id uuid,
  exclude_type text,
  reason text,
  amount numeric(12,2),
  actor uuid,
  at timestamptz not null default now()
);
create index if not exists expense_review_events_review on public.expense_review_events (review_id, at);

-- History can't be edited or removed, even by an admin.
create or replace function public.expense_review_events_guard() returns trigger language plpgsql as $$
begin
  raise exception 'Expense history can''t be changed or deleted.' using errcode = '42501';
end $$;
drop trigger if exists expense_review_events_no_change on public.expense_review_events;
create trigger expense_review_events_no_change before update or delete on public.expense_review_events
  for each row execute function public.expense_review_events_guard();

-- 6. Decisions: one function, so every change is recorded with its history ------

create or replace function public.expense_review_decide(
  p_receipt_id uuid,
  p_statement_line_id uuid,
  p_action text,
  p_category_id uuid default null,
  p_exclude_type text default null,
  p_reason text default null,
  p_expected_version integer default null
) returns table (review_id uuid, status text, version integer)
language plpgsql security definer set search_path = public as $$
declare
  r public.expense_reviews;
  v_amount numeric(12,2);
  v_fp text;
  v_dir text;
  v_to text;
  v_matched uuid;
begin
  if not public.is_fees_approver() then raise exception 'expense_not_authorised' using errcode = '42501'; end if;
  if (p_receipt_id is null) = (p_statement_line_id is null) then raise exception 'expense_bad_target'; end if;
  if p_action not in ('approve', 'exclude', 'reopen', 'clear_recheck') then raise exception 'expense_bad_action'; end if;

  if p_receipt_id is not null then
    select amount, fingerprint, direction into v_amount, v_fp, v_dir from public.fee_bank_receipts where id = p_receipt_id;
    if v_dir is null then raise exception 'expense_missing'; end if;
  else
    select amount, line_key, direction, matched_receipt_id into v_amount, v_fp, v_dir, v_matched from public.bank_statement_lines where id = p_statement_line_id;
    if v_dir is null then raise exception 'expense_missing'; end if;
    -- A CSV line that is the same as a Xero transaction is decided there.
    if v_matched is not null then raise exception 'expense_line_matched'; end if;
  end if;
  if v_dir <> 'out' then raise exception 'expense_not_outgoing'; end if;

  select * into r from public.expense_reviews e
   where (p_receipt_id is not null and e.receipt_id = p_receipt_id) or (p_statement_line_id is not null and e.statement_line_id = p_statement_line_id)
   for update;
  if found and p_expected_version is not null and r.version <> p_expected_version then raise exception 'expense_changed'; end if;
  if not found then
    insert into public.expense_reviews (receipt_id, statement_line_id) values (p_receipt_id, p_statement_line_id) returning * into r;
  end if;

  if p_action = 'approve' then
    if p_category_id is null or not exists (select 1 from public.expense_categories c where c.id = p_category_id and c.archived_at is null) then raise exception 'expense_category_required'; end if;
    v_to := 'approved';
    update public.expense_reviews set status = 'approved', category_id = p_category_id, exclude_type = null, exclude_reason = null,
      amount = v_amount, approved_fingerprint = v_fp, needs_recheck = false, recheck_reason = null,
      version = r.version + 1, decided_by = auth.uid(), decided_at = now(), updated_at = now()
     where id = r.id;
  elsif p_action = 'exclude' then
    if p_exclude_type is null or p_exclude_type not in ('transfer', 'financing', 'drawings', 'tax', 'refund', 'duplicate', 'personal', 'other') then raise exception 'expense_exclude_type_required'; end if;
    if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'expense_reason_required'; end if;
    v_to := 'excluded';
    update public.expense_reviews set status = 'excluded', category_id = null, exclude_type = p_exclude_type, exclude_reason = trim(p_reason),
      amount = v_amount, approved_fingerprint = v_fp, needs_recheck = false, recheck_reason = null,
      version = r.version + 1, decided_by = auth.uid(), decided_at = now(), updated_at = now()
     where id = r.id;
  elsif p_action = 'reopen' then
    if r.status = 'awaiting' then raise exception 'expense_not_decided'; end if;
    if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'expense_reason_required'; end if;
    v_to := 'awaiting';
    update public.expense_reviews set status = 'awaiting', category_id = null, exclude_type = null, exclude_reason = null,
      amount = null, approved_fingerprint = null, needs_recheck = false, recheck_reason = null,
      version = r.version + 1, decided_by = auth.uid(), decided_at = now(), updated_at = now()
     where id = r.id;
  else -- clear_recheck: keep the decision as it stands, against the bank record as it is now
    if not r.needs_recheck then raise exception 'expense_no_recheck'; end if;
    v_to := r.status;
    update public.expense_reviews set needs_recheck = false, recheck_reason = null, amount = case when r.status = 'awaiting' then null else v_amount end,
      approved_fingerprint = case when r.status = 'awaiting' then null else v_fp end, version = r.version + 1, updated_at = now()
     where id = r.id;
  end if;

  insert into public.expense_review_events (review_id, action, from_status, to_status, category_id, exclude_type, reason, amount, actor)
  values (r.id,
    case p_action when 'approve' then 'approved' when 'exclude' then 'excluded' when 'reopen' then 'reopened' else 'recheck_cleared' end,
    r.status, v_to,
    case when p_action = 'approve' then p_category_id end,
    case when p_action = 'exclude' then p_exclude_type end,
    nullif(trim(coalesce(p_reason, '')), ''), v_amount, auth.uid());

  return query select e.id, e.status, e.version from public.expense_reviews e where e.id = r.id;
end $$;

-- A CSV line found to be the same bank movement as a Xero transaction. If the
-- line was already reviewed and the Xero one wasn't, the review moves across
-- (recorded); if both were, the Xero one is flagged to check.
create or replace function public.bank_statement_line_link(p_line_id uuid, p_receipt_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  l public.bank_statement_lines;
  x public.fee_bank_receipts;
  line_review public.expense_reviews;
  xero_review public.expense_reviews;
begin
  if not public.is_fees_approver() then raise exception 'expense_not_authorised' using errcode = '42501'; end if;
  select * into l from public.bank_statement_lines where id = p_line_id for update;
  if not found then raise exception 'expense_missing'; end if;
  select * into x from public.fee_bank_receipts where id = p_receipt_id;
  if not found then raise exception 'expense_missing'; end if;
  if l.matched_receipt_id is not null then
    if l.matched_receipt_id = p_receipt_id then return 'already'; end if;
    raise exception 'expense_line_matched';
  end if;
  if x.direction <> l.direction or x.amount <> l.amount then raise exception 'expense_link_mismatch'; end if;
  if exists (select 1 from public.bank_statement_lines o where o.matched_receipt_id = p_receipt_id) then raise exception 'expense_receipt_linked'; end if;

  update public.bank_statement_lines set matched_receipt_id = p_receipt_id, matched_at = now(), matched_by = auth.uid() where id = p_line_id;

  select * into line_review from public.expense_reviews where statement_line_id = p_line_id for update;
  if found then
    select * into xero_review from public.expense_reviews where receipt_id = p_receipt_id for update;
    if not found then
      update public.expense_reviews set statement_line_id = null, receipt_id = p_receipt_id,
        approved_fingerprint = case when status = 'awaiting' then null else x.fingerprint end,
        version = version + 1, updated_at = now()
       where id = line_review.id;
      insert into public.expense_review_events (review_id, action, from_status, to_status, reason, amount, actor)
      values (line_review.id, 'linked', line_review.status, line_review.status, 'Bank statement line matched to the Xero transaction', l.amount, auth.uid());
      return 'moved';
    else
      update public.expense_reviews set needs_recheck = true, recheck_reason = 'This was also reviewed from a bank statement import. Check the two decisions agree.', updated_at = now(), version = version + 1
       where id = xero_review.id;
      insert into public.expense_review_events (review_id, action, from_status, to_status, reason, amount, actor)
      values (line_review.id, 'linked', line_review.status, line_review.status, 'Bank statement line matched to a Xero transaction that was reviewed separately', l.amount, auth.uid());
      return 'both_reviewed';
    end if;
  end if;
  return 'linked';
end $$;

-- After each sync: a decided transaction whose bank record changed in Xero, or
-- that Xero no longer has, is flagged for a recheck. The decision stays.
create or replace function public.expense_reviews_flag_changes(p_missing uuid[] default '{}') returns integer
language plpgsql security definer set search_path = public as $$
declare n integer := 0; m integer := 0;
begin
  if not public.is_fees_approver() then raise exception 'expense_not_authorised' using errcode = '42501'; end if;
  update public.expense_reviews e
     set needs_recheck = true, recheck_reason = 'The bank record changed in Xero after it was reviewed.', version = e.version + 1, updated_at = now()
    from public.fee_bank_receipts r
   where e.receipt_id = r.id and e.status <> 'awaiting' and not e.needs_recheck
     and e.approved_fingerprint is distinct from r.fingerprint;
  get diagnostics n = row_count;
  update public.expense_reviews e
     set needs_recheck = true, recheck_reason = 'Xero no longer has this transaction.', version = e.version + 1, updated_at = now()
   where e.receipt_id = any(coalesce(p_missing, '{}')) and e.status <> 'awaiting' and not e.needs_recheck;
  get diagnostics m = row_count;
  return n + m;
end $$;

revoke all on function public.expense_reviews_flag_changes(uuid[]) from public, anon;
grant execute on function public.expense_reviews_flag_changes(uuid[]) to authenticated;

revoke all on function public.expense_review_decide(uuid, uuid, text, uuid, text, text, integer) from public, anon;
revoke all on function public.bank_statement_line_link(uuid, uuid) from public, anon;
grant execute on function public.expense_review_decide(uuid, uuid, text, uuid, text, text, integer) to authenticated;
grant execute on function public.bank_statement_line_link(uuid, uuid) to authenticated;

-- 7. Access: the authorised Fees approver only ------------------------------------

do $$
declare t text;
begin
  foreach t in array array['funding_periods', 'funding_receipt_parts', 'expense_categories', 'bank_statement_imports', 'bank_statement_lines', 'expense_reviews', 'expense_review_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_approver', t);
  end loop;
end $$;

create policy funding_periods_approver on public.funding_periods for all to authenticated using ((select public.is_fees_approver())) with check ((select public.is_fees_approver()));
create policy funding_receipt_parts_approver on public.funding_receipt_parts for all to authenticated using ((select public.is_fees_approver())) with check ((select public.is_fees_approver()));
create policy expense_categories_approver on public.expense_categories for all to authenticated using ((select public.is_fees_approver())) with check ((select public.is_fees_approver()));
-- Imported statement lines are kept as imported: added and read, never
-- edited or removed (links are made only through bank_statement_line_link).
create policy bank_statement_imports_approver on public.bank_statement_imports for select to authenticated using ((select public.is_fees_approver()));
drop policy if exists bank_statement_imports_add on public.bank_statement_imports;
create policy bank_statement_imports_add on public.bank_statement_imports for insert to authenticated with check ((select public.is_fees_approver()));
create policy bank_statement_lines_approver on public.bank_statement_lines for select to authenticated using ((select public.is_fees_approver()));
drop policy if exists bank_statement_lines_add on public.bank_statement_lines;
create policy bank_statement_lines_add on public.bank_statement_lines for insert to authenticated with check ((select public.is_fees_approver()));
-- Reviews and their history change only through the two functions above.
create policy expense_reviews_approver on public.expense_reviews for select to authenticated using ((select public.is_fees_approver()));
create policy expense_review_events_approver on public.expense_review_events for select to authenticated using ((select public.is_fees_approver()));

grant select, insert, update, delete on public.funding_periods, public.funding_receipt_parts, public.expense_categories to authenticated;
grant select, insert on public.bank_statement_imports, public.bank_statement_lines to authenticated;
revoke update, delete on public.bank_statement_imports, public.bank_statement_lines from anon, authenticated;
grant select on public.expense_reviews, public.expense_review_events to authenticated;
revoke insert, update, delete on public.expense_reviews, public.expense_review_events from anon, authenticated;

-- 8. The current period (Ministry dates only; the deposit is confirmed in Earlydesk) --

insert into public.funding_periods (label, period_start, period_end, payment_date, next_payment_date, notes)
values ('November 2026 to February 2027', '2026-11-01', '2027-02-28', '2026-11-02', '2027-03-01',
        'Ministry pays on the first working day of March, July and November. Advance for November to February, wash-up for June to September.')
on conflict (period_start) do nothing;
