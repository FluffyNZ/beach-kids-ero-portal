-- 0105: Carrying family credit forward onto unpaid invoices.
--
-- Run 0088 to 0104 first. Safe to run more than once. Running it changes no
-- invoice, payment, credit or balance by itself, and sends nothing.
--
-- Until now, money kept as family credit (an overpayment, or a payment
-- approved as credit) just sat beside the invoices: the family's balance
-- was right, but each invoice still showed as unpaid. Now the credit is
-- used up on the family's unpaid sent invoices, oldest first:
--
--   • automatically, the moment an invoice is issued (sent, scheduled, or
--     issued without email), and
--   • when an admin presses "Apply credit" on the family's account.
--
-- How (nothing is deleted or rewritten):
--   The credit entry is marked as used (reversed_at) and new entries for
--   the same approved payment are added against the invoices, with the
--   same payment date, plus a new credit entry for anything left over.
--   Each new entry says which credit it came from (applied_from) and when
--   (applied_at). The family's balance doesn't change, only which invoices
--   the money is on. Reversing the original payment in Match payments, or a
--   refund in Stripe, still takes all of it back, as before.
--
-- Drafts are never paid. No bank line is matched or approved. Nothing in
-- Xero changes.

alter table public.fee_payment_allocations
  add column if not exists applied_from uuid references public.fee_payment_allocations (id) on delete restrict,
  add column if not exists applied_at timestamptz;

create index if not exists idx_fee_payment_allocations_applied_from
  on public.fee_payment_allocations (applied_from) where applied_from is not null;

-- The work itself. Not callable by anyone signed in: only through the two
-- routes below.
create or replace function public.apply_family_credit_now(p_bill_payer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_credit record;
  v_inv record;
  v_left numeric;
  v_part numeric;
  v_applied numeric := 0;
  v_count integer := 0;
begin
  -- One at a time per family, so two issues at once can't use the same credit twice.
  perform pg_advisory_xact_lock(hashtext('earlydesk_apply_credit_' || p_bill_payer_id::text));

  for v_credit in
    select * from fee_payment_allocations
     where bill_payer_id = p_bill_payer_id and invoice_id is null and reversed_at is null
     order by payment_date, created_at
       for update
  loop
    v_left := v_credit.amount;
    for v_inv in
      select i.id, i.total_due,
             coalesce((select sum(a.amount) from fee_payment_allocations a where a.invoice_id = i.id and a.reversed_at is null), 0) as paid
        from invoices i
       where i.bill_payer_id = p_bill_payer_id and i.status = 'sent'
       order by i.issued_date, i.week_start_date, i.invoice_number
         for update of i
    loop
      exit when v_left <= 0;
      v_part := least(v_left, greatest(round(v_inv.total_due - v_inv.paid, 2), 0));
      continue when v_part <= 0;
      if v_left = v_credit.amount then
        -- First use of this credit: mark the credit entry as used.
        update fee_payment_allocations set reversed_at = now() where id = v_credit.id;
      end if;
      insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date, applied_from, applied_at)
      values (v_credit.approval_id, p_bill_payer_id, v_inv.id, v_part, v_credit.payment_date, v_credit.id, now());
      update invoices set status = 'paid', paid_at = now()
       where id = v_inv.id and status = 'sent' and round(total_due - (v_inv.paid + v_part), 2) <= 0;
      v_left := round(v_left - v_part, 2);
      v_applied := v_applied + v_part;
      v_count := v_count + 1;
    end loop;
    if v_left > 0 and v_left < v_credit.amount then
      -- Part used: the rest stays as credit.
      insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date, applied_from, applied_at)
      values (v_credit.approval_id, p_bill_payer_id, null, v_left, v_credit.payment_date, v_credit.id, now());
    end if;
    -- Nothing left to pay: the remaining credit stays as it is.
    exit when v_left > 0;
  end loop;

  return jsonb_build_object('applied', round(v_applied, 2), 'entries', v_count, 'balance_after', fees_family_balance(p_bill_payer_id));
end $$;

revoke all on function public.apply_family_credit_now(uuid) from public, anon, authenticated;
grant execute on function public.apply_family_credit_now(uuid) to service_role;

-- "Apply credit" on a family's account (an admin login, like approving payments).
create or replace function public.apply_family_credit(p_bill_payer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not is_fees_approver() then
    raise exception 'not_allowed: only an admin login can apply family credit';
  end if;
  return apply_family_credit_now(p_bill_payer_id);
end $$;

revoke all on function public.apply_family_credit(uuid) from public, anon;
grant execute on function public.apply_family_credit(uuid) to authenticated, service_role;

-- Automatically when an invoice is issued (draft → sent), whoever or
-- whatever issued it (a person, or the scheduler).
create or replace function public.invoices_apply_credit_on_issue()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if old.status = 'draft' and new.status = 'sent'
     and exists (select 1 from fee_payment_allocations
                  where bill_payer_id = new.bill_payer_id and invoice_id is null and reversed_at is null) then
    perform apply_family_credit_now(new.bill_payer_id);
  end if;
  return null;
end $$;

drop trigger if exists trg_invoices_apply_credit_on_issue on public.invoices;
create trigger trg_invoices_apply_credit_on_issue
  after update of status on public.invoices
  for each row execute function public.invoices_apply_credit_on_issue();

-- Checks (read-only):
--   select count(*) from public.fee_payment_allocations where applied_from is not null;   -- 0 straight after running
--   select count(*) from public.fee_payment_allocations where invoice_id is null and reversed_at is null;   -- credit held now (0 on 14 Dec 2026)
