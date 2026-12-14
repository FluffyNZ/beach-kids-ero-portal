import "server-only";
// The scheduler for emails (0110): called every minute by Supabase when a
// scheduled email is due, with nobody logged in. Sends exactly what was
// approved (scheduled_content), one email per recipient, and records it.
//
// Before each send it checks again: still approved and unchanged, the
// child still enrolled, the staff member still here, the address valid,
// no field left unfilled, and every photo still allowed. Anything wrong:
// not sent, marked failed with the reason, for review in Email.
//
// No duplicates: each email is claimed first (status "sending"), and the
// sending service gets an idempotency key for this email and this
// scheduled time, so even a send interrupted half-way can't go twice.

import { buildFamilyEmail } from "@/lib/email/family-email";
import { getResendClient } from "@/lib/email/resend-client";
import { isValidEmail } from "@/lib/email-format";
import { normalizeDesign } from "@/lib/email-design/model";
import { checkDesignPhotos } from "@/lib/email-design/photo-check";
import type { ScheduledContent } from "@/lib/email/schedule";
import type { EmailAttachment } from "@/lib/types";

export type ScheduledEmailRun = { due: number; sent: string[]; failed: Array<{ id: string; reason: string }> };

const BATCH = 30;
const STALE_MINUTES = 10;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const rawField = /\{\{\w+\}\}|\[\[[^\]]*\]\]/;

/** Why a scheduled email mustn't go now (null = fine). Reads only. */
export async function recheckBeforeSending(supabase: any, row: any, groupChildIds: Array<string | null>): Promise<string | null> {
  const c = row.scheduled_content as ScheduledContent | null;
  if (!c || !row.approved_at) return "It isn't approved any more. Open it, check it and schedule it again.";
  if (!isValidEmail(String(row.recipient_email ?? "").trim())) return `${row.recipient_email || "The address"} isn't a valid email address.`;
  const text = `${c.subject}\n${c.body}\n${c.preview_text ?? ""}\n${c.design ? JSON.stringify(c.design) : ""}`;
  if (rawField.test(text)) return "A personalised field wasn't filled in.";
  if (row.child_id) {
    const { data: child } = await supabase.from("children").select("id, status").eq("id", row.child_id).maybeSingle();
    if (!child) return "The child this email is about is no longer on file.";
    if (child.status !== "active") return "The child this email is about isn't enrolled any more.";
  }
  if (row.staff_id) {
    const { data: staff } = await supabase.from("staff").select("id, status").eq("id", row.staff_id).maybeSingle();
    if (!staff || staff.status !== "active") return "This staff member isn't active any more.";
  }
  if (c.design) {
    const photos = await checkDesignPhotos(supabase, normalizeDesign(c.design), groupChildIds);
    if (photos.blocked.length) return `${photos.blocked[0].child} no longer has newsletter photo permission (photo ${photos.blocked[0].photo}).`;
  }
  return null;
}

/** Sends every scheduled email that's due. `now` is passed in for tests. */
export async function sendScheduledEmails(supabase: any, now: Date = new Date()): Promise<ScheduledEmailRun> {
  const run: ScheduledEmailRun = { due: 0, sent: [], failed: [] };
  const nowIso = now.toISOString();
  const stale = new Date(now.getTime() - STALE_MINUTES * 60_000).toISOString();

  // A send that stopped part-way goes back in the queue (same idempotency
  // key, so it can't arrive twice).
  await supabase
    .from("email_messages")
    .update({ status: "draft", send_claimed_at: null })
    .eq("status", "sending")
    .not("scheduled_for", "is", null)
    .lt("send_claimed_at", stale);

  const { data: due, error } = await supabase
    .from("email_messages")
    .select("id")
    .eq("status", "draft")
    .lte("scheduled_for", nowIso)
    .not("scheduled_content", "is", null)
    .not("approved_at", "is", null)
    .order("scheduled_for", { ascending: true })
    .limit(BATCH);
  if (error) throw new Error(`Couldn't read scheduled emails: ${error.message}`);
  run.due = (due ?? []).length;

  for (const [i, d] of ((due ?? []) as Array<{ id: string }>).entries()) {
    // Claim it: only one run can.
    const { data: row } = await supabase
      .from("email_messages")
      .update({ status: "sending", send_claimed_at: nowIso, last_send_attempt_at: nowIso })
      .eq("id", d.id)
      .eq("status", "draft")
      .lte("scheduled_for", nowIso)
      .select("*")
      .maybeSingle();
    if (!row) continue;
    const attempts = Number(row.send_attempts ?? 0) + 1;
    const fail = async (reason: string) => {
      await supabase.from("email_messages").update({ status: "failed", error_message: reason, send_claimed_at: null, send_attempts: attempts }).eq("id", row.id).eq("status", "sending");
      run.failed.push({ id: row.id, reason });
    };

    // The rest of its group (same email, other recipients): for the "own
    // child's photos" rule.
    let groupChildIds: Array<string | null> = [row.child_id ?? null];
    {
      let q = supabase.from("email_messages").select("child_id").eq("created_at", row.created_at);
      q = row.created_by ? q.eq("created_by", row.created_by) : q.is("created_by", null);
      const { data: group } = await q;
      if (group?.length) groupChildIds = (group as any[]).map((g) => g.child_id ?? null);
    }

    const problem = await recheckBeforeSending(supabase, row, groupChildIds);
    if (problem) {
      await fail(`Not sent at the scheduled time: ${problem}`);
      continue;
    }

    const c = row.scheduled_content as ScheduledContent;
    try {
      const message = await buildFamilyEmail(
        { subject: c.subject, body: c.body, attachments: (row.attachments as EmailAttachment[]) ?? [], design: c.design ?? null, previewText: c.preview_text ?? null },
        supabase
      );
      const { data, error: sendError } = await getResendClient().emails.send(
        { ...message, to: row.recipient_email },
        { idempotencyKey: `earlydesk-email-${row.id}-${new Date(row.scheduled_for).getTime()}` }
      );
      if (sendError) {
        await fail(`The sending service refused it: ${sendError.message ?? String(sendError)}`);
      } else {
        // Recorded as sent, with exactly what was sent (History shows this).
        await supabase
          .from("email_messages")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            provider_message_id: data?.id ?? null,
            error_message: null,
            subject: c.subject,
            body: c.body,
            design: c.design ?? null,
            preview_text: c.preview_text ?? null,
            send_claimed_at: null,
            send_attempts: attempts,
          })
          .eq("id", row.id)
          .eq("status", "sending");
        run.sent.push(row.id);
      }
    } catch (e) {
      await fail(e instanceof Error ? e.message : "Something went wrong sending it.");
    }
    if (i < (due ?? []).length - 1) await pause(600);
  }
  return run;
}
