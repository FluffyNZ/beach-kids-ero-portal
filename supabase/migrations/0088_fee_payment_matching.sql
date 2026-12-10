-- 0088: Fees — match payments from Xero (read-only) to family accounts.
--
-- What this adds:
--   bill_payers.payment_reference   a unique reference per family account
--                                   (BK1001, BK1002, …) shown on invoices and
--                                   statements, so payments are easy to match
--   fee_bank_receipts               what Earlydesk last read from the chosen
--                                   Xero bank account (bank "receive money"
--                                   transactions and invoice payments). One
--                                   row per Xero item, however often it's synced
--   fee_payment_approvals           every decision to credit a family (or to
--                                   link a payment already recorded by hand),
--                                   with who approved it, the balance before and
--                                   after, and any reversal — kept as history
--   fee_payment_allocations         how much of a payment went to which invoice,
--                                   or to family credit
--   fee_payment_syncs               when Xero was read, the dates covered, and
--                                   whether it worked
--
-- Nothing is ever credited automatically: only approve_fee_payment() moves a
-- family balance, only an authorised account (profiles.role = 'admin') can
-- run it, and the same approval can't be applied twice. Nothing here writes
-- to Xero.
--
-- Existing data: each existing family account gets a reference. No invoice,
-- payment, balance or income record is changed. Safe to run more than once.

-- Who can approve and reverse payment matches (same rule as the app).
create or replace function public.is_fees_approver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;
grant execute on function public.is_fees_approver() to authenticated;

-- ---------------------------------------------------------------------------
-- Family payment references
-- ---------------------------------------------------------------------------
alter table public.bill_payers add column if not exists payment_reference text;
create unique index if not exists bill_payers_payment_reference_unique on public.bill_payers (upper(payment_reference)) where payment_reference is not null;
create sequence if not exists public.bill_payer_reference_seq start 1001;

create or replace function public.next_payment_reference()
returns text
language plpgsql
set search_path = public
as $$
declare
  v text;
begin
  loop
    v := 'BK' || nextval('bill_payer_reference_seq')::text;
    exit when not exists (select 1 from bill_payers where upper(payment_reference) = v);
  end loop;
  return v;
end $$;

create or replace function public.bill_payers_assign_reference()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.payment_reference is null or btrim(new.payment_reference) = '' then
    new.payment_reference := next_payment_reference();
  end if;
  new.payment_reference := upper(btrim(new.payment_reference));
  return new;
end $$;
drop trigger if exists trg_bill_payers_reference on public.bill_payers;
create trigger trg_bill_payers_reference before insert or update of payment_reference on public.bill_payers
  for each row execute function public.bill_payers_assign_reference();

-- Give every existing family account a reference, oldest first.
do $$
declare r record;
begin
  for r in select id from public.bill_payers where payment_reference is null order by created_at, full_name loop
    update public.bill_payers set payment_reference = public.next_payment_reference() where id = r.id;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- What was read from Xero
-- ---------------------------------------------------------------------------
create table if not exists public.fee_bank_receipts (
  id uuid primary key default gen_random_uuid(),
  -- 'bank_transaction' (Xero Receive/Spend money, transfers) or 'invoice_payment' (a payment on a Xero invoice)
  source text not null,
  xero_id text not null,
  bank_account_id text not null,
  xero_type text,
  direction text not null,
  is_transfer boolean not null default false,
  txn_date date not null,
  amount numeric(12, 2) not null,
  payer_name text,
  reference text,
  details text,
  xero_invoice_number text,
  xero_status text,
  is_reconciled boolean,
  xero_updated_at timestamptz,
  -- date|amount|status|reference|payer — a change after approval is flagged
  fingerprint text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- 'pending' (awaiting a decision), 'not_fees', 'approved'
  state text not null default 'pending',
  not_fees_reason text,
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  approval_id uuid,
  approved_fingerprint text,
  needs_recheck boolean not null default false,
  recheck_reason text,
  constraint fee_bank_receipts_source_valid check (source in ('bank_transaction', 'invoice_payment')),
  constraint fee_bank_receipts_direction_valid check (direction in ('in', 'out')),
  constraint fee_bank_receipts_state_valid check (state in ('pending', 'not_fees', 'approved')),
  constraint fee_bank_receipts_amount_valid check (amount >= 0),
  constraint fee_bank_receipts_once unique (source, xero_id)
);
create index if not exists idx_fee_bank_receipts_queue on public.fee_bank_receipts (state, txn_date desc);

create table if not exists public.fee_payment_syncs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean not null default false,
  error text,
  from_date date not null,
  to_date date not null,
  bank_account_id text,
  bank_account_name text,
  counts jsonb,
  synced_by uuid references public.profiles(id)
);
create index if not exists idx_fee_payment_syncs_recent on public.fee_payment_syncs (started_at desc);

-- ---------------------------------------------------------------------------
-- Approvals and allocations
-- ---------------------------------------------------------------------------
create table if not exists public.fee_payment_approvals (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.fee_bank_receipts(id) on delete restrict,
  bill_payer_id uuid references public.bill_payers(id) on delete restrict,
  -- 'allocate' credits the family; 'link_invoice' / 'link_income' tie the
  -- payment to something already recorded by hand (no new credit).
  kind text not null,
  linked_invoice_id uuid references public.invoices(id) on delete restrict,
  linked_income_id uuid references public.finance_income(id) on delete restrict,
  receipt_amount numeric(12, 2) not null,
  allocated_total numeric(12, 2) not null default 0,
  credit_amount numeric(12, 2) not null default 0,
  unallocated_amount numeric(12, 2) not null default 0,
  balance_before numeric(12, 2),
  balance_after numeric(12, 2),
  receipt_fingerprint text,
  request_key uuid not null unique,
  approved_by uuid references public.profiles(id),
  approved_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references public.profiles(id),
  reversal_reason text,
  constraint fee_payment_approvals_kind_valid check (kind in ('allocate', 'link_invoice', 'link_income'))
);
-- A payment can only have one approval in force; a hand-recorded payment can only be linked once.
create unique index if not exists fee_payment_approvals_one_active on public.fee_payment_approvals (receipt_id) where reversed_at is null;
create unique index if not exists fee_payment_approvals_invoice_link_once on public.fee_payment_approvals (linked_invoice_id) where reversed_at is null and linked_invoice_id is not null;
create unique index if not exists fee_payment_approvals_income_link_once on public.fee_payment_approvals (linked_income_id) where reversed_at is null and linked_income_id is not null;

create table if not exists public.fee_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  approval_id uuid not null references public.fee_payment_approvals(id) on delete restrict,
  bill_payer_id uuid not null references public.bill_payers(id) on delete restrict,
  -- null = left as family credit
  invoice_id uuid references public.invoices(id) on delete restrict,
  amount numeric(12, 2) not null,
  payment_date date not null,
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  constraint fee_payment_allocations_amount_valid check (amount > 0)
);
create index if not exists idx_fee_payment_allocations_invoice on public.fee_payment_allocations (invoice_id) where reversed_at is null;
create index if not exists idx_fee_payment_allocations_family on public.fee_payment_allocations (bill_payer_id) where reversed_at is null;

-- An invoice with payments recorded against it can't be voided (reverse the payment first).
create or replace function public.invoices_guard_payments()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'void' and old.status <> 'void'
     and exists (select 1 from fee_payment_allocations where invoice_id = new.id and reversed_at is null) then
    raise exception 'invoice_has_payments: reverse the matched payment before voiding this invoice';
  end if;
  return new;
end $$;
drop trigger if exists trg_invoices_guard_payments on public.invoices;
create trigger trg_invoices_guard_payments before update of status on public.invoices
  for each row execute function public.invoices_guard_payments();

-- What a family owes now: sent invoices less matched payments, less credit.
create or replace function public.fees_family_balance(p_bill_payer_id uuid)
returns numeric
language sql
stable
set search_path = public
as $$
  select round(
    coalesce((select sum(greatest(i.total_due - coalesce((select sum(a.amount) from fee_payment_allocations a where a.invoice_id = i.id and a.reversed_at is null), 0), 0))
                from invoices i where i.bill_payer_id = p_bill_payer_id and i.status = 'sent'), 0)
    - coalesce((select sum(a.amount) from fee_payment_allocations a where a.bill_payer_id = p_bill_payer_id and a.invoice_id is null and a.reversed_at is null), 0)
  , 2);
$$;

-- ---------------------------------------------------------------------------
-- Approve: credit one payment to one family — invoices and/or family credit.
-- p_lines: [{ "invoice_id": "…", "amount": 120.00 }, …]
-- Anything not allocated stays unallocated on the payment. Repeating the same
-- request (double click, retry) returns the first result; a payment that's
-- already approved is never credited again.
-- ---------------------------------------------------------------------------
create or replace function public.approve_fee_payment(
  p_receipt_id uuid,
  p_bill_payer_id uuid,
  p_lines jsonb,
  p_credit numeric,
  p_request_key uuid,
  p_fingerprint text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_prev fee_payment_approvals%rowtype;
  v_r fee_bank_receipts%rowtype;
  v_line jsonb;
  v_inv invoices%rowtype;
  v_amount numeric;
  v_paid numeric;
  v_total numeric := 0;
  v_credit numeric := round(coalesce(p_credit, 0), 2);
  v_before numeric;
  v_after numeric;
  v_approval uuid;
  v_seen uuid[] := '{}';
  v_paid_at timestamptz;
begin
  if not is_fees_approver() then
    raise exception 'fees_not_authorised';
  end if;
  select * into v_prev from fee_payment_approvals where request_key = p_request_key;
  if found then
    return jsonb_build_object('status', 'already_done', 'approval_id', v_prev.id, 'balance_before', v_prev.balance_before, 'balance_after', v_prev.balance_after);
  end if;

  select * into v_r from fee_bank_receipts where id = p_receipt_id for update;
  if not found then
    raise exception 'fees_receipt_missing';
  end if;
  if v_r.state = 'approved' then
    return jsonb_build_object('status', 'already_approved', 'approval_id', v_r.approval_id);
  end if;
  if v_r.state <> 'pending' then
    return jsonb_build_object('status', 'not_pending');
  end if;
  if v_r.direction <> 'in' or v_r.is_transfer or coalesce(v_r.xero_status, 'AUTHORISED') in ('DELETED', 'VOIDED') then
    return jsonb_build_object('status', 'not_a_receipt');
  end if;
  if v_r.fingerprint is distinct from p_fingerprint then
    return jsonb_build_object('status', 'changed');
  end if;
  if not exists (select 1 from bill_payers where id = p_bill_payer_id) then
    raise exception 'fees_family_missing';
  end if;
  if v_credit < 0 then
    raise exception 'fees_bad_amount';
  end if;

  v_before := fees_family_balance(p_bill_payer_id);

  -- Check every line before writing anything.
  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_amount := round((v_line->>'amount')::numeric, 2);
    if v_amount is null or v_amount <= 0 then
      raise exception 'fees_bad_amount';
    end if;
    if (v_line->>'invoice_id')::uuid = any(v_seen) then
      raise exception 'fees_invoice_twice';
    end if;
    v_seen := v_seen || (v_line->>'invoice_id')::uuid;
    select * into v_inv from invoices where id = (v_line->>'invoice_id')::uuid for update;
    if not found or v_inv.bill_payer_id <> p_bill_payer_id then
      raise exception 'fees_invoice_not_family';
    end if;
    if v_inv.status <> 'sent' then
      raise exception 'fees_invoice_not_open';
    end if;
    select coalesce(sum(amount), 0) into v_paid from fee_payment_allocations where invoice_id = v_inv.id and reversed_at is null;
    if v_amount > round(v_inv.total_due - v_paid, 2) then
      raise exception 'fees_more_than_owed';
    end if;
    v_total := v_total + v_amount;
  end loop;
  if v_total + v_credit <= 0 then
    raise exception 'fees_nothing_allocated';
  end if;
  if v_total + v_credit > v_r.amount then
    raise exception 'fees_more_than_payment';
  end if;

  insert into fee_payment_approvals (receipt_id, bill_payer_id, kind, receipt_amount, allocated_total, credit_amount, unallocated_amount,
    balance_before, receipt_fingerprint, request_key, approved_by)
  values (v_r.id, p_bill_payer_id, 'allocate', v_r.amount, round(v_total, 2), v_credit, round(v_r.amount - v_total - v_credit, 2),
    v_before, v_r.fingerprint, p_request_key, auth.uid())
  returning id into v_approval;

  v_paid_at := (v_r.txn_date + time '12:00') at time zone 'Pacific/Auckland';
  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_amount := round((v_line->>'amount')::numeric, 2);
    insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date)
    values (v_approval, p_bill_payer_id, (v_line->>'invoice_id')::uuid, v_amount, v_r.txn_date);
    -- Fully paid now? Mark the invoice paid (on the payment's date).
    select coalesce(sum(amount), 0) into v_paid from fee_payment_allocations where invoice_id = (v_line->>'invoice_id')::uuid and reversed_at is null;
    update invoices set status = 'paid', paid_at = v_paid_at
     where id = (v_line->>'invoice_id')::uuid and status = 'sent' and round(total_due - v_paid, 2) <= 0;
  end loop;
  if v_credit > 0 then
    insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date)
    values (v_approval, p_bill_payer_id, null, v_credit, v_r.txn_date);
  end if;

  v_after := fees_family_balance(p_bill_payer_id);
  update fee_payment_approvals set balance_after = v_after where id = v_approval;
  update fee_bank_receipts
     set state = 'approved', approval_id = v_approval, decided_by = auth.uid(), decided_at = now(),
         approved_fingerprint = fingerprint, needs_recheck = false, recheck_reason = null
   where id = v_r.id;

  return jsonb_build_object('status', 'approved', 'approval_id', v_approval, 'balance_before', v_before, 'balance_after', v_after,
    'allocated', round(v_total, 2), 'credit', v_credit, 'unallocated', round(v_r.amount - v_total - v_credit, 2));
end $$;

-- ---------------------------------------------------------------------------
-- Link: the payment was already recorded by hand in Earlydesk (an invoice
-- marked paid, or an income entry). Ties them together; credits nothing.
-- ---------------------------------------------------------------------------
create or replace function public.link_fee_payment(
  p_receipt_id uuid,
  p_kind text,
  p_target_id uuid,
  p_request_key uuid,
  p_fingerprint text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_prev fee_payment_approvals%rowtype;
  v_r fee_bank_receipts%rowtype;
  v_payer uuid;
  v_approval uuid;
  v_bal numeric;
begin
  if not is_fees_approver() then
    raise exception 'fees_not_authorised';
  end if;
  select * into v_prev from fee_payment_approvals where request_key = p_request_key;
  if found then
    return jsonb_build_object('status', 'already_done', 'approval_id', v_prev.id);
  end if;
  select * into v_r from fee_bank_receipts where id = p_receipt_id for update;
  if not found then
    raise exception 'fees_receipt_missing';
  end if;
  if v_r.state = 'approved' then
    return jsonb_build_object('status', 'already_approved', 'approval_id', v_r.approval_id);
  end if;
  if v_r.state <> 'pending' then
    return jsonb_build_object('status', 'not_pending');
  end if;
  if v_r.fingerprint is distinct from p_fingerprint then
    return jsonb_build_object('status', 'changed');
  end if;

  if p_kind = 'invoice' then
    select bill_payer_id into v_payer from invoices where id = p_target_id and status = 'paid';
    if v_payer is null then
      raise exception 'fees_link_target_missing';
    end if;
  elsif p_kind = 'income' then
    if not exists (select 1 from finance_income where id = p_target_id) then
      raise exception 'fees_link_target_missing';
    end if;
  else
    raise exception 'fees_link_kind';
  end if;
  v_bal := case when v_payer is null then null else fees_family_balance(v_payer) end;

  insert into fee_payment_approvals (receipt_id, bill_payer_id, kind, linked_invoice_id, linked_income_id, receipt_amount,
    balance_before, balance_after, receipt_fingerprint, request_key, approved_by, unallocated_amount)
  values (v_r.id, v_payer, case when p_kind = 'invoice' then 'link_invoice' else 'link_income' end,
    case when p_kind = 'invoice' then p_target_id end, case when p_kind = 'income' then p_target_id end,
    v_r.amount, v_bal, v_bal, v_r.fingerprint, p_request_key, auth.uid(), 0)
  returning id into v_approval;
  update fee_bank_receipts
     set state = 'approved', approval_id = v_approval, decided_by = auth.uid(), decided_at = now(),
         approved_fingerprint = fingerprint, needs_recheck = false, recheck_reason = null
   where id = v_r.id;
  return jsonb_build_object('status', 'linked', 'approval_id', v_approval);
end $$;

-- ---------------------------------------------------------------------------
-- Reverse a mistake. The approval stays in the history, marked reversed;
-- invoices it paid become unpaid again (by the amounts it paid), and the
-- payment goes back to awaiting a decision.
-- ---------------------------------------------------------------------------
create or replace function public.reverse_fee_payment(p_approval_id uuid, p_reason text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_a fee_payment_approvals%rowtype;
  v_alloc record;
  v_after numeric;
begin
  if not is_fees_approver() then
    raise exception 'fees_not_authorised';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'fees_reason_required';
  end if;
  select * into v_a from fee_payment_approvals where id = p_approval_id for update;
  if not found then
    raise exception 'fees_approval_missing';
  end if;
  if v_a.reversed_at is not null then
    return jsonb_build_object('status', 'already_reversed');
  end if;

  update fee_payment_approvals set reversed_at = now(), reversed_by = auth.uid(), reversal_reason = left(btrim(p_reason), 500) where id = v_a.id;
  for v_alloc in select * from fee_payment_allocations where approval_id = v_a.id and reversed_at is null loop
    update fee_payment_allocations set reversed_at = now() where id = v_alloc.id;
    if v_alloc.invoice_id is not null then
      -- Paid by matched payments → owed again once one is taken away.
      update invoices set status = 'sent', paid_at = null
       where id = v_alloc.invoice_id and status = 'paid'
         and exists (select 1 from fee_payment_allocations where invoice_id = v_alloc.invoice_id)
         and round(total_due - coalesce((select sum(amount) from fee_payment_allocations where invoice_id = v_alloc.invoice_id and reversed_at is null), 0), 2) > 0;
    end if;
  end loop;
  update fee_bank_receipts
     set state = 'pending', approval_id = null, decided_by = auth.uid(), decided_at = now(),
         approved_fingerprint = null, needs_recheck = false, recheck_reason = null
   where id = v_a.receipt_id and approval_id = v_a.id;
  v_after := case when v_a.bill_payer_id is null then null else fees_family_balance(v_a.bill_payer_id) end;
  return jsonb_build_object('status', 'reversed', 'balance_after', v_after);
end $$;

-- Not fees / restore (only between "awaiting a decision" and "not fees").
create or replace function public.set_fee_receipt_not_fees(p_receipt_id uuid, p_not_fees boolean, p_reason text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_state text;
begin
  if not is_fees_approver() then
    raise exception 'fees_not_authorised';
  end if;
  select state into v_state from fee_bank_receipts where id = p_receipt_id for update;
  if v_state is null then
    raise exception 'fees_receipt_missing';
  end if;
  if p_not_fees and v_state = 'pending' then
    update fee_bank_receipts set state = 'not_fees', not_fees_reason = nullif(left(btrim(coalesce(p_reason, '')), 300), ''), decided_by = auth.uid(), decided_at = now() where id = p_receipt_id;
  elsif not p_not_fees and v_state = 'not_fees' then
    update fee_bank_receipts set state = 'pending', not_fees_reason = null, decided_by = auth.uid(), decided_at = now() where id = p_receipt_id;
  elsif v_state = 'approved' then
    return jsonb_build_object('status', 'approved_first_reverse');
  end if;
  return jsonb_build_object('status', 'ok', 'state', (select state from fee_bank_receipts where id = p_receipt_id));
end $$;

-- "I've checked the change in Xero and the approval still stands."
create or replace function public.keep_fee_payment_after_change(p_receipt_id uuid)
returns jsonb
language plpgsql
set search_path = public
as $$
begin
  if not is_fees_approver() then
    raise exception 'fees_not_authorised';
  end if;
  update fee_bank_receipts set needs_recheck = false, recheck_reason = null, approved_fingerprint = fingerprint
   where id = p_receipt_id and state = 'approved' and needs_recheck;
  return jsonb_build_object('status', 'ok');
end $$;

-- ---------------------------------------------------------------------------
-- Access. Bank receipts (a mixed-use account) and syncs: the authorised
-- approver only. Approvals and allocations: readable by anyone signed in, so
-- statements and balances show payments; changed only through the functions.
-- ---------------------------------------------------------------------------
alter table public.fee_bank_receipts enable row level security;
alter table public.fee_payment_syncs enable row level security;
alter table public.fee_payment_approvals enable row level security;
alter table public.fee_payment_allocations enable row level security;

drop policy if exists fee_bank_receipts_approver on public.fee_bank_receipts;
create policy fee_bank_receipts_approver on public.fee_bank_receipts for all to authenticated using (public.is_fees_approver()) with check (public.is_fees_approver());
drop policy if exists fee_payment_syncs_approver on public.fee_payment_syncs;
create policy fee_payment_syncs_approver on public.fee_payment_syncs for all to authenticated using (public.is_fees_approver()) with check (public.is_fees_approver());
drop policy if exists fee_payment_approvals_read on public.fee_payment_approvals;
create policy fee_payment_approvals_read on public.fee_payment_approvals for select to authenticated using (true);
drop policy if exists fee_payment_approvals_write on public.fee_payment_approvals;
create policy fee_payment_approvals_write on public.fee_payment_approvals for all to authenticated using (public.is_fees_approver()) with check (public.is_fees_approver());
drop policy if exists fee_payment_allocations_read on public.fee_payment_allocations;
create policy fee_payment_allocations_read on public.fee_payment_allocations for select to authenticated using (true);
drop policy if exists fee_payment_allocations_write on public.fee_payment_allocations;
create policy fee_payment_allocations_write on public.fee_payment_allocations for all to authenticated using (public.is_fees_approver()) with check (public.is_fees_approver());

-- History is never deleted through the app.
create or replace function public.fee_history_no_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception 'fees_history_locked: payment history is kept';
end $$;
drop trigger if exists trg_fee_payment_approvals_no_delete on public.fee_payment_approvals;
create trigger trg_fee_payment_approvals_no_delete before delete on public.fee_payment_approvals for each row execute function public.fee_history_no_delete();
drop trigger if exists trg_fee_payment_allocations_no_delete on public.fee_payment_allocations;
create trigger trg_fee_payment_allocations_no_delete before delete on public.fee_payment_allocations for each row execute function public.fee_history_no_delete();

grant execute on function public.approve_fee_payment(uuid, uuid, jsonb, numeric, uuid, text) to authenticated;
grant execute on function public.link_fee_payment(uuid, text, uuid, uuid, text) to authenticated;
grant execute on function public.reverse_fee_payment(uuid, text) to authenticated;
grant execute on function public.set_fee_receipt_not_fees(uuid, boolean, text) to authenticated;
grant execute on function public.keep_fee_payment_after_change(uuid) to authenticated;
grant execute on function public.fees_family_balance(uuid) to authenticated;
revoke execute on function public.approve_fee_payment(uuid, uuid, jsonb, numeric, uuid, text) from anon;
revoke execute on function public.link_fee_payment(uuid, text, uuid, uuid, text) from anon;
revoke execute on function public.reverse_fee_payment(uuid, text) from anon;
revoke execute on function public.set_fee_receipt_not_fees(uuid, boolean, text) from anon;
revoke execute on function public.keep_fee_payment_after_change(uuid) from anon;
