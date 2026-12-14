"use server";

// Schedule send (0110) for quick emails and design emails (and so for
// templates, staff, birthday and other family emails, which are one or the
// other). Scheduling IS the approval: each recipient's finished email is
// worked out now, checked, and kept exactly as approved; the scheduler
// sends that and nothing else. Any later change takes it off the schedule.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getDraftBatch, personalise, tokenValuesFor, type MessageRow } from "@/lib/data/email-hub";
import { managementOnly } from "@/lib/data/profiles";
import { checkScheduleTime, formatNzDateTime } from "@/lib/nz-time";
import { quickFingerprint, type ScheduledContent } from "@/lib/email/schedule";
import { contentFingerprint, normalizeDesign } from "@/lib/email-design/model";
import { designProblems, designToText, fillDesign } from "@/lib/email-design/render";
import { checkDesignPhotos } from "@/lib/email-design/photo-check";
import { isValidEmail } from "@/lib/email-format";

export type ScheduleResult = { success: true; at: string; label: string; count: number } | { success: false; error: string };

const NOT_READY = "Scheduling emails needs the latest database update (migration 0110) to be run in Supabase first.";
const notReady = (m: string) => /scheduled_(for|by|content)|send_claimed_at|send_attempts/i.test(m);

function revalidate() {
  revalidatePath("/email");
  revalidatePath("/email/history");
  revalidatePath("/email/compose");
  revalidatePath("/email/design");
  revalidatePath("/dashboard");
}

async function me(): Promise<{ id: string } | null> {
  const {
    data: { user },
  } = await createClient().auth.getUser();
  return user ? { id: user.id } : null;
}

const unsent = (rows: MessageRow[]) => rows.filter((r) => r.status === "draft" || r.status === "failed");

function checkRecipients(rows: MessageRow[]): string | null {
  const emails = rows.map((r) => r.recipientEmail.trim().toLowerCase());
  if (rows.length === 0) return "This draft couldn't be found. It may have been sent or deleted.";
  if (emails.some((e) => !isValidEmail(e))) return "One of the addresses isn't a valid email address.";
  if (new Set(emails).size !== emails.length) return "An address appears more than once. Remove the duplicate first.";
  return null;
}

async function writeSchedule(rows: Array<{ id: string; content: ScheduledContent }>, at: Date, byId: string, approval: { hash: string; keepApprovedAt?: string | null }) {
  const supabase = createClient();
  const now = new Date().toISOString();
  for (const r of rows) {
    const { error } = await (supabase.from("email_messages") as any)
      .update({
        scheduled_for: at.toISOString(),
        scheduled_by: byId,
        scheduled_content: r.content,
        approved_at: approval.keepApprovedAt ?? now,
        approved_by: byId,
        approved_hash: approval.hash,
        send_claimed_at: null,
        send_attempts: 0,
        last_send_attempt_at: null,
        status: "draft",
        error_message: null,
      })
      .eq("id", r.id)
      .in("status", ["draft", "failed"]);
    if (error) return notReady(error.message) ? NOT_READY : `Couldn't schedule it: ${error.message}`;
  }
  return null;
}

/** Approve and schedule a quick email (one per recipient, personalised). */
export async function scheduleQuickEmail(input: { leadId: string; expectedTotal: number; date: string; time: string }): Promise<ScheduleResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const user = await me();
  if (!user) return { success: false, error: "Please sign in again." };
  const when = checkScheduleTime(input.date, input.time);
  if (!when.ok) return { success: false, error: when.reason };
  const rows = unsent(await getDraftBatch(input.leadId));
  const bad = checkRecipients(rows);
  if (bad) return { success: false, error: bad };
  if (rows.length !== input.expectedTotal) return { success: false, error: "The recipients changed since this was reviewed. Review the email again first." };
  if (rows.some((r) => r.design)) return { success: false, error: "This is a design email: schedule it from the design editor." };

  const prepared: Array<{ id: string; content: ScheduledContent }> = [];
  for (const r of rows) {
    const p = await personalise({ childId: r.childId, enquiryId: r.enquiryId, staffName: r.staffName, recipientName: r.recipientName, birthdayOn: r.reminderKind === "birthday" ? r.reminderDate : null }, r.subject, r.body);
    if (p.missing.length) return { success: false, error: `Fill in the missing details for ${r.recipientName || r.recipientEmail} first.` };
    if (!p.subject.trim()) return { success: false, error: "Add a subject first." };
    prepared.push({ id: r.id, content: { subject: p.subject, body: p.body, design: null, preview_text: null } });
  }
  const hash = quickFingerprint({ subject: rows[0].subject, body: rows[0].body, attachments: rows[0].attachments, recipients: rows.map((r) => r.recipientEmail) });
  const err = await writeSchedule(prepared, when.at, user.id, { hash });
  if (err) return { success: false, error: err };
  revalidate();
  return { success: true, at: when.at.toISOString(), label: formatNzDateTime(when.at), count: rows.length };
}

/** Schedule an approved design email. Like sending, it must be approved
 * exactly as it is now, with every photo ready and allowed. */
export async function scheduleDesignEmail(input: { leadId: string; approvedHash: string; photosConfirmed: boolean; date: string; time: string }): Promise<ScheduleResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const user = await me();
  if (!user) return { success: false, error: "Please sign in again." };
  const when = checkScheduleTime(input.date, input.time);
  if (!when.ok) return { success: false, error: when.reason };
  const rows = unsent(await getDraftBatch(input.leadId));
  const bad = checkRecipients(rows);
  if (bad) return { success: false, error: bad };
  const lead = rows[0];
  if (!lead.design) return { success: false, error: "This isn't a design email." };
  const design = normalizeDesign(lead.design);
  const fp = contentFingerprint({ subject: lead.subject, previewText: lead.previewText ?? "", design, recipients: rows.map((r) => r.recipientEmail) });
  if (!rows.every((r) => r.approvedAt && r.approvedHash === fp) || input.approvedHash !== fp) {
    return { success: false, error: "The email or its recipients changed since it was approved. Approve it again first." };
  }
  const problems = designProblems(design);
  if (problems.length) return { success: false, error: problems[0] };
  const photos = await checkDesignPhotos(createClient(), design, rows.map((r) => r.childId));
  if (photos.blocked.length) return { success: false, error: `${photos.blocked[0].child} doesn't have newsletter photo permission (photo ${photos.blocked[0].photo}). Replace or remove that photo.` };
  if (photos.unknown.length && !input.photosConfirmed) return { success: false, error: "Confirm you've checked permission for everyone in the photos first." };

  const prepared: Array<{ id: string; content: ScheduledContent }> = [];
  for (const r of rows) {
    const values = await tokenValuesFor({ childId: r.childId, enquiryId: r.enquiryId, staffName: r.staffName, recipientName: r.recipientName, birthdayOn: r.reminderKind === "birthday" ? r.reminderDate : null });
    const p = fillDesign(design, r.subject, r.previewText ?? "", values);
    if (p.missing.length) return { success: false, error: `Missing ${p.missing.join(", ").replace(/_/g, " ")} for ${r.recipientName || r.recipientEmail}.` };
    prepared.push({ id: r.id, content: { subject: p.subject, body: designToText(p.design), design: p.design, preview_text: p.previewText } });
  }
  const err = await writeSchedule(prepared, when.at, user.id, { hash: fp, keepApprovedAt: lead.approvedAt });
  if (err) return { success: false, error: err };
  revalidate();
  return { success: true, at: when.at.toISOString(), label: formatNzDateTime(when.at), count: rows.length };
}

/** Takes an email off the schedule (it stays a draft). A quick email's
 * approval was only for the schedule, so it goes too; a design email stays
 * approved until it's changed. */
export async function cancelScheduledEmail(leadId: string): Promise<{ success: true } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const rows = unsent(await getDraftBatch(leadId));
  if (rows.length === 0) return { success: false, error: "This email couldn't be found. It may already have been sent." };
  const design = Boolean(rows[0].design);
  const { error } = await (createClient().from("email_messages") as any)
    .update({ scheduled_for: null, scheduled_by: null, scheduled_content: null, send_claimed_at: null, ...(design ? {} : { approved_at: null, approved_by: null, approved_hash: null }) })
    .in("id", rows.map((r) => r.id))
    .in("status", ["draft", "failed"]);
  if (error) return { success: false, error: notReady(error.message) ? NOT_READY : `Couldn't cancel the schedule: ${error.message}` };
  revalidate();
  return { success: true };
}
