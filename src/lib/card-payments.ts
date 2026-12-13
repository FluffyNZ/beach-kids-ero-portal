import "server-only";
// Card payments: opening Stripe's payment page for an invoice, and acting
// on Stripe's signed messages afterwards.
//
// The rules this file keeps:
//  • A payment page is only opened on purpose (a button press), for the
//    amount still owed on the invoice at that moment.
//  • One page open per invoice at a time; pressing twice gives the same page.
//  • Nothing is ever marked paid from the browser. Only Stripe's signed
//    message, checked on arrival, records a payment — once.
//  • The card fee is recorded beside the payment, never credited to the family.
//  • Test-mode payments never touch an invoice or a family's balance.
import { createAdminClient } from "@/lib/supabase/admin";
import { getFamilyCredits, getInvoiceById, getInvoicesList } from "@/lib/data/invoices";
import { accountBalances } from "@/lib/finance-ledger";
import { nzTodayDateString } from "@/lib/utils";
import { getPayPage, hasInvoice } from "@/lib/data/pay-page";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { periodOf } from "@/lib/email/weekly-invoice-email";
import { renderCardReceiptEmail } from "@/lib/email/card-receipt-email";
import { getInvoiceFromAddress, getResendClient } from "@/lib/email/resend-client";
import { invoiceBalance } from "@/lib/finance-format";
import { stripeConfig } from "@/lib/stripe/config";
import { createCheckoutSession, expireCheckoutSession, getCheckoutSession, getPaymentDetails } from "@/lib/stripe/api";

const cents = (n: number) => Math.round(n * 100);
const TRY_AGAIN = "We couldn't open the card payment page just now. Please try again in a minute, or pay by bank transfer.";
/** Stripe keeps a payment page open for at least 30 minutes. */
const PAGE_MINUTES = 35;

export type StartCardResult =
  | { ok: true; url: string; reused: boolean }
  | { ok: false; reason: "not_available" | "nothing_to_pay" | "confirming" | "stripe" | "busy"; message: string };

type Viewer = { adminId: string | null; adminEmail: string | null };
/** What a card payment pays: the invoice behind the link, or the family's whole account balance (0104). */
export type CardScope = "invoice" | "account";

/**
 * Opens (or reopens) Stripe's payment page from a payment link: for what's
 * still owed on that invoice, or (`scope` "account") for the family's whole
 * account balance — all their sent invoices, less credit held — worked out
 * now, when they press the button.
 */
export async function startCardPayment(token: string, origin: string, viewer: Viewer, scope: CardScope = "invoice"): Promise<StartCardResult> {
  const config = stripeConfig();
  const page = await getPayPage(token, { viewerAdmin: Boolean(viewer.adminId) });
  if (!hasInvoice(page) || !config.ready || !config.secretKey) return { ok: false, reason: "not_available", message: "Card payments aren't available for this invoice." };
  let amountDollars: number;
  let feeDollars: number;
  if (scope === "account") {
    if (page.state === "void" || !page.full || page.full.amount <= 0) return { ok: false, reason: "nothing_to_pay", message: "There's nothing more to pay on your account." };
    if (!page.full.card) return { ok: false, reason: "not_available", message: "Card payments aren't available for this account." };
    amountDollars = page.full.amount;
    feeDollars = page.full.card.fee;
  } else {
    if (page.state !== "open" || page.amount <= 0) return { ok: false, reason: "nothing_to_pay", message: "There's nothing left to pay on this invoice." };
    if (!page.card) return { ok: false, reason: "not_available", message: "Card payments aren't available for this invoice." };
    amountDollars = page.amount;
    feeDollars = page.card.fee;
  }

  const admin = createAdminClient() as any;
  const livemode = config.mode === "live";
  const amount = cents(amountDollars);
  const fee = cents(feeDollars);
  const now = Date.now();

  // Is a page already open that this one overlaps? For this invoice: any
  // page for it. For the whole balance: any page for this family. And an
  // open whole-balance page overlaps everything the family owes. Only one is
  // kept open, so the same fees can't be paid twice on two pages.
  const { data: familyRows } = await admin.from("card_payments").select("*").eq("bill_payer_id", page.billPayerId).eq("livemode", livemode).in("status", ["created", "open"]);
  const openRows = ((familyRows ?? []) as any[]).filter((row) => scope === "account" || row.invoice_id === page.invoiceId || row.scope === "account");
  for (const row of openRows) {
    // Ask Stripe what state that page is really in, so a family who has just paid on it isn't sent round again.
    // Another press is opening a page right now: let it finish.
    if (row.status === "created" && !row.stripe_session_id && now - new Date(row.created_at).getTime() < 20_000) return { ok: false, reason: "busy", message: "The card payment page is already being opened. Please try again in a moment." };
    const current = row.stripe_session_id ? await getCheckoutSession(config.secretKey, row.stripe_session_id) : null;
    // Stripe can't be reached: don't guess. (A page Stripe no longer knows about is simply gone.)
    if (current && !current.ok && current.status !== 404) return { ok: false, reason: "stripe", message: TRY_AGAIN };
    if (current?.ok && current.data.status === "complete") return { ok: false, reason: "confirming", message: "A card payment for this invoice is being confirmed. Please check back in a minute." };
    const stillOpen = current?.ok === true && current.data.status === "open";
    const fresh = stillOpen && row.status === "open" && row.expires_at && new Date(row.expires_at).getTime() - now > 5 * 60_000;
    if (fresh && isStripeUrl(row.checkout_url) && (row.scope ?? "invoice") === scope && cents(Number(row.amount)) === amount && cents(Number(row.surcharge)) === fee) return { ok: true, url: row.checkout_url, reused: true };
    // Out of date (the balance changed, the other choice was made, or it's about to close): close it at Stripe before opening another.
    if (stillOpen) {
      const closed = await expireCheckoutSession(config.secretKey, row.stripe_session_id);
      if (!closed.ok) return { ok: false, reason: "stripe", message: TRY_AGAIN };
    }
    await admin.from("card_payments").update({ status: "expired" }).eq("id", row.id).in("status", ["created", "open"]);
  }

  const { data: created, error: insertError } = await admin
    .from("card_payments")
    .insert({
      invoice_id: page.invoiceId,
      bill_payer_id: page.billPayerId,
      amount: amount / 100,
      surcharge: fee / 100,
      livemode,
      status: "created",
      created_by: livemode ? null : viewer.adminId,
      test_email: livemode ? null : viewer.adminEmail,
      // Only set for a whole-balance payment, so invoice payments work the same before and after 0104.
      ...(scope === "account" ? { scope } : {}),
    })
    .select("id")
    .single();
  // Two presses at once: the database lets only one through.
  if (insertError || !created) return { ok: false, reason: "busy", message: "The card payment page is already being opened. Please try again in a moment." };

  const expiresAt = Math.floor(now / 1000) + PAGE_MINUTES * 60;
  const session = await createCheckoutSession(config.secretKey, {
    cardPaymentId: created.id,
    invoiceNumber: page.invoiceNumber,
    period: page.period,
    centreName: page.centreName,
    amountCents: amount,
    feeCents: fee,
    scope,
    successUrl: `${origin}/pay/${token}?card=done`,
    cancelUrl: `${origin}/pay/${token}?card=cancelled`,
    expiresAt,
  });
  if (!session.ok || !isStripeUrl(session.data.url) || session.data.livemode !== livemode) {
    await admin.from("card_payments").update({ status: "failed", attention_reason: session.ok ? "Stripe opened the page in the wrong mode." : `Stripe: ${session.message}`.slice(0, 300) }).eq("id", created.id);
    return { ok: false, reason: "stripe", message: TRY_AGAIN };
  }
  await admin
    .from("card_payments")
    .update({ status: "open", stripe_session_id: session.data.id, checkout_url: session.data.url, expires_at: new Date((session.data.expires_at ?? expiresAt) * 1000).toISOString() })
    .eq("id", created.id);
  return { ok: true, url: session.data.url as string, reused: false };
}

/** The browser is only ever sent to Stripe's own payment page. */
function isStripeUrl(url: string | null | undefined): boolean {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" && (u.hostname === "stripe.com" || u.hostname.endsWith(".stripe.com"));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Stripe's messages
// ---------------------------------------------------------------------------

export type StripeEvent = { id: string; type: string; livemode: boolean; data: { object: any } };

/** Acts on one verified message from Stripe. Safe to run again for the same message. Returns a short outcome for the log. */
export async function handleStripeEvent(event: StripeEvent): Promise<string> {
  const config = stripeConfig();
  if (!event?.id || !event.type || !event.data?.object) return "ignored: not an event";
  // A test message can't act on live payments, or the other way round.
  if (config.mode === "off" || Boolean(event.livemode) !== (config.mode === "live")) return "ignored: other mode";
  const admin = createAdminClient() as any;

  // Have we already dealt with this message?
  const logged = await admin.from("stripe_events").insert({ event_id: event.id, type: event.type, livemode: Boolean(event.livemode) });
  if (logged.error) {
    const { data: seen } = await admin.from("stripe_events").select("handled_at, outcome").eq("event_id", event.id).maybeSingle();
    if (seen?.handled_at) return `duplicate: ${seen.outcome ?? "handled"}`;
    if (!seen) throw new Error(`Couldn't record Stripe's message: ${logged.error.message}`);
    // Seen but not finished (it failed part-way): carry on. Recording a payment is itself once-only.
  }

  const outcome = await actOn(event, admin, config.secretKey);
  await admin.from("stripe_events").update({ handled_at: new Date().toISOString(), outcome: outcome.slice(0, 300) }).eq("event_id", event.id);
  return outcome;
}

async function actOn(event: StripeEvent, admin: any, secretKey: string | null): Promise<string> {
  const o = event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      if (o.payment_status !== "paid") return "waiting: not paid yet";
      const pi = typeof o.payment_intent === "string" ? o.payment_intent : o.payment_intent?.id ?? null;
      const { data, error } = await admin.rpc("record_card_payment", {
        p_session_id: o.id,
        p_payment_intent: pi,
        p_amount_total_cents: o.amount_total,
        p_currency: o.currency,
        p_livemode: Boolean(event.livemode),
      });
      if (error) throw new Error(`record_card_payment: ${error.message}`);
      const status = String(data?.status ?? "unknown");
      if (data?.card_payment_id && (status === "recorded" || status === "test_recorded" || status === "already_recorded")) {
        if (pi && secretKey) await saveStripeDetails(admin, secretKey, data.card_payment_id, pi);
        await sendCardReceipt(admin, data.card_payment_id);
      }
      return status;
    }
    case "checkout.session.expired": {
      await admin.from("card_payments").update({ status: "expired" }).eq("stripe_session_id", o.id).in("status", ["created", "open"]);
      return "expired";
    }
    case "checkout.session.async_payment_failed": {
      await admin.from("card_payments").update({ status: "failed" }).eq("stripe_session_id", o.id).in("status", ["created", "open"]);
      return "failed";
    }
    case "charge.succeeded":
    case "charge.updated": {
      // Stripe's own fee can arrive a moment after the payment.
      const pi = typeof o.payment_intent === "string" ? o.payment_intent : null;
      if (!pi || !secretKey) return "ignored";
      const { data: row } = await admin.from("card_payments").select("id, stripe_fee").eq("stripe_payment_intent", pi).maybeSingle();
      if (!row) return "ignored: not ours yet";
      if (row.stripe_fee == null) await saveStripeDetails(admin, secretKey, row.id, pi);
      return "details checked";
    }
    case "charge.refunded": {
      const pi = typeof o.payment_intent === "string" ? o.payment_intent : null;
      if (!pi) return "ignored";
      const { data, error } = await admin.rpc("record_card_refund", { p_payment_intent: pi, p_refunded_cents: o.amount_refunded ?? 0, p_in_full: o.refunded === true });
      if (error) throw new Error(`record_card_refund: ${error.message}`);
      return String(data?.status ?? "unknown");
    }
    case "charge.dispute.created": {
      const pi = typeof o.payment_intent === "string" ? o.payment_intent : null;
      if (!pi) return "ignored";
      await admin
        .from("card_payments")
        .update({ needs_attention: true, attention_reason: "The cardholder's bank has disputed this payment. Answer the dispute in Stripe; Earlydesk has not changed the family's balance." })
        .eq("stripe_payment_intent", pi);
      return "dispute flagged";
    }
    default:
      return "ignored: not used";
  }
}

async function saveStripeDetails(admin: any, secretKey: string, cardPaymentId: string, paymentIntent: string) {
  const d = await getPaymentDetails(secretKey, paymentIntent);
  if (!d) return;
  const patch: Record<string, unknown> = {};
  if (d.feeCents != null) patch.stripe_fee = d.feeCents / 100;
  if (d.netCents != null) patch.stripe_net = d.netCents / 100;
  if (d.brand) patch.card_brand = d.brand;
  if (d.last4) patch.card_last4 = d.last4;
  if (d.country) patch.card_country = d.country;
  if (Object.keys(patch).length) await admin.from("card_payments").update(patch).eq("id", cardPaymentId);
}

/** The "payment received" email. Sent once per payment: to the family for a real payment, and only to the admin who ran it for a test. */
export async function sendCardReceipt(admin: any, cardPaymentId: string): Promise<"sent" | "already" | "skipped" | "failed"> {
  const { data: cp } = await admin.from("card_payments").select("*").eq("id", cardPaymentId).maybeSingle();
  if (!cp || cp.status !== "paid") return "skipped";
  if (cp.receipt_sent_at) return "already";
  const invoice = await getInvoiceById(cp.invoice_id, admin);
  if (!invoice) return "skipped";
  const to = cp.livemode ? invoice.bill_payer_email : cp.test_email;
  if (!to) return "skipped";
  const settings = await getBillingSettings(admin);
  const email = renderCardReceiptEmail({
    greeting: invoice.bill_payer_name.trim().split(/\s+/)[0] || invoice.bill_payer_name,
    centreName: settings.centreName,
    invoiceNumber: invoice.invoice_number,
    period: periodOf(invoice.week_start_date),
    amount: Number(cp.amount),
    fee: Number(cp.surcharge),
    total: Number(cp.paid_total ?? Number(cp.amount) + Number(cp.surcharge)),
    paidAt: cp.paid_at ?? new Date().toISOString(),
    card: cp.card_brand && cp.card_last4 ? `${String(cp.card_brand).replace(/^./, (c: string) => c.toUpperCase())} ending ${cp.card_last4}` : null,
    leftOnInvoice: cp.livemode ? Math.max(0, invoiceBalance(invoice) ?? 0) : null,
    toCredit: Number(cp.to_credit ?? 0),
    scope: cp.scope === "account" ? "account" : "invoice",
    leftOnAccount: cp.scope === "account" && cp.livemode ? await accountLeft(admin, cp.bill_payer_id) : null,
    phone: settings.phone,
    test: !cp.livemode,
  });
  try {
    const { data, error } = await getResendClient().emails.send(
      { from: getInvoiceFromAddress(), ...(settings.email ? { replyTo: settings.email } : {}), to: [to], subject: email.subject, html: email.html, text: email.text, tags: [{ name: "earlydesk", value: cp.livemode ? "card-receipt" : "card-receipt-test" }] },
      { idempotencyKey: `earlydesk-card-receipt-${cp.id}` }
    );
    if (error || !data?.id) return receiptFailed(admin, cp);
  } catch {
    return receiptFailed(admin, cp);
  }
  await admin.from("card_payments").update({ receipt_sent_at: new Date().toISOString() }).eq("id", cp.id).is("receipt_sent_at", null);
  return "sent";
}

/** What the family's account still owes (sent invoices less credit held). */
async function accountLeft(admin: any, billPayerId: string): Promise<number> {
  const [family, credits] = await Promise.all([getInvoicesList({ billPayerId }, admin), getFamilyCredits(billPayerId, admin)]);
  return Math.max(0, accountBalances(family, nzTodayDateString(), credits).net);
}

async function receiptFailed(admin: any, cp: any): Promise<"failed"> {
  // The payment itself is recorded. Flag that the family wasn't told, unless something more important is already flagged.
  if (!cp.needs_attention) {
    await admin.from("card_payments").update({ needs_attention: true, attention_reason: "The payment was recorded, but the confirmation email couldn't be sent. Let the family know their payment arrived." }).eq("id", cp.id);
  }
  return "failed";
}
