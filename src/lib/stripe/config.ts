import "server-only";
// Whether Stripe is connected, and in which mode. The keys live in Vercel's
// environment variables (never in the database or the code):
//
//   STRIPE_SECRET_KEY       sk_test_… (test mode) or sk_live_… (real money)
//   STRIPE_WEBHOOK_SECRET   whsec_… from the webhook set up in Stripe
//   STRIPE_LIVE_APPROVED    "yes", added only when the centre has approved
//                           taking real card payments. A live key without it
//                           is ignored, so real money can't start by accident.
//
// TEST MODE is for the centre's own checking: only a signed-in admin is
// offered the card option, and a test payment never touches an invoice or
// a family's balance.

export type StripeMode = "off" | "test" | "live";

export type StripeConfig = {
  mode: StripeMode;
  /** Keys present and usable: payments can be started and confirmed. */
  ready: boolean;
  secretKey: string | null;
  webhookSecret: string | null;
  /** What's missing, in plain words, for Settings. */
  problems: string[];
  has: { secretKey: boolean; webhookSecret: boolean; liveApproved: boolean };
};

export function stripeConfig(env: Record<string, string | undefined> = process.env): StripeConfig {
  const key = env.STRIPE_SECRET_KEY?.trim() || null;
  const hook = env.STRIPE_WEBHOOK_SECRET?.trim() || null;
  const liveApproved = env.STRIPE_LIVE_APPROVED?.trim().toLowerCase() === "yes";
  const has = { secretKey: Boolean(key), webhookSecret: Boolean(hook), liveApproved };
  const problems: string[] = [];
  let mode: StripeMode = "off";

  if (!key) problems.push("STRIPE_SECRET_KEY isn't set in Vercel.");
  else if (/^(sk|rk)_test_/.test(key)) mode = "test";
  else if (/^(sk|rk)_live_/.test(key)) {
    if (liveApproved) mode = "live";
    else problems.push("A live Stripe key is set, but live payments haven't been approved (STRIPE_LIVE_APPROVED). It is being ignored.");
  } else problems.push("STRIPE_SECRET_KEY doesn't look like a Stripe secret key (it should start with sk_test_ or sk_live_).");

  if (!hook) problems.push("STRIPE_WEBHOOK_SECRET isn't set in Vercel, so Stripe can't confirm payments to Earlydesk yet.");
  else if (!/^whsec_/.test(hook)) problems.push("STRIPE_WEBHOOK_SECRET doesn't look like a Stripe signing secret (it should start with whsec_).");

  const hookOk = Boolean(hook && /^whsec_/.test(hook));
  return { mode, ready: mode !== "off" && hookOk, secretKey: mode === "off" ? null : key, webhookSecret: hookOk ? hook : null, problems, has };
}
