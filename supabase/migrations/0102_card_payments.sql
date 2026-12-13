-- 0102: Card payments through Stripe.
--
-- Run 0101 first. Running this changes no invoice, payment, fee or balance,
-- sends nothing and does not switch card payments on: they stay off until
-- Stripe is connected (keys in Vercel) and the switch in Settings is turned on.
--
-- What it adds
--   card_payments     one row each time someone opens Stripe's payment page
--                     for an invoice: the invoice amount, the card fee added
--                     for the payer (kept separate: it is not a childcare
--                     fee), what Stripe charged, Stripe's own fee, and what
--                     happened (paid, expired, failed, refunded).
--   stripe_events     the messages Stripe has sent, so a repeated message is
--                     never acted on twice.
--   billing_settings  two columns: the card fee rate passed on to the payer
--                     (2.65% + $0.30, Stripe's NZ card price on 13 Dec 2026).
--
-- How a card payment reaches a family's balance
--   Exactly like a matched bank payment: one entry in fee_payment_approvals
--   (kind 'card') and its fee_payment_allocations against the invoice. So
--   balances, statements, the payment page and invoice emails all see it with
--   no other change. Only record_card_payment() writes it, only the server
--   (Stripe's signed message) can run that, and a payment is recorded once
--   however many times the message arrives.
--
--   TEST MODE payments (Stripe test keys) are recorded in card_payments only.
--   They never touch an invoice or a family's balance.
--
-- Changes to existing tables (no existing row is altered)
--   fee_payment_approvals.receipt_id may now be empty, for card payments
--   only: every existing approval keeps its bank line. A new column
--   card_payment_id says which card payment an approval belongs to.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- The card fee passed on to the payer
-- ---------------------------------------------------------------------------
alter table public.billing_settings
  add column if not exists card_fee_percent numeric(5, 3) not null default 2.65,
  add column if not exists card_fee_fixed numeric(6, 2) not null default 0.30;
alter table public.billing_settings drop constraint if exists billing_settings_card_fee_valid;
alter table public.billing_settings add constraint billing_settings_card_fee_valid
  check (card_fee_percent >= 0 and card_fee_percent <= 10 and card_fee_fixed >= 0 and card_fee_fixed <= 5);

-- ---------------------------------------------------------------------------
-- Card payments
-- ---------------------------------------------------------------------------
create table if not exists public.card_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete restrict,
  bill_payer_id uuid not null references public.bill_payers (id) on delete restrict,
  -- What goes against the invoice.
  amount numeric(12, 2) not null,
  -- The card fee added for the payer. Never credited to the family.
  surcharge numeric(12, 2) not null default 0,
  currency text not null default 'nzd',
  -- false = made with Stripe test keys: never touches a balance.
  livemode boolean not null,
  -- created (page being opened) → open (at Stripe) → paid | expired | failed; paid → refunded
  status text not null default 'created',
  stripe_session_id text,
  stripe_payment_intent text,
  checkout_url text,
  expires_at timestamptz,
  -- Test mode only: the admin who started it, and where the test confirmation goes.
  created_by uuid references public.profiles (id) on delete set null,
  test_email text,
  paid_at timestamptz,
  -- What Stripe says it charged, its own fee, and what the centre receives.
  paid_total numeric(12, 2),
  stripe_fee numeric(12, 2),
  stripe_net numeric(12, 2),
  card_brand text,
  card_last4 text,
  card_country text,
  approval_id uuid references public.fee_payment_approvals (id) on delete restrict,
  to_invoice numeric(12, 2),
  to_credit numeric(12, 2),
  refunded_amount numeric(12, 2) not null default 0,
  refunded_at timestamptz,
  needs_attention boolean not null default false,
  attention_reason text,
  receipt_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint card_payments_amount_valid check (amount > 0 and surcharge >= 0),
  constraint card_payments_status_valid check (status in ('created', 'open', 'paid', 'expired', 'failed', 'refunded')),
  constraint card_payments_session_once unique (stripe_session_id),
  constraint card_payments_intent_once unique (stripe_payment_intent)
);
-- One payment page open per invoice at a time (per mode).
create unique index if not exists card_payments_one_open on public.card_payments (invoice_id, livemode) where status in ('created', 'open');
create index if not exists idx_card_payments_invoice on public.card_payments (invoice_id, created_at desc);
create index if not exists idx_card_payments_family on public.card_payments (bill_payer_id, created_at desc);

drop trigger if exists trg_card_payments_updated on public.card_payments;
create trigger trg_card_payments_updated before update on public.card_payments
  for each row execute function public.set_updated_at();

create table if not exists public.stripe_events (
  event_id text primary key,
  type text not null,
  livemode boolean,
  received_at timestamptz not null default now(),
  handled_at timestamptz,
  outcome text
);

-- Managers can see card payments. Nobody signed in can add or change one:
-- only the server does, with Stripe's signed message.
alter table public.card_payments enable row level security;
alter table public.stripe_events enable row level security;
drop policy if exists card_payments_read on public.card_payments;
create policy card_payments_read on public.card_payments
  for select to authenticated
  using ((select public.is_management()));
revoke insert, update, delete on public.card_payments from anon, authenticated;
revoke all on public.stripe_events from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Card payments in the family ledger
-- ---------------------------------------------------------------------------
alter table public.fee_payment_approvals alter column receipt_id drop not null;
alter table public.fee_payment_approvals
  add column if not exists card_payment_id uuid references public.card_payments (id) on delete restrict;
alter table public.fee_payment_approvals drop constraint if exists fee_payment_approvals_kind_valid;
alter table public.fee_payment_approvals add constraint fee_payment_approvals_kind_valid
  check (kind in ('allocate', 'link_invoice', 'link_income', 'card'));
-- A card payment's entry has a card payment and no bank line; every other entry has its bank line.
alter table public.fee_payment_approvals drop constraint if exists fee_payment_approvals_source_valid;
alter table public.fee_payment_approvals add constraint fee_payment_approvals_source_valid
  check ((kind = 'card' and card_payment_id is not null and receipt_id is null)
      or (kind <> 'card' and card_payment_id is null and receipt_id is not null));
create unique index if not exists fee_payment_approvals_card_once
  on public.fee_payment_approvals (card_payment_id) where card_payment_id is not null and reversed_at is null;

-- A card payment is undone by refunding it in Stripe (Earlydesk then records
-- the refund), never by "reverse" in Match payments, so the two can't disagree.
create or replace function public.fee_card_approval_guard()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if old.kind = 'card' and old.reversed_at is null and new.reversed_at is not null
     and coalesce(current_setting('earlydesk.card_refund', true), '') <> 'on' then
    raise exception 'card_payment_refund_in_stripe: refund a card payment in Stripe; Earlydesk records the refund from there';
  end if;
  return new;
end $$;
drop trigger if exists trg_fee_card_approval_guard on public.fee_payment_approvals;
create trigger trg_fee_card_approval_guard before update on public.fee_payment_approvals
  for each row execute function public.fee_card_approval_guard();

-- ---------------------------------------------------------------------------
-- Record a confirmed card payment (called by the server when Stripe's signed
-- message says the payment succeeded). Runs once per payment.
--   • checks the amount Stripe charged is the amount Earlydesk asked for
--   • test mode: marks the test paid and stops (no balance is touched)
--   • live: pays the invoice up to what is still owed on it; anything over
--     (the invoice was paid another way in the meantime) is kept as family
--     credit and flagged for a person to look at
--   • the card fee is never credited to the family
-- ---------------------------------------------------------------------------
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

  select * into v_inv from invoices where id = v_cp.invoice_id for update;
  select coalesce(sum(amount), 0) into v_paid from fee_payment_allocations where invoice_id = v_inv.id and reversed_at is null;
  v_owed := case when v_inv.status = 'sent' then greatest(round(v_inv.total_due - v_paid, 2), 0) else 0 end;
  v_to_invoice := least(v_cp.amount, v_owed);
  v_credit := round(v_cp.amount - v_to_invoice, 2);
  v_before := fees_family_balance(v_cp.bill_payer_id);

  insert into fee_payment_approvals (receipt_id, card_payment_id, bill_payer_id, kind, receipt_amount, allocated_total, credit_amount,
    unallocated_amount, balance_before, request_key, approved_by)
  values (null, v_cp.id, v_cp.bill_payer_id, 'card', v_cp.amount, v_to_invoice, v_credit, 0, v_before, gen_random_uuid(), null)
  returning id into v_approval;

  if v_to_invoice > 0 then
    insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date)
    values (v_approval, v_cp.bill_payer_id, v_inv.id, v_to_invoice, v_today);
    update invoices set status = 'paid', paid_at = now()
     where id = v_inv.id and status = 'sent' and round(total_due - (v_paid + v_to_invoice), 2) <= 0;
  end if;
  if v_credit > 0 then
    insert into fee_payment_allocations (approval_id, bill_payer_id, invoice_id, amount, payment_date)
    values (v_approval, v_cp.bill_payer_id, null, v_credit, v_today);
  end if;

  v_after := fees_family_balance(v_cp.bill_payer_id);
  update fee_payment_approvals set balance_after = v_after where id = v_approval;
  update card_payments
     set status = 'paid', paid_at = now(), paid_total = round(p_amount_total_cents / 100.0, 2),
         stripe_payment_intent = coalesce(stripe_payment_intent, p_payment_intent), approval_id = v_approval,
         to_invoice = v_to_invoice, to_credit = v_credit,
         needs_attention = v_credit > 0,
         attention_reason = case when v_credit > 0
           then 'This invoice was already paid (or had changed) when the card payment arrived, so $' || to_char(v_credit, 'FM999990.00') || ' was kept as credit on the family''s account. Check whether it should be refunded in Stripe.'
           end
   where id = v_cp.id;

  return jsonb_build_object('status', 'recorded', 'card_payment_id', v_cp.id, 'approval_id', v_approval, 'livemode', true,
    'to_invoice', v_to_invoice, 'to_credit', v_credit, 'balance_before', v_before, 'balance_after', v_after);
end $$;

-- ---------------------------------------------------------------------------
-- Record a refund made in Stripe.
--   • refunded in full: the payment is taken back off the invoice (it is owed
--     again) and the history keeps both entries
--   • part refunded: the amount is noted and flagged; Earlydesk doesn't guess
--     how the family's balance should change
-- ---------------------------------------------------------------------------
create or replace function public.record_card_refund(p_payment_intent text, p_refunded_cents bigint, p_in_full boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cp card_payments%rowtype;
  v_alloc record;
  v_refunded numeric := round(coalesce(p_refunded_cents, 0) / 100.0, 2);
begin
  select * into v_cp from card_payments where stripe_payment_intent = p_payment_intent for update;
  if not found then
    return jsonb_build_object('status', 'unknown_payment');
  end if;
  if v_cp.status = 'refunded' then
    return jsonb_build_object('status', 'already_recorded', 'card_payment_id', v_cp.id);
  end if;

  if not v_cp.livemode or v_cp.approval_id is null then
    update card_payments
       set refunded_amount = v_refunded, refunded_at = now(), status = case when p_in_full then 'refunded' else status end
     where id = v_cp.id;
    return jsonb_build_object('status', 'refund_noted', 'card_payment_id', v_cp.id, 'livemode', v_cp.livemode);
  end if;

  if not p_in_full then
    update card_payments
       set refunded_amount = v_refunded, refunded_at = now(), needs_attention = true,
           attention_reason = '$' || to_char(v_refunded, 'FM999990.00') || ' of this card payment was refunded in Stripe. Earlydesk has not changed the family''s balance: check the account and adjust it by hand.'
     where id = v_cp.id;
    return jsonb_build_object('status', 'partial_refund_flagged', 'card_payment_id', v_cp.id);
  end if;

  perform set_config('earlydesk.card_refund', 'on', true);
  update fee_payment_approvals set reversed_at = now(), reversal_reason = 'Refunded in Stripe'
   where id = v_cp.approval_id and reversed_at is null;
  perform set_config('earlydesk.card_refund', 'off', true);
  for v_alloc in select * from fee_payment_allocations where approval_id = v_cp.approval_id and reversed_at is null loop
    update fee_payment_allocations set reversed_at = now() where id = v_alloc.id;
    if v_alloc.invoice_id is not null then
      update invoices set status = 'sent', paid_at = null
       where id = v_alloc.invoice_id and status = 'paid'
         and round(total_due - coalesce((select sum(amount) from fee_payment_allocations where invoice_id = v_alloc.invoice_id and reversed_at is null), 0), 2) > 0;
    end if;
  end loop;
  update card_payments
     set status = 'refunded', refunded_amount = v_refunded, refunded_at = now(), needs_attention = true,
         attention_reason = 'Refunded in Stripe. The payment has been taken back off the invoice, which is owed again.'
   where id = v_cp.id;
  return jsonb_build_object('status', 'refund_recorded', 'card_payment_id', v_cp.id, 'balance_after', fees_family_balance(v_cp.bill_payer_id));
end $$;

-- Only the server (Stripe's signed message) can run these.
revoke all on function public.record_card_payment(text, text, bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.record_card_refund(text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.record_card_payment(text, text, bigint, text, boolean) to service_role;
grant execute on function public.record_card_refund(text, bigint, boolean) to service_role;

-- Checks (all should be 0 straight after running):
-- select count(*) from public.card_payments;
-- select count(*) from public.stripe_events;
-- select count(*) from public.fee_payment_approvals where kind = 'card';
-- And every existing approval still has its bank line (should be 0):
-- select count(*) from public.fee_payment_approvals where kind <> 'card' and receipt_id is null;
