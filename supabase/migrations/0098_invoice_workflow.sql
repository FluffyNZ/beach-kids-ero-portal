-- 0098: Approve, schedule and track delivery of weekly invoices.
--
-- Adds fields only. No existing invoice, line, payment or family balance
-- is changed: every existing invoice starts with nothing approved or
-- scheduled, and sent/paid/void invoices are untouched.
--
-- What it enforces:
--   * An invoice can only become "sent" once it has been approved.
--   * Editing an approved (or scheduled) draft — its amounts, dates, note,
--     hold or lines — takes the approval and schedule away, so it has to
--     be approved again.
--   * A draft that's on hold (a fee needs checking) can't be approved.
-- Approved and scheduled invoices stay status 'draft', so they are never
-- counted as owed on statements or balances until actually sent.
--
-- Safe to run more than once.

alter table public.invoices
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users (id) on delete set null,
  add column if not exists scheduled_for timestamptz,
  add column if not exists scheduled_by uuid references auth.users (id) on delete set null,
  add column if not exists send_claimed_at timestamptz,
  add column if not exists send_attempts integer not null default 0,
  add column if not exists last_send_error text,
  add column if not exists last_send_attempt_at timestamptz,
  add column if not exists delivery_id text;

alter table public.invoices drop constraint if exists invoices_last_send_error_len;
alter table public.invoices add constraint invoices_last_send_error_len check (last_send_error is null or char_length(last_send_error) <= 1000);

-- The scheduler looks for approved drafts that are due.
create index if not exists idx_invoices_scheduled_due
  on public.invoices (scheduled_for)
  where status = 'draft' and approved_at is not null and scheduled_for is not null;

create or replace function public.invoices_guard_approval()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  -- Edited while approved: approval and schedule are cleared.
  if new.status = 'draft' and old.status = 'draft' and old.approved_at is not null
     and new.approved_at is not distinct from old.approved_at
     and (new.subtotal is distinct from old.subtotal
       or new.winz_total is distinct from old.winz_total
       or new.total_due is distinct from old.total_due
       or new.issued_date is distinct from old.issued_date
       or new.due_date is distinct from old.due_date
       or new.notes is distinct from old.notes
       or new.bill_payer_id is distinct from old.bill_payer_id
       or new.week_start_date is distinct from old.week_start_date
       or new.hold_reason is distinct from old.hold_reason) then
    new.approved_at := null;
    new.approved_by := null;
    new.scheduled_for := null;
    new.scheduled_by := null;
  end if;

  -- Not approved means not scheduled.
  if new.approved_at is null then
    new.scheduled_for := null;
    new.scheduled_by := null;
  end if;

  if new.approved_at is not null and old.approved_at is null and new.hold_reason is not null then
    raise exception 'invoice_on_hold: recalculate this draft once the held fees are checked, then approve it';
  end if;

  if new.status = 'sent' and old.status = 'draft' and new.approved_at is null then
    raise exception 'invoice_not_approved: approve this invoice before it is sent';
  end if;

  return new;
end $$;

drop trigger if exists trg_invoices_guard_approval on public.invoices;
create trigger trg_invoices_guard_approval
  before update on public.invoices
  for each row execute function public.invoices_guard_approval();

-- A line added, changed or removed on an approved draft clears its approval too.
create or replace function public.invoice_lines_clear_approval()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  target uuid := coalesce(new.invoice_id, old.invoice_id);
begin
  update public.invoices
     set approved_at = null, approved_by = null, scheduled_for = null, scheduled_by = null
   where id = target and status = 'draft' and approved_at is not null;
  return null;
end $$;

drop trigger if exists trg_invoice_lines_clear_approval on public.invoice_line_items;
create trigger trg_invoice_lines_clear_approval
  after insert or update or delete on public.invoice_line_items
  for each row execute function public.invoice_lines_clear_approval();

-- Check (should show 9 new columns and both triggers):
-- select column_name from information_schema.columns where table_name = 'invoices'
--   and column_name in ('approved_at','approved_by','scheduled_for','scheduled_by','send_claimed_at','send_attempts','last_send_error','last_send_attempt_at','delivery_id');
-- select tgname from pg_trigger where tgname in ('trg_invoices_guard_approval','trg_invoice_lines_clear_approval');
