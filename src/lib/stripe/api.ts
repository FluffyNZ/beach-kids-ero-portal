import "server-only";
// The few Stripe calls Earlydesk makes, written directly against Stripe's
// HTTPS API (no package added). Card details never pass through Earlydesk:
// the family types them into Stripe's own page.

const API = "https://api.stripe.com/v1";
/** The Stripe API version Earlydesk is written against. Pinned, so a change
 * to the account's default version can't change how these calls behave.
 * (2026-09-30.endive removed payment_method_types from Checkout.) */
export const STRIPE_API_VERSION = "2026-11-18.endive";

export type StripeError = { ok: false; status: number; code: string | null; message: string };
export type StripeOk<T> = { ok: true; data: T };

/** Stripe's API takes form fields: a[b][0]=c. */
export function formEncode(value: unknown, prefix = "", out: string[] = []): string {
  if (value === null || value === undefined) return out.join("&");
  if (Array.isArray(value)) value.forEach((v, i) => formEncode(v, `${prefix}[${i}]`, out));
  else if (typeof value === "object") Object.entries(value as Record<string, unknown>).forEach(([k, v]) => formEncode(v, prefix ? `${prefix}[${k}]` : k, out));
  else out.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
  return out.join("&");
}

async function call<T>(secretKey: string, method: "GET" | "POST", path: string, body?: Record<string, unknown>, idempotencyKey?: string): Promise<StripeOk<T> | StripeError> {
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Stripe-Version": STRIPE_API_VERSION,
        ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body ? formEncode(body) : undefined,
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as any;
    if (!res.ok || !json || json.error) {
      return { ok: false, status: res.status, code: json?.error?.code ?? null, message: String(json?.error?.message ?? `Stripe answered ${res.status}`) };
    }
    return { ok: true, data: json as T };
  } catch (e) {
    return { ok: false, status: 0, code: null, message: e instanceof Error ? e.message : "Couldn't reach Stripe" };
  }
}

export type CheckoutSession = {
  id: string;
  url: string | null;
  status: "open" | "complete" | "expired" | null;
  payment_status: "paid" | "unpaid" | "no_payment_required" | null;
  payment_intent: string | null;
  amount_total: number | null;
  currency: string | null;
  livemode: boolean;
  expires_at: number | null;
  client_reference_id: string | null;
  metadata: Record<string, string> | null;
};

export type NewCheckout = {
  cardPaymentId: string;
  invoiceNumber: string;
  period: string;
  centreName: string;
  amountCents: number;
  feeCents: number;
  successUrl: string;
  cancelUrl: string;
  /** Seconds since 1970. Stripe needs at least 30 minutes. */
  expiresAt: number;
  /** "account": the family's whole balance (all their sent invoices), not just this invoice. */
  scope?: "invoice" | "account";
};

/** What Earlydesk asks Stripe's payment page to charge. Cards only: Apple Pay and Google Pay are card wallets, so they're included; bank debits and buy-now-pay-later are not. */
export function checkoutSessionFields(n: NewCheckout): Record<string, unknown> {
  const item = (name: string, description: string | null, cents: number) => ({
    quantity: 1,
    price_data: { currency: "nzd", unit_amount: cents, product_data: { name, ...(description ? { description } : {}) } },
  });
  return {
    mode: "payment",
    allowed_payment_method_types: ["card"],
    submit_type: "pay",
    line_items: [
      n.scope === "account"
        ? item("Account balance", `${n.centreName} · all fees owing on your account, including invoice ${n.invoiceNumber}`, n.amountCents)
        : item(`Invoice ${n.invoiceNumber}`, `${n.centreName} · fees for ${n.period}`, n.amountCents),
      ...(n.feeCents > 0 ? [item("Card payment fee", "Charged by the card payment provider. Bank transfer has no fee.", n.feeCents)] : []),
    ],
    success_url: n.successUrl,
    cancel_url: n.cancelUrl,
    client_reference_id: n.cardPaymentId,
    expires_at: n.expiresAt,
    metadata: { card_payment_id: n.cardPaymentId, invoice_number: n.invoiceNumber, scope: n.scope ?? "invoice" },
    payment_intent_data: {
      description: n.scope === "account" ? `${n.centreName} account balance (from invoice ${n.invoiceNumber})` : `${n.centreName} invoice ${n.invoiceNumber}`,
      metadata: { card_payment_id: n.cardPaymentId, invoice_number: n.invoiceNumber, scope: n.scope ?? "invoice" },
    },
  };
}

export const createCheckoutSession = (secretKey: string, n: NewCheckout) =>
  // The same key always returns the same page, so a double click can't make two.
  call<CheckoutSession>(secretKey, "POST", "/checkout/sessions", checkoutSessionFields(n), `earlydesk-checkout-${n.cardPaymentId}`);

export const getCheckoutSession = (secretKey: string, id: string) => call<CheckoutSession>(secretKey, "GET", `/checkout/sessions/${encodeURIComponent(id)}`);

export const expireCheckoutSession = (secretKey: string, id: string) => call<CheckoutSession>(secretKey, "POST", `/checkout/sessions/${encodeURIComponent(id)}/expire`, {});

export type PaymentDetails = { feeCents: number | null; netCents: number | null; brand: string | null; last4: string | null; country: string | null };

/** Stripe's own fee and the card used, once Stripe has them (the fee can arrive a moment after the payment). */
export async function getPaymentDetails(secretKey: string, paymentIntent: string): Promise<PaymentDetails | null> {
  const r = await call<any>(secretKey, "GET", `/payment_intents/${encodeURIComponent(paymentIntent)}?expand[]=latest_charge.balance_transaction`);
  if (!r.ok) return null;
  const charge = r.data?.latest_charge && typeof r.data.latest_charge === "object" ? r.data.latest_charge : null;
  const bt = charge?.balance_transaction && typeof charge.balance_transaction === "object" ? charge.balance_transaction : null;
  const card = charge?.payment_method_details?.card ?? null;
  return {
    feeCents: typeof bt?.fee === "number" ? bt.fee : null,
    netCents: typeof bt?.net === "number" ? bt.net : null,
    brand: typeof card?.brand === "string" ? card.brand : null,
    last4: typeof card?.last4 === "string" ? card.last4 : null,
    country: typeof card?.country === "string" ? card.country : null,
  };
}

// ---------------------------------------------------------------------------
// Checking that a message really came from Stripe.
// Stripe signs "<timestamp>.<exact body>" with the webhook's signing secret
// and sends "t=<timestamp>,v1=<signature>" in the Stripe-Signature header.
// ---------------------------------------------------------------------------

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export async function stripeSignature(payload: string, timestamp: number, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${payload}`))));
}

export type SignatureCheck = { ok: true } | { ok: false; reason: "missing" | "malformed" | "too_old" | "mismatch" };

/** True only for the exact body Stripe signed, within five minutes of when it signed it. */
export async function verifyStripeSignature(rawBody: string, header: string | null, secret: string, now: Date = new Date(), toleranceSeconds = 300): Promise<SignatureCheck> {
  if (!header || !secret) return { ok: false, reason: "missing" };
  let t: number | null = null;
  const given: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t" && /^\d{1,12}$/.test(v)) t = Number(v);
    if (k === "v1" && /^[0-9a-f]{64}$/i.test(v)) given.push(v.toLowerCase());
  }
  if (t === null || given.length === 0) return { ok: false, reason: "malformed" };
  if (Math.abs(Math.floor(now.getTime() / 1000) - t) > toleranceSeconds) return { ok: false, reason: "too_old" };
  const expected = await stripeSignature(rawBody, t, secret);
  for (const sig of given) {
    // Compare every character, so the time taken doesn't hint at how much matched.
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
    if (diff === 0) return { ok: true };
  }
  return { ok: false, reason: "mismatch" };
}
