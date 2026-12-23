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
import { blockedText } from "@/lib/email-design/photo-words";
import { hasGalleryPhotos, syncEmailPhotoUses } from "@/lib/photos/usage";
import type { ScheduledContent } from "@/lib/email/schedule";
import type { EmailAttachment } from "@/lib/types";
import { renewalProblem } from "@/lib/data/certificate-renewals";
import { firstVisitProblem } from "@/lib/data/first-visit";
import { isFirstVisit } from "@/lib/email-design/model";
import { nzParts } from "@/lib/nz-time";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";
import { isPayParityKind, sameFigures } from "@/lib/pay-parity/email-values";
import { payParityEmailContext, teacherAddressProblem } from "@/lib/data/pay-parity-email";

export type ScheduledEmailRun = { due: number; sent: string[]; failed: Array<{ id: string; reason: string }> };

const BATCH = 30;
const STALE_MINUTES = 10;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const rawField = /\{\{\w+\}\}|\[\[[^\]]*\]\]/;

/** Why a scheduled email mustn't go now (null = fine). Reads only. */
export async function recheckBeforeSending(supabase: any, row: any, groupChildIds: Array<string | null>, now = new Date()): Promise<string | null> {
  const c = row.scheduled_content as ScheduledContent | null;
  if (!c || !row.approved_at) return "It isn't approved any more. Open it, check it and schedule it again.";
  if (!isValidEmail(String(row.recipient_email ?? "").trim())) return `${row.recipient_email || "The address"} isn't a valid email address.`;
  const text = `${c.subject}\n${c.body}\n${c.preview_text ?? ""}\n${c.design ? JSON.stringify(c.design) : ""}`;
  if (rawField.test(text)) return "A personalised field wasn't filled in.";
  if (row.template_key === CERTIFICATE_KEY) {
    if (groupChildIds.length !== 1) return "A practising certificate reminder must go to one teacher only.";
    // Check the approved snapshot being sent, including a send delayed
    // across midnight in New Zealand. Never silently rewrite an approval.
    const problem = await renewalProblem([{ ...row, design: c.design }], supabase, nzParts(now).date);
    if (problem) return problem;
  }
  // First visit invitation: the saved draft (with its links and enquiry) is
  // checked again now. A handbook that's been taken down, a changed form or a
  // closed enquiry holds it for review; what was approved is never rewritten.
  {
    const problem = await firstVisitProblem([row], supabase);
    if (problem) return problem;
  }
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
    if (photos.blocked.length) return blockedText(photos.blocked[0], photos.use, true);
  }
  // Pay parity (0122): the teacher's own address, and exactly the figures it
  // was approved with, worked out again now. Anything different: held.
  if (isPayParityKind(row.reminder_kind)) {
    if (groupChildIds.length !== 1) return "Held for review: a pay parity email goes to one teacher only.";
    const { data: link } = await supabase.from("pay_parity_emails").select("*").eq("email_id", row.id).maybeSingle();
    if (!link) return "Held for review: this pay parity email isn't linked to a teacher and step.";
    const address = await teacherAddressProblem(row.staff_id, row.recipient_email, supabase);
    if (address) return `Held for review: ${address}`;
    const ctx = await payParityEmailContext(row.staff_id, row.reminder_kind, { client: supabase, stepChangeId: link.step_change_id });
    if (!ctx.ok || !ctx.figures || ctx.toStep !== link.to_step || !sameFigures(link.approved_figures, ctx.figures)) {
      return "Held for review: their pay parity figures changed since it was approved. Check the email and approve it again.";
    }
  }
  return null;
}

/** Sends every scheduled email that's due. `now` is passed in for tests. */
export async function sendScheduledEmails(supabase: any, now?: Date): Promise<ScheduledEmailRun> {
  const run: ScheduledEmailRun = { due: 0, sent: [], failed: [] };
  // Freeze the queue at the start, but check each delivery against the actual
  // clock unless a test explicitly supplies a fixed time.
  const started = now ?? new Date();
  const nowIso = started.toISOString();
  const stale = new Date(started.getTime() - STALE_MINUTES * 60_000).toISOString();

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

    const problem = await recheckBeforeSending(supabase, row, groupChildIds, now);
    if (problem) {
      await fail(`Not sent at the scheduled time: ${problem}`);
      // A held pay parity email is taken off the schedule and needs approving
      // again once it's been checked: nothing goes on its own after that.
      if (isPayParityKind(row.reminder_kind) || row.template_key === CERTIFICATE_KEY || (row.design && isFirstVisit(normalizeDesign(row.design)))) {
        await supabase.from("email_messages").update({ scheduled_for: null, scheduled_by: null, scheduled_content: null, approved_at: null, approved_by: null, approved_hash: null }).eq("id", row.id).eq("status", "failed");
      }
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
        // Photos (stage 4): gallery photos in it are recorded as sent, for
        // the person who scheduled it.
        if (c.design && hasGalleryPhotos(c.design)) await syncEmailPhotoUses(supabase, { created_at: row.created_at, created_by: row.created_by ?? null }, { hadGallery: true, actor: row.scheduled_by ?? null });
        // A pay parity step letter: when and to whom it went.
        if (isPayParityKind(row.reminder_kind)) {
          const { data: link } = await supabase.from("pay_parity_emails").select("letter_id").eq("email_id", row.id).maybeSingle();
          if (link?.letter_id) await supabase.from("pay_parity_letters").update({ email_id: row.id, sent_to: row.recipient_email, sent_at: new Date().toISOString() }).eq("id", link.letter_id);
        }
      }
    } catch (e) {
      await fail(e instanceof Error ? e.message : "Something went wrong sending it.");
    }
    if (i < (due ?? []).length - 1) await pause(600);
  }
  return run;
}
