import "server-only";
// Sending an invoice email — one path for "Send now", scheduled sends and
// retries, and the same email and PDF for a test. A send first "claims"
// the invoice in the database (only one claim can win), so the same
// invoice is never emailed twice, and the email service is given a key
// per invoice and attempt so a repeated request is ignored on its side too.

import { getInvoiceById } from "@/lib/data/invoices";
import { getResendClient } from "@/lib/email/resend-client";
import { buildInvoiceDocuments } from "@/lib/invoices/document";
import { toBase64 } from "@/lib/invoices/pdf";
import { CLAIM_STALE_MINUTES, cannotIssue, cannotSend } from "@/lib/invoices/workflow";
import type { Invoice } from "@/lib/types";
import { weekBillingBlock } from "@/lib/data/fee-pauses";
import { holidayFeeError } from "@/lib/fees/pause";

// Either the signed-in user's client or the scheduler's service client.
type Client = any;

export type InvoiceEmail = {
  from: string;
  replyTo?: string;
  subject: string;
  html: string;
  /** Plain-text alternative for mail apps that don't show HTML. */
  text: string;
  attachments: Array<{ filename: string; content: string }>;
};

/** Exactly what the family receives: the designed invoice email, its plain-text version and the PDF. */
export async function buildInvoiceEmail(invoice: Invoice, client?: Client): Promise<InvoiceEmail> {
  return emailOf(await buildInvoiceDocuments(invoice, client));
}

function emailOf(doc: Awaited<ReturnType<typeof buildInvoiceDocuments>>): InvoiceEmail {
  return {
    from: doc.from,
    ...(doc.replyTo ? { replyTo: doc.replyTo } : {}),
    subject: doc.email.subject,
    html: doc.email.html,
    text: doc.email.text,
    attachments: [{ filename: doc.filename, content: toBase64(doc.pdf) }],
  };
}

export type DeliveryResult =
  /** `emailed: false` — the family's invoice emails are off, so it was issued without an email (`to` is empty). */
  | { outcome: "sent"; id: string; number: string; to: string; warning?: string; emailed?: boolean }
  | { outcome: "failed"; id: string; number: string; reason: string }
  | { outcome: "skipped"; id: string; number: string; reason: string };

const clip = (s: string) => (s.length > 900 ? `${s.slice(0, 900)}…` : s);

/**
 * Emails one approved invoice to its family and marks it sent — only if
 * the email service accepted it. `due` limits it to invoices whose
 * scheduled time has passed (the scheduler); `retryFailed` lets a
 * person's Send now / Retry pick up an invoice that failed before.
 */
export async function deliverInvoice(
  client: Client,
  invoiceId: string,
  opts: { due?: boolean; retryFailed?: boolean; now?: Date; /** Issue it (owed from now) without emailing it. */ noEmail?: boolean; /** Automatic posting (p210): never takes an invoice that has a send time. */ auto?: boolean } = {}
): Promise<DeliveryResult> {
  const now = opts.now ?? new Date();
  const invoice = await getInvoiceById(invoiceId, client);
  if (!invoice) return { outcome: "skipped", id: invoiceId, number: "Invoice", reason: "Not found." };
  const number = invoice.invoice_number;
  const blocked = opts.noEmail ? cannotIssue(invoice, now) : cannotSend(invoice, now);
  if (blocked) return { outcome: "skipped", id: invoiceId, number, reason: blocked };
  if (opts.due && (!invoice.scheduled_for || new Date(invoice.scheduled_for) > now)) {
    return { outcome: "skipped", id: invoiceId, number, reason: "Not due yet." };
  }
  if (opts.auto && invoice.scheduled_for) return { outcome: "skipped", id: invoiceId, number, reason: "Scheduled to send, so it's left on its schedule." };
  if (invoice.last_send_error && !opts.retryFailed) {
    return { outcome: "skipped", id: invoiceId, number, reason: "Failed earlier — waiting for a retry." };
  }
  // Weekly fees paused for this week (0160): never claimed, emailed or issued — by a person, a retry or the scheduler.
  const paused = await weekBillingBlock(invoice.week_start_date, client);
  if (paused) return { outcome: "skipped", id: invoiceId, number, reason: paused };

  // Claim it. Only one claim can succeed, so two clicks, two tabs or the
  // scheduler running at the same moment can't send it twice.
  const stale = new Date(now.getTime() - CLAIM_STALE_MINUTES * 60_000).toISOString();
  let claim = client
    .from("invoices")
    .update({ send_claimed_at: now.toISOString(), last_send_attempt_at: now.toISOString() })
    .eq("id", invoiceId)
    .eq("status", "draft")
    .not("approved_at", "is", null)
    .or(`send_claimed_at.is.null,send_claimed_at.lt."${stale}"`);
  if (!opts.retryFailed) claim = claim.is("last_send_error", null);
  // p210: checked again in the claim itself, so a schedule set, moved or cancelled a moment ago still wins.
  // The scheduler only takes an invoice that is still scheduled and due; automatic posting never takes a scheduled one.
  if (opts.due) claim = claim.not("scheduled_for", "is", null).lte("scheduled_for", now.toISOString());
  if (opts.auto) claim = claim.is("scheduled_for", null);
  const { data: claimed, error: claimError } = await claim.select("id");
  if (claimError) return { outcome: "skipped", id: invoiceId, number, reason: holidayFeeError(claimError.message) ?? `Couldn't start the send: ${claimError.message}` };
  if (!claimed || claimed.length === 0) return { outcome: "skipped", id: invoiceId, number, reason: "Already sent, being sent, or changed — refresh to see." };

  // Send what's in the database now (after the claim), not what was on screen.
  const fresh = (await getInvoiceById(invoiceId, client)) ?? invoice;
  const to = fresh.bill_payer_email as string;
  const attempt = fresh.send_attempts ?? 0;

  // Worked out now, just before it goes: the account summary (balance
  // brought forward, payments since the last invoice) and the family's
  // bank reference. The summary is saved with the invoice below.
  let email: InvoiceEmail;
  let doc: Awaited<ReturnType<typeof buildInvoiceDocuments>>;
  try {
    doc = await buildInvoiceDocuments(fresh, client, { forSend: true });
    email = emailOf(doc);
  } catch (err) {
    await client.from("invoices").update({ send_claimed_at: null }).eq("id", invoiceId);
    return { outcome: "skipped", id: invoiceId, number, reason: `Couldn't prepare the email: ${err instanceof Error ? err.message : String(err)}` };
  }
  const summary = fresh.account_summary === undefined ? {} : { account_summary: doc.account };

  // The family's invoice emails are switched off (Billing & payment
  // settings): the invoice is issued — it's owed from now — but not emailed.
  if (fresh.bill_payer_emails_off || opts.noEmail) {
    const { error: issueError } = await client
      .from("invoices")
      .update({ status: "sent", sent_at: new Date().toISOString(), sent_to_email: null, send_claimed_at: null, last_send_error: null, delivery_id: null, ...summary })
      .eq("id", invoiceId)
      .eq("status", "draft");
    if (issueError) {
      await client.from("invoices").update({ send_claimed_at: null }).eq("id", invoiceId);
      return { outcome: "skipped", id: invoiceId, number, reason: `Couldn't issue it: ${issueError.message}` };
    }
    return { outcome: "sent", id: invoiceId, number, to: "", emailed: false, warning: opts.noEmail ? "Issued without an email." : "Invoice emails are off for this family, so it was issued without an email." };
  }

  let accepted: string | null = null;
  try {
    const { data, error } = await getResendClient().emails.send(
      { ...email, to: [to], tags: [{ name: "earlydesk", value: "invoice" }] },
      { idempotencyKey: `earlydesk-invoice-${invoiceId}-${attempt}` }
    );
    if (error || !data?.id) {
      const reason = clip(error?.message ?? "The email service didn't confirm the email.");
      await client
        .from("invoices")
        .update({ send_claimed_at: null, last_send_error: reason, send_attempts: attempt + 1 })
        .eq("id", invoiceId);
      return { outcome: "failed", id: invoiceId, number, reason };
    }
    accepted = data.id;
  } catch (err) {
    // No answer: it may or may not have gone. The attempt number isn't
    // moved on, so a retry uses the same key and the email service
    // ignores it if the first one did go.
    const reason = clip(`No answer from the email service (${err instanceof Error ? err.message : String(err)}). It may not have been sent — Retry sends it once.`);
    await client.from("invoices").update({ send_claimed_at: null, last_send_error: reason }).eq("id", invoiceId);
    return { outcome: "failed", id: invoiceId, number, reason };
  }

  const { error: markError } = await client
    .from("invoices")
    .update({ status: "sent", sent_at: new Date().toISOString(), sent_to_email: to, send_claimed_at: null, last_send_error: null, delivery_id: accepted, ...summary })
    .eq("id", invoiceId)
    .eq("status", "draft");
  if (markError) {
    // Emailed, but not marked. The claim is left in place so nothing
    // sends it again for a while; a later retry reuses the same key, so
    // the family still only gets one email.
    return { outcome: "sent", id: invoiceId, number, to, warning: `Emailed, but couldn't be marked as sent: ${markError.message}` };
  }
  return { outcome: "sent", id: invoiceId, number, to };
}

/** Emails go out one at a time with a short gap, to stay within the email service's rate limit. */
export const SEND_GAP_MS = 600;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
