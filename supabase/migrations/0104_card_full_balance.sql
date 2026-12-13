-- 0104: Paying the whole account balance by card.
--
-- Run 0102 first (and 0103). Safe to run more than once. Running it changes
-- no invoice, payment, card payment or balance, and sends nothing.
--
-- Until now a card payment could only pay the invoice its link came from.
-- With this, the payment page also offers "Pay full balance": everything the
-- family owes on their sent invoices (less any credit held), worked out when
-- they press the button.
--
--   card_payments.scope   'invoice' (as before: every existing card payment)
--                         or 'account' (the whole balance). invoice_id is
--                         still the invoice whose link was used.
--   record_card_payment() for an 'account' payment, pays the family's unpaid
--                         sent invoices oldest first, each up to what's owed
--                         on it. Anything left over (the balance went down in
--                         the meantime) is kept as credit and flagged for you,
--                         exactly as an invoice payment already does. Drafts
--                         are never paid. The card fee is never credited.
--                         Invoice-only payments work exactly as before.
--   Refunds need no change: a full refund in Stripe takes the payment back off
--   every invoice it paid.

alter table public.card_payments add column if not exists scope text not null default 'invoice';
alter table public.card_payments drop constraint if exists card_payments_scope_valid;
alter table public.card_payments add constraint card_payments_scope_valid check (scope in ('invoice', 'account'));

create or replace function public.record_card_payment(
  p_session_id text,
  p_payment_intent text,
  p_amount_total_cents bigint,
  p_currency text,
  p_livemode boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cp card_payments%rowtype;
  v_inv invoices%rowtype;
  v_paid numeric;
  v_owed numeric;
  v_to_invoice numeric;
  v_credit numeric;
  v_before numeric;
  v_after numeric;
  v_approval uuid;
  v_today date := (now() at time zone 'Pacific/Auckland')::date;
  v_left numeric;
  v_part numeric;
  v_row record;
begin
  select * into v_cp from card_payments where stripe_session_id = p_session_id for update;
  if not found then
    return jsonb_build_object('status', 'unknown_session');
  end if;
  if v_cp.status in ('paid', 'refunded') then
    return jsonb_build_object('status', 'already_recorded', 'card_payment_id', v_cp.id, 'approval_id', v_cp.approval_id, 'livemode', v_cp.livemode);
  end if;
  if v_cp.livemode is distinct from p_livemode then
    update card_payments set needs_attention = true, attention_reason = 'Stripe reported this payment in a different mode (test/live) from the one it was started in. Nothing was recorded.' where id = v_cp.id;
    return jsonb_build_object('status', 'mode_mismatch', 'card_payment_id', v_cp.id);
  end if;
  if lower(coalesce(p_currency, '')) <> v_cp.currency
     or p_amount_total_cents is distinct from round((v_cp.amount + v_cp.surcharge) * 100)::bigint then
    update card_payments
       set needs_attention = true,
           attention_reason = 'Stripe reported a different amount or currency from the one Earlydesk asked for. Nothing was recorded against the invoice: check this payment in Stripe.',
           stripe_payment_intent = coalesce(stripe_payment_intent, p_payment_intent)
     where id = v_cp.id;
    return jsonb_build_object('status', 'amount_mismatch', 'card_payment_id', v_cp.id);
  end if;

  -- Test mode proves the round trip and stops here.
  if not v_cp.livemode then
    update card_payments
       set status = 'paid', paid_at = now(), paid_total = round(p_amount_total_cents / 100.0, 2),
           stripe_payment_intent = coalesce(stripe_payment_intent, p_payment_intent), to_invoice = 0, to_credit = 0
     where id = v_cp.id;
    return jsonb_build_object('status', 'test_recorded', 'card_payment_id', v_cp.id, 'livemode', false);
  end if;

  v_before := fees_family_balance(v_cp.bill_payer_id);

  insert into fee_payment_approvals (receipt_id, card_payment_id, bill_payer_id, kind, receipt_amount, allocated_total, credit_amount,
    unallocated_amount, balance_before, request_key, approved_by)
  values (null, v_cp.id, v_cp.bill_payer_id, 'card', v_cp.amount, 0, 0, 0, v_before, gen_random_uuid(), null)
  returning id into v_approval;

  if v_cp.scope = 'account' then
    -- The whole account balance: the family's unpaid sent invoices, oldest
    -- first, each up to what is still owed on it.
    v_left := v_cp.amount;
    for v_row in
      select i.id, i.total_due,
             coalesce((select sum(a.amount) from fee_payment_allocations a where a.invoice_id = i.id and a.reversed_at is null), 0) as paid
        from invoices i
       where i.bill_payer_id = v_cp.bill_payer_id and i.status = 'sent'
       order by i.issued_date, i.week_start_date, i.invoice_number
         for update of i
    loop
      exit when v_left <= 0;
      v_part := least(v_left, greatest(round(v_row.total_due - v_row.paid, 2), 0));
      continue when v_part <= 0;
      insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date)
      values (v_approval, v_cp.bill_payer_id, v_row.id, v_part, v_today);
      update invoices set status = 'paid', paid_at = now()
       where id = v_row.id and status = 'sent' and round(total_due - (v_row.paid + v_part), 2) <= 0;
      v_left := round(v_left - v_part, 2);
    end loop;
    v_to_invoice := round(v_cp.amount - v_left, 2);
    v_credit := v_left;
  else
    -- This invoice only.
    select * into v_inv from invoices where id = v_cp.invoice_id for update;
    select coalesce(sum(amount), 0) into v_paid from fee_payment_allocations where invoice_id = v_inv.id and reversed_at is null;
    v_owed := case when v_inv.status = 'sent' then greatest(round(v_inv.total_due - v_paid, 2), 0) else 0 end;
    v_to_invoice := least(v_cp.amount, v_owed);
    v_credit := round(v_cp.amount - v_to_invoice, 2);
    if v_to_invoice > 0 then
      insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date)
      values (v_approval, v_cp.bill_payer_id, v_inv.id, v_to_invoice, v_today);
      update invoices set status = 'paid', paid_at = now()
       where id = v_inv.id and status = 'sent' and round(total_due - (v_paid + v_to_invoice), 2) <= 0;
    end if;
  end if;

  if v_credit > 0 then
    insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date)
    values (v_approval, v_cp.bill_payer_id, null, v_credit, v_today);
  end if;
  update fee_payment_approvals set allocated_total = v_to_invoice, credit_amount = v_credit where id = v_approval;

  v_after := fees_family_balance(v_cp.bill_payer_id);
  update fee_payment_approvals set balance_after = v_after where id = v_approval;
  update card_payments
     set status = 'paid', paid_at = now(), paid_total = round(p_amount_total_cents / 100.0, 2),
         stripe_payment_intent = coalesce(stripe_payment_intent, p_payment_intent), approval_id = v_approval,
         to_invoice = v_to_invoice, to_credit = v_credit,
         needs_attention = v_credit > 0,
         attention_reason = case when v_credit > 0 and v_cp.scope = 'account'
           then 'The family''s balance was lower when this card payment arrived than when they started it (something was paid or changed in between), so $' || to_char(v_credit, 'FM999990.00') || ' was kept as credit on their account. Check whether it should be refunded in Stripe.'
           when v_credit > 0
           then 'This invoice was already paid (or had changed) when the card payment arrived, so $' || to_char(v_credit, 'FM999990.00') || ' was kept as credit on the family''s account. Check whether it should be refunded in Stripe.'
           end
   where id = v_cp.id;

  return jsonb_build_object('status', 'recorded', 'card_payment_id', v_cp.id, 'approval_id', v_approval, 'livemode', true,
    'to_invoice', v_to_invoice, 'to_credit', v_credit, 'balance_before', v_before, 'balance_after', v_after);
end $$;


-- Only the server (Stripe's signed message) can run it.
revoke all on function public.record_card_payment(text, text, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.record_card_payment(text, text, bigint, text, boolean) to service_role;

-- Checks:
--   select scope, count(*) from public.card_payments group by scope;   -- existing ones are all 'invoice'
