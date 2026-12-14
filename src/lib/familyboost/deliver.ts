import "server-only";
// Sending an approved FamilyBoost statement to the family. Claimed first,
// so two sends at once (or the scheduler and "Send now") can't both send;
// the email service is also given a key so a repeat is ignored. Each
// email is logged in Email history against the family. Failures are kept
// on the statement for you to retry.
import { storedDocuments } from "@/lib/familyboost/documents";
import { FAMILYBOOST_TEMPLATE_KEY, storedFromRow } from "@/lib/familyboost/stored";
import { getInvoiceFromAddress, getResendClient } from "@/lib/email/resend-client";
import { toBase64 } from "@/lib/invoices/pdf";

export type FamilyBoostDelivery = { outcome: "sent" | "skipped" | "failed"; id: string; number: string; family: string; reason?: string; to?: string };

const CLAIM_STALE_MINUTES = 10;

export async function deliverFamilyBoostStatement(supabase: any, id: string, opts: { due?: boolean; retryFailed?: boolean; now?: Date } = {}): Promise<FamilyBoostDelivery> {
  const now = opts.now ?? new Date();
  const { data: row, error } = await supabase.from("familyboost_statements").select("*").eq("id", id).maybeSingle();
  if (error || !row) return { outcome: "skipped", id, number: "Statement", family: "", reason: error ? error.message : "Not found." };
  const st = storedFromRow(row);
  const family = st.snapshot.statement.caregiver.name;
  const base = { id, number: st.number, family };
  if (st.status === "sent") return { ...base, outcome: "skipped", reason: "Already sent." };
  if (st.status === "superseded") return { ...base, outcome: "skipped", reason: "Replaced by a corrected statement." };
  if (opts.due && (!st.scheduledFor || new Date(st.scheduledFor) > now)) return { ...base, outcome: "skipped", reason: "Not due yet." };
  if (st.lastSendError && !opts.retryFailed) return { ...base, outcome: "skipped", reason: "Failed earlier — waiting for a retry." };

  const fail = async (reason: string, attempted = false) => {
    await supabase.from("familyboost_statements").update({ last_send_error: reason, send_claimed_at: null, ...(attempted ? { last_send_attempt_at: now.toISOString() } : {}) }).eq("id", id).eq("status", "approved");
    return { ...base, outcome: "failed" as const, reason };
  };

  // Who it goes to, and whether they want it.
  const [{ data: payer }, prefRes] = await Promise.all([
    supabase.from("bill_payers").select("id, email").eq("id", st.billPayerId).maybeSingle(),
    supabase.from("family_billing_preferences").select("familyboost_statements").eq("bill_payer_id", st.billPayerId).maybeSingle(),
  ]);
  const to = payer?.email?.trim();
  if (!to) return fail("No email address on the family account. Add one, or download the statement and give it to them.");
  if (!prefRes?.error && prefRes?.data?.familyboost_statements === false) return fail("FamilyBoost statements are turned off in their Billing & payment settings.");

  // Claim it.
  const stale = new Date(now.getTime() - CLAIM_STALE_MINUTES * 60_000).toISOString();
  const attempt = st.sendAttempts;
  const { data: claimed, error: claimError } = await supabase
    .from("familyboost_statements")
    .update({ send_claimed_at: now.toISOString(), send_attempts: attempt + 1, last_send_error: null })
    .eq("id", id)
    .eq("status", "approved")
    .eq("send_attempts", attempt)
    .is("sent_at", null)
    .or(`send_claimed_at.is.null,send_claimed_at.lt."${stale}"`)
    .select("id");
  if (claimError) return { ...base, outcome: "skipped", reason: `Couldn't start the send: ${claimError.message}` };
  if (!claimed?.length) return { ...base, outcome: "skipped", reason: "Already sent, being sent, or changed — refresh to see." };

  const docs = storedDocuments(st);
  let deliveryId: string | null = null;
  try {
    const { data, error: sendError } = await getResendClient().emails.send(
      {
        from: getInvoiceFromAddress(),
        to: [to],
        replyTo: st.snapshot.centre.email ?? undefined,
        subject: docs.email.subject,
        html: docs.email.html,
        text: docs.email.text,
        attachments: [{ filename: docs.filename, content: toBase64(docs.pdf) }],
        tags: [{ name: "earlydesk", value: "familyboost" }],
      },
      { idempotencyKey: `earlydesk-familyboost-${id}-${attempt}` }
    );
    if (sendError || !data?.id) return fail(sendError?.message ?? "The email service didn't confirm it.", true);
    deliveryId = data.id;
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err), true);
  }
  const sentAt = new Date().toISOString();
  await supabase
    .from("familyboost_statements")
    .update({ status: "sent", sent_at: sentAt, sent_to_email: to, delivery_id: deliveryId, send_claimed_at: null, last_send_error: null, last_send_attempt_at: sentAt })
    .eq("id", id);
  await supabase.from("email_messages").insert({
    template_key: FAMILYBOOST_TEMPLATE_KEY,
    bill_payer_id: st.billPayerId,
    recipient_name: family,
    recipient_email: to,
    subject: docs.email.subject,
    body: docs.email.html,
    status: "sent",
    sent_at: sentAt,
    provider_message_id: deliveryId,
  });
  return { ...base, outcome: "sent", to };
}

/** For the every-5-minutes scheduler: statements whose scheduled time has passed. */
export async function sendScheduledFamilyBoost(supabase: any, now: Date = new Date()): Promise<{ due: number; sent: string[]; failed: Array<{ number: string; reason: string }> }> {
  const { data, error } = await supabase
    .from("familyboost_statements")
    .select("id")
    .eq("status", "approved")
    .lte("scheduled_for", now.toISOString())
    .is("last_send_error", null)
    .order("scheduled_for", { ascending: true })
    .limit(100);
  // Before 0108: nothing to do.
  if (error) return { due: 0, sent: [], failed: [] };
  const out = { due: (data ?? []).length, sent: [] as string[], failed: [] as Array<{ number: string; reason: string }> };
  for (const r of (data ?? []) as Array<{ id: string }>) {
    const d = await deliverFamilyBoostStatement(supabase, r.id, { due: true, now });
    if (d.outcome === "sent") out.sent.push(d.number);
    else if (d.outcome === "failed") out.failed.push({ number: d.number, reason: d.reason ?? "" });
  }
  return out;
}
