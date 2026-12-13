import { NextResponse } from "next/server";
import { handleStripeEvent, type StripeEvent } from "@/lib/card-payments";
import { stripeConfig } from "@/lib/stripe/config";
import { verifyStripeSignature } from "@/lib/stripe/api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Where Stripe tells Earlydesk what happened to a card payment. Nobody is
// signed in, so every message must carry Stripe's signature for the exact
// bytes received; anything else is refused before it is even read. This is
// the only place a card payment is ever recorded.
export async function POST(req: Request) {
  const config = stripeConfig();
  if (!config.ready || !config.webhookSecret) return new NextResponse("Card payments aren't connected.", { status: 503 });
  const raw = await req.text();
  const check = await verifyStripeSignature(raw, req.headers.get("stripe-signature"), config.webhookSecret);
  if (!check.ok) return new NextResponse("Signature not accepted.", { status: 400 });

  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return new NextResponse("Not a Stripe message.", { status: 400 });
  }
  try {
    const outcome = await handleStripeEvent(event);
    return NextResponse.json({ received: true, outcome });
  } catch (e) {
    // Tell Stripe it wasn't dealt with, so it sends the message again later.
    console.error("Stripe webhook failed", event?.type, e instanceof Error ? e.message : e);
    return new NextResponse("Couldn't process this message. Please retry.", { status: 500 });
  }
}
