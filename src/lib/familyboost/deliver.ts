import "server-only";
// Sending an approved FamilyBoost statement to the family.
//
// One way through for everything: Send now, a retry, and the scheduler all
// call deliverFamilyBoostStatement, and scheduling asks the same question
// first (checkToSend). Each time, today's fees, caregiver, address, centre
// details and preferences are read again and compared with what was approved.
// Anything different, or anything that can't be read, holds the email.
//
// Then the statement is claimed, so two sends at once (or the scheduler and
// "Send now") can't both send. The email service is given a key for the
// attempt, and a send we never heard back about keeps its key, so trying
// again can't reach the family twice. Each email is logged in Email history.
import { storedDocuments } from "@/lib/familyboost/documents";
import { FAMILYBOOST_TEMPLATE_KEY, storedFromRow, type StoredStatement } from "@/lib/familyboost/stored";
import { CLAIM_STALE_MINUTES, HELD, safeToRepeat, sendState, UNCONFIRMED } from "@/lib/familyboost/groups";
import { getFamilyBoostQuarter } from "@/lib/data/familyboost";
import { isManagementRole } from "@/lib/access";
import { getInvoiceFromAddress, getResendClient } from "@/lib/email/resend-client";
import { toBase64 } from "@/lib/invoices/pdf";

export type FamilyBoostDelivery = { outcome: "sent" | "skipped" | "held" | "failed" | "unconfirmed"; id: string; number: string; family: string; reason?: string; to?: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Whether an approved statement can be emailed right now, from records read just now. */
export async function checkToSend(supabase: any, st: StoredStatement): Promise<{ ok: true; to: string } | { ok: false; reason: string }> {
  try {
    const data = await getFamilyBoostQuarter(st.quarterKey, { billPayerId: st.billPayerId, client: supabase });
    const row = data?.rows.find((r) => r.billPayerId === st.billPayerId);
    if (!data || !row) return { ok: false, reason: "Earlydesk couldn't read this family's fees, so nothing was sent." };
    if (row.stored?.id !== st.id) return { ok: false, reason: "A newer statement has replaced this one." };
    return row.holds.length ? { ok: false, reason: row.holds.map((h) => h.text).join(" ") } : { ok: true, to: row.email! };
  } catch (e) {
    return { ok: false, reason: `Earlydesk couldn't check this family's fees and preferences (${message(e)}), so nothing was sent.` };
  }
}

/** The person who scheduled it still has to be a manager when it goes. */
async function schedulerAllowed(supabase: any, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const { data, error } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  return !error && isManagementRole(data?.role);
}

const keyPart = (s: string) => Array.from(s.toLowerCase()).reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261).toString(36);

export async function deliverFamilyBoostStatement(supabase: any, id: string, opts: { due?: boolean; retryFailed?: boolean; repeatAnyway?: boolean; now?: Date } = {}): Promise<FamilyBoostDelivery> {
  const now = opts.now ?? new Date();
  const { data: row, error } = await supabase.from("familyboost_statements").select("*").eq("id", id).maybeSingle();
  if (error || !row) return { outcome: "skipped", id, number: "Statement", family: "", reason: error ? error.message : "Not found." };
  const st = storedFromRow(row);
  const family = st.snapshot.statement.caregiver.name;
  const base = { id, number: st.number, family };
  if (st.status === "sent" || st.sentAt) return { ...base, outcome: "skipped", reason: "Already sent." };
  if (st.status === "superseded") return { ...base, outcome: "skipped", reason: "Replaced by a corrected statement." };
  if (opts.due && (!st.scheduledFor || new Date(st.scheduledFor) > now)) return { ...base, outcome: "skipped", reason: "Not due yet." };
  const state = sendState(st, now);
  if (state === "sending") return { ...base, outcome: "skipped", reason: "It's being sent right now. Refresh in a minute to see." };
  if (st.lastSendError && !opts.retryFailed) return { ...base, outcome: "skipped", reason: "Waiting for someone to look at it." };

  const note = (fields: Record<string, unknown>) => supabase.from("familyboost_statements").update(fields).eq("id", id).eq("status", "approved").is("sent_at", null);
  const hold = async (reason: string): Promise<FamilyBoostDelivery> => {
    // The scheduler leaves a note and stops trying; someone pressing Send is told there and then.
    if (opts.due) await note({ last_send_error: HELD + reason });
    return { ...base, outcome: "held", reason };
  };
  const unconfirmed = (reason: string) => ({ ...base, outcome: "unconfirmed" as const, reason });

  // An earlier send that stopped part-way: the family may already have it.
  if (state === "unconfirmed") {
    if (opts.due) {
      await note({ last_send_error: `${UNCONFIRMED}an earlier send stopped part-way, so the family may already have it.`, last_send_attempt_at: st.claimedAt ?? st.lastAttemptAt, send_claimed_at: null, ...(st.claimedAt ? { send_attempts: Math.max(0, st.sendAttempts - 1) } : {}) });
      return unconfirmed("An earlier send stopped part-way.");
    }
    if (!safeToRepeat(st, now) && !opts.repeatAnyway) return unconfirmed("An earlier send was never confirmed and it's more than a day ago. Check with the family first, then choose Send again.");
  }

  if (opts.due && !(await schedulerAllowed(supabase, st.scheduledBy))) return hold("the person who scheduled it isn't a manager in Earlydesk any more. Schedule or send it again.");
  const check = await checkToSend(supabase, st);
  if (!check.ok) return hold(check.reason);
  const { to } = check;

  // Claim it. A repeat of an unconfirmed send keeps its attempt number, and so its key.
  const stale = new Date(now.getTime() - CLAIM_STALE_MINUTES * 60_000).toISOString();
  const repeat = state === "unconfirmed" && safeToRepeat(st, now);
  // Sending again after the day is up takes a fresh number.
  const attempt = repeat ? (st.claimedAt ? Math.max(0, st.sendAttempts - 1) : st.sendAttempts) : st.sendAttempts + (state === "unconfirmed" ? 1 : 0);
  const key = `earlydesk-familyboost-${id}-${attempt}-${keyPart(to)}`;
  const firstTried = repeat ? st.claimedAt ?? st.lastAttemptAt : now.toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from("familyboost_statements")
    .update({ send_claimed_at: now.toISOString(), send_attempts: attempt + 1, last_send_error: null, last_send_attempt_at: firstTried })
    .eq("id", id)
    .eq("status", "approved")
    .eq("send_attempts", st.sendAttempts)
    .is("sent_at", null)
    .or(`send_claimed_at.is.null,send_claimed_at.lt."${stale}"`)
    .select("id");
  if (claimError) return { ...base, outcome: "skipped", reason: `Couldn't start the send: ${claimError.message}` };
  if (!claimed?.length) return { ...base, outcome: "skipped", reason: "Already sent, being sent, or changed. Refresh to see." };

  const failed = async (reason: string): Promise<FamilyBoostDelivery> => {
    await note({ last_send_error: reason, send_claimed_at: null });
    return { ...base, outcome: "failed", reason };
  };
  const unsure = async (why: string): Promise<FamilyBoostDelivery> => {
    // Back to the same attempt, so the next try is recognised as the same email.
    await note({ last_send_error: `${UNCONFIRMED}the email service didn't say whether it went (${why}).`, send_claimed_at: null, send_attempts: attempt });
    return unconfirmed(`The email service didn't say whether it went (${why}).`);
  };

  let docs: ReturnType<typeof storedDocuments>, client: ReturnType<typeof getResendClient>;
  try {
    docs = storedDocuments(st);
    client = getResendClient();
  } catch (err) {
    return failed(message(err));
  }
  const send = () =>
    client.emails.send(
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
      { idempotencyKey: key }
    );
  let deliveryId: string;
  try {
    let res = await send();
    if ((res.error as any)?.name === "rate_limit_exceeded") {
      await new Promise((r) => setTimeout(r, 1100));
      res = await send();
    }
    const e = res.error as { name?: string; message?: string; statusCode?: number | null } | null;
    if (e) return /application_error|internal_server_error|idempotent/.test(e.name ?? "") || Number(e.statusCode) >= 500 ? unsure(e.message ?? "no answer") : failed(e.message ?? "The email service refused it.");
    if (!res.data?.id) return unsure("no confirmation");
    deliveryId = res.data.id;
  } catch (err) {
    return unsure(message(err));
  }

  const sentAt = new Date().toISOString();
  const record = () => supabase.from("familyboost_statements").update({ status: "sent", sent_at: sentAt, sent_to_email: to, delivery_id: deliveryId, send_claimed_at: null, last_send_error: null, last_send_attempt_at: sentAt }).eq("id", id);
  const saved = (await record()).error ? (await record()).error : null;
  const logged = await supabase.from("email_messages").insert({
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
  // It went. If that couldn't be written down the claim stays, and the key stops a second copy.
  return { ...base, outcome: "sent", to, ...(saved ? { reason: "It was sent, but Earlydesk couldn't save that. Check again in ten minutes before resending." } : logged?.error ? { reason: "It was sent, but isn't in Email history." } : {}) };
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
  // Stop in good time and leave the rest for the next run, rather than be cut off part-way through one.
  const started = Date.now();
  for (const r of (data ?? []) as Array<{ id: string }>) {
    if (Date.now() - started > 35_000) break;
    const d = await deliverFamilyBoostStatement(supabase, r.id, { due: true, now });
    if (d.outcome === "sent") out.sent.push(d.number);
    else if (d.outcome !== "skipped") out.failed.push({ number: d.number, reason: d.reason ?? "" });
  }
  return out;
}
