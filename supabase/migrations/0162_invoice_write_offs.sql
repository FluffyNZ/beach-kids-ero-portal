-- 0162: Writing off a small balance left on an issued invoice.
--
-- Run 0088 to 0161 first (0161 is optional). Safe to run more than once.
-- Running it changes no invoice, payment, credit or balance, and sends nothing.
--
-- A family sometimes pays a few cents or dollars short. Until now the only
-- ways to stop chasing it were wrong: voiding cancels the whole charge, and
-- "Record payment" says money arrived that didn't. A write-off records the
-- truth: this much of the invoice won't be collected, who decided, and why.
--
--   * Only an admin login, only through the two functions below.
--   * Only an issued, unpaid invoice, only the whole of what is left on it,
--     and only up to $20.00.
--   * The invoice becomes Paid. The invoice, its lines and every payment on it
--     are untouched. Nothing is refunded, credited or moved between families.
--   * It can be undone: the invoice is owed again and the record is kept,
--     marked as undone.

create table if not exists public.invoice_write_offs (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete restrict,
  bill_payer_id uuid not null,
  amount numeric(10,2) not null check (amount > 0 and amount <= 20),
  reason text not null check (char_length(btrim(reason)) between 1 and 200),
  request_key uuid not null unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid
);

-- One write-off in force per invoice.
create unique index if not exists idx_invoice_write_offs_active on public.invoice_write_offs (invoice_id) where reversed_at is null;

alter table public.invoice_write_offs enable row level security;
revoke all on public.invoice_write_offs from public, anon;
revoke insert, update, delete, truncate on public.invoice_write_offs from authenticated;
grant select on public.invoice_write_offs to authenticated;
drop policy if exists invoice_write_offs_read on public.invoice_write_offs;
create policy invoice_write_offs_read on public.invoice_write_offs for select to authenticated using ((select public.is_management()));
-- No insert, update or delete policy: changes only through the functions below.

create or replace function public.invoice_write_off(p_invoice_id uuid, p_expected numeric, p_reason text, p_request uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_inv invoices;
  v_paid numeric;
  v_rest numeric;
  v_row invoice_write_offs;
begin
  if not is_fees_approver() then raise exception 'not_allowed: only an admin login can write off a balance'; end if;
  if p_request is null then raise exception 'write_off_invalid: missing request key'; end if;
  -- Pressed twice: the first answer, nothing new.
  select * into v_row from invoice_write_offs where request_key = p_request;
  if found then return jsonb_build_object('status', 'already', 'id', v_row.id, 'amount', v_row.amount); end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 200 then raise exception 'write_off_invalid: give a short reason'; end if;

  select * into v_inv from invoices where id = p_invoice_id for update;
  if not found then raise exception 'write_off_invalid: invoice not found'; end if;
  if v_inv.status <> 'sent' then raise exception 'write_off_not_owed: only an issued, unpaid invoice can have a balance written off'; end if;
  select coalesce(sum(amount), 0) into v_paid from fee_payment_allocations where invoice_id = v_inv.id and reversed_at is null;
  v_rest := round(v_inv.total_due - v_paid, 2);
  if v_rest <= 0 then raise exception 'write_off_not_owed: nothing is left to pay on this invoice'; end if;
  if v_rest > 20 then raise exception 'write_off_too_much: only a balance of $20.00 or less can be written off'; end if;
  if p_expected is null or round(p_expected, 2) <> v_rest then raise exception 'write_off_changed: the balance is now % (refresh and check)', v_rest; end if;

  -- A write-off left over from before a payment on this invoice was reversed no longer applies.
  update invoice_write_offs set reversed_at = now(), reversed_by = auth.uid() where invoice_id = v_inv.id and reversed_at is null;
  insert into invoice_write_offs (invoice_id, bill_payer_id, amount, reason, request_key, created_by)
    values (v_inv.id, v_inv.bill_payer_id, v_rest, btrim(p_reason), p_request, auth.uid())
    returning * into v_row;
  update invoices set status = 'paid', paid_at = now() where id = v_inv.id and status = 'sent';
  return jsonb_build_object('status', 'written_off', 'id', v_row.id, 'amount', v_row.amount);
end $$;

create or replace function public.invoice_write_off_undo(p_write_off_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_row invoice_write_offs;
  v_inv invoices;
begin
  if not is_fees_approver() then raise exception 'not_allowed: only an admin login can undo a write-off'; end if;
  select * into v_row from invoice_write_offs where id = p_write_off_id for update;
  if not found then raise exception 'write_off_invalid: write-off not found'; end if;
  if v_row.reversed_at is not null then return jsonb_build_object('status', 'already', 'id', v_row.id); end if;
  select * into v_inv from invoices where id = v_row.invoice_id for update;
  update invoice_write_offs set reversed_at = now(), reversed_by = auth.uid() where id = v_row.id;
  -- Owed again, unless it has since been voided.
  if v_inv.status = 'paid' then
    update invoices set status = 'sent', paid_at = null where id = v_inv.id;
  end if;
  return jsonb_build_object('status', 'undone', 'id', v_row.id, 'amount', v_row.amount);
end $$;

revoke all on function public.invoice_write_off(uuid, numeric, text, uuid) from public, anon;
revoke all on function public.invoice_write_off_undo(uuid) from public, anon;
grant execute on function public.invoice_write_off(uuid, numeric, text, uuid) to authenticated;
grant execute on function public.invoice_write_off_undo(uuid) to authenticated;

-- Checks (read-only):
--   select count(*) from public.invoice_write_offs;   -- 0 straight after running
