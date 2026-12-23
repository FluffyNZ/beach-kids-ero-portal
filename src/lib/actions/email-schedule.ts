"use server";

// Schedule send (0110) for quick emails and design emails (and so for
// templates, staff, birthday and other family emails, which are one or the
// other). Scheduling IS the approval: each recipient's finished email is
// worked out now, checked, and kept exactly as approved; the scheduler
// sends that and nothing else. Any later change takes it off the schedule.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getDraftBatch, personalise, tokenValuesFor, type MessageRow } from "@/lib/data/email-hub";
import { renewalProblem } from "@/lib/data/certificate-renewals";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";
import { firstVisitProblem } from "@/lib/data/first-visit";
import { payParityCheck } from "@/lib/data/pay-parity-email";
import { managementOnly } from "@/lib/data/profiles";
import { checkScheduleTime, formatNzDateTime, nzParts } from "@/lib/nz-time";
import { quickFingerprint, type ScheduledContent } from "@/lib/email/schedule";
import { contentFingerprint, normalizeDesign } from "@/lib/email-design/model";
import { designProblems, designToText, fillDesign } from "@/lib/email-design/render";
import { checkDesignPhotos } from "@/lib/email-design/photo-check";
import { blockedText } from "@/lib/email-design/photo-words";
import { hasGalleryPhotos, syncEmailPhotoUses } from "@/lib/photos/usage";
import { isValidEmail } from "@/lib/email-format";
import { birthdayFacts } from "@/lib/data/email";
import { looksLikeBirthdayEmail, occasionName } from "@/lib/email/birthday-occasion";
import { nzTodayDateString } from "@/lib/utils";
import { fmtDate } from "@/lib/finance-format";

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

const birthdayOn = (r: MessageRow, o: BirthdayOccasion | null) => (o && o.rowId === r.id ? o.date : r.reminderKind === "birthday" ? r.reminderDate : null);

const unsent = (rows: MessageRow[]) => rows.filter((r) => r.status === "draft" || r.status === "failed");

function checkRecipients(rows: MessageRow[]): string | null {
  const emails = rows.map((r) => r.recipientEmail.trim().toLowerCase());
  if (rows.length === 0) return "This draft couldn't be found. It may have been sent or deleted.";
  if (emails.some((e) => !isValidEmail(e))) return "One of the addresses isn't a valid email address.";
  if (new Set(emails).size !== emails.length) return "An address appears more than once. Remove the duplicate first.";
  return null;
}

/** The birthday a one-person birthday email is for: that child's or staff
 * member's next birthday from their date of birth (or the birthday it's
 * already linked to). Not a birthday email, more than one recipient, or no
 * date of birth on file: null. */
export type BirthdayOccasion = { date: string; name: string | null; who: "child" | "staff"; personId: string; rowId: string; linked: boolean };

async function findOccasion(rows: MessageRow[], today = nzTodayDateString()): Promise<BirthdayOccasion | null> {
  if (rows.length !== 1) return null;
  const r = rows[0];
  const who = r.childId ? "child" : r.staffId ? "staff" : null;
  const personId = r.childId ?? r.staffId;
  if (!who || !personId) return null;
  const supabase = createClient();
  let reminderDefault: string | null = null;
  if (r.templateKey === CERTIFICATE_KEY) return null;
  if (r.templateKey && !r.reminderKind) {
    const { data, error } = await (supabase.from("email_templates") as any).select("reminder_default").eq("key", r.templateKey).maybeSingle();
    if (!error) reminderDefault = (data as { reminder_default?: string | null } | null)?.reminder_default ?? null;
  }
  if (!looksLikeBirthdayEmail({ templateKey: r.templateKey, templateReminderDefault: reminderDefault, subject: r.subject, reminderKind: r.reminderKind })) return null;
  const { data: person } = await (supabase.from(who === "child" ? "children" : "staff") as any).select("full_name, date_of_birth").eq("id", personId).maybeSingle();
  const dob = (person as { date_of_birth?: string | null } | null)?.date_of_birth ?? null;
  const linkedDate = r.reminderKind === "birthday" ? r.reminderDate : null;
  const { occurrence } = birthdayFacts(dob, today, linkedDate);
  if (!occurrence) return null;
  return { date: occurrence, name: occasionName((person as { full_name?: string } | null)?.full_name), who, personId, rowId: r.id, linked: linkedDate === occurrence };
}

/** Another email (not failed) already linked to this birthday. */
async function occasionTaken(o: BirthdayOccasion): Promise<string | null> {
  if (o.linked) return null;
  const { data } = await (createClient().from("email_messages") as any)
    .select("id, status, sent_at")
    .eq(o.who === "child" ? "child_id" : "staff_id", o.personId)
    .eq("reminder_kind", "birthday")
    .eq("reminder_event_date", o.date)
    .neq("status", "failed")
    .neq("id", o.rowId)
    .limit(1);
  const other = (data ?? [])[0] as { status: string } | undefined;
  return other ? takenMessage(o, other.status) : null;
}

function takenMessage(o: BirthdayOccasion, status: string | null): string {
  const whose = o.name ? `${o.name}'s` : "this";
  return status === "sent"
    ? `A birthday email for ${whose} birthday on ${fmtDate(o.date)} has already been sent.`
    : `There's already a birthday email for ${whose} birthday on ${fmtDate(o.date)}. Open that one from Email (Drafts or Scheduled) instead, or discard one of them.`;
}

const occasionFields = (o: BirthdayOccasion | null, rowId: string) => (o && !o.linked && o.rowId === rowId ? { reminder_kind: "birthday", reminder_event_date: o.date } : {});

/** For "Schedule send": the birthday to suggest (8:00am that day). */
export async function birthdayForSchedule(leadId: string): Promise<{ date: string; name: string | null } | null> {
  const refused = await managementOnly();
  if (refused) return null;
  try {
    const o = await findOccasion(unsent(await getDraftBatch(leadId)));
    return o ? { date: o.date, name: o.name } : null;
  } catch {
    return null;
  }
}

async function writeSchedule(
  rows: Array<{ id: string; content: ScheduledContent; extra?: Record<string, unknown> }>,
  at: Date,
  byId: string,
  approval: { hash: string; keepApprovedAt?: string | null },
  occasion: BirthdayOccasion | null = null,
) {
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
        ...occasionFields(occasion, r.id),
      })
      .eq("id", r.id)
      .in("status", ["draft", "failed"]);
    if (error) {
      if ((error as { code?: string }).code === "23505" && occasion) return takenMessage(occasion, null);
      return notReady(error.message) ? NOT_READY : `Couldn't schedule it: ${error.message}`;
    }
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
  const occasion = await findOccasion(rows);
  const taken = occasion ? await occasionTaken(occasion) : null;
  if (taken) return { success: false, error: taken };

  const prepared: Array<{ id: string; content: ScheduledContent }> = [];
  for (const r of rows) {
    const p = await personalise({ childId: r.childId, enquiryId: r.enquiryId, staffName: r.staffName, recipientName: r.recipientName, birthdayOn: birthdayOn(r, occasion) }, r.subject, r.body);
    if (p.missing.length) return { success: false, error: `Fill in the missing details for ${r.recipientName || r.recipientEmail} first.` };
    if (!p.subject.trim()) return { success: false, error: "Add a subject first." };
    prepared.push({ id: r.id, content: { subject: p.subject, body: p.body, design: null, preview_text: null } });
  }
  const hash = quickFingerprint({ subject: rows[0].subject, body: rows[0].body, attachments: rows[0].attachments, recipients: rows.map((r) => r.recipientEmail) });
  const err = await writeSchedule(prepared, when.at, user.id, { hash }, occasion);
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
  if (photos.blocked.length) return { success: false, error: blockedText(photos.blocked[0], photos.use) };
  if (photos.unknown.length && !input.photosConfirmed) return { success: false, error: "Confirm you've checked permission for everyone in the photos first." };
  // Pay parity (0122): figures and address checked again; held if anything changed since approval.
  const raw = await (createClient().from("email_messages") as any).select("*").in("id", rows.map((r) => r.id));
  if (raw.error || raw.data?.length !== rows.length) return { success: false, error: "Couldn’t verify the draft. Please try again." };
  const renewal = (await renewalProblem(raw.data, undefined, input.date)) ?? (await firstVisitProblem(raw.data));
  if (renewal) return { success: false, error: renewal };
  const pp = await payParityCheck((raw.data ?? []) as any[], "send");
  if (!pp.ok) return { success: false, error: pp.error };
  const occasion = await findOccasion(rows);
  const taken = occasion ? await occasionTaken(occasion) : null;
  if (taken) return { success: false, error: taken };

  const prepared: Array<{ id: string; content: ScheduledContent }> = [];
  for (const r of rows) {
    const values = await tokenValuesFor({ childId: r.childId, enquiryId: r.enquiryId, staffName: r.staffName, recipientName: r.recipientName, birthdayOn: birthdayOn(r, occasion), staffId: r.staffId, reminderKind: r.reminderKind });
    const p = fillDesign(design, r.subject, r.previewText ?? "", values);
    if (p.missing.length) return { success: false, error: `Missing ${p.missing.join(", ").replace(/_/g, " ")} for ${r.recipientName || r.recipientEmail}.` };
    prepared.push({ id: r.id, content: { subject: p.subject, body: designToText(p.design), design: p.design, preview_text: p.previewText } });
  }
  const err = await writeSchedule(prepared, when.at, user.id, { hash: fp, keepApprovedAt: lead.approvedAt }, occasion);
  if (err) return { success: false, error: err };
  if (hasGalleryPhotos(lead.design)) await syncEmailPhotoUses(createClient(), { created_at: lead.createdAt, created_by: lead.createdBy }, { hadGallery: true });
  revalidate();
  return { success: true, at: when.at.toISOString(), label: formatNzDateTime(when.at), count: rows.length };
}

// ---------------------------------------------------------------------------
// Changing a scheduled email (Email redesign, stage 1; migration 0153)
// ---------------------------------------------------------------------------

export type ScheduleState =
  | { state: "scheduled"; at: string; count: number }
  | { state: "sending"; at: string; count: number; sent: number }
  | { state: "none" };

export type ChangeScheduleResult =
  | { success: true; at: string | null; label: string | null; count: number }
  | { success: false; error: string; reason?: "sending" | "changed" | "review" | "not_ready" | "missing" | "bad_time" };

const NOT_READY_0153 = "Changing the time needs the latest database update (migration 0153). Until then, use Cancel schedule & edit, then schedule it again.";
const missingFunction = (e: { code?: string; message?: string } | null) => Boolean(e && (e.code === "PGRST202" || e.code === "42883" || /email_schedule_change/.test(e.message ?? "")));

/** Every copy of the email that was scheduled together with `leadId`,
 * whatever has happened to it since (waiting, sending or sent). Failed
 * copies aren't waiting to send, so they aren't part of it. */
async function scheduledCopies(leadId: string): Promise<Array<{ id: string; status: string; scheduled_for: string; design: unknown; created_at: string; created_by: string | null; template_key: string | null; reminder_kind: string | null }> | null> {
  const supabase = createClient();
  const { data: lead } = await (supabase.from("email_messages") as any).select("id, created_at, created_by, scheduled_for, onboarding_email_id").eq("id", leadId).maybeSingle();
  if (!lead || lead.onboarding_email_id || !lead.scheduled_for) return null;
  let q = (supabase.from("email_messages") as any)
    .select("id, status, scheduled_for, design, created_at, created_by, template_key, reminder_kind")
    .eq("created_at", lead.created_at)
    .eq("scheduled_for", lead.scheduled_for)
    .in("status", ["draft", "sending", "sent"])
    .is("onboarding_email_id", null);
  q = lead.created_by ? q.eq("created_by", lead.created_by) : q.is("created_by", null);
  const { data } = await q;
  return (data ?? []) as any[];
}

/** Where a scheduled email is now: still waiting, part-way through
 * sending (locked), or no longer scheduled. Read-only. */
export async function getScheduleState(leadId: string): Promise<ScheduleState> {
  const refused = await managementOnly();
  if (refused) return { state: "none" };
  const rows = await scheduledCopies(leadId);
  if (!rows || rows.length === 0) return { state: "none" };
  const at = rows[0].scheduled_for;
  const busy = rows.filter((r) => r.status !== "draft").length;
  if (busy) return { state: "sending", at, count: rows.length, sent: rows.filter((r) => r.status === "sent").length };
  return { state: "scheduled", at, count: rows.length };
}

/** Emails whose wording depends on the day they arrive: a new day needs a fresh review. */
const dateBound = (r: { template_key: string | null; reminder_kind: string | null }) =>
  r.template_key === CERTIFICATE_KEY || r.reminder_kind === "birthday" || isPayParityKindName(r.reminder_kind);
const isPayParityKindName = (k: string | null) => typeof k === "string" && k.startsWith("pay_parity_");

function refusal(reason: string | undefined, sent?: number): ChangeScheduleResult {
  if (reason === "sending") return { success: false, reason: "sending", error: `This email has started sending${sent ? ` (${sent} sent so far)` : ""}, so it can't be changed now. It will appear in Sent when it's finished.` };
  if (reason === "changed") return { success: false, reason: "changed", error: "This email changed somewhere else (another tab or person) since you opened it. Nothing was changed here. Reload to see where it is now." };
  if (reason === "bad_time") return { success: false, reason: "bad_time", error: "Choose a time at least 2 minutes from now and no more than 60 days ahead." };
  return { success: false, reason: "missing", error: "This email couldn't be found. It may have been sent or deleted." };
}

/** Cancel ("Return to Drafts" / "Cancel schedule & edit") or move ("Change
 * time") a scheduled email. All of its copies change together, or none do:
 * if the scheduler has started sending it, or it changed elsewhere since
 * `expectedAt` was shown, nothing changes. A time-only change keeps the
 * approved content, unless the email's wording depends on the date and the
 * new time is on a different day: that needs a fresh review. */
export async function changeSchedule(input: { leadId: string; expectedAt: string; action: "cancel" | "reschedule"; date?: string; time?: string }): Promise<ChangeScheduleResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const rows = await scheduledCopies(input.leadId);
  if (!rows || rows.length === 0) return refusal("missing");
  const expected = new Date(input.expectedAt);
  if (Number.isNaN(expected.getTime()) || new Date(rows[0].scheduled_for).getTime() !== expected.getTime()) return refusal("changed");

  let at: Date | null = null;
  if (input.action === "reschedule") {
    const when = checkScheduleTime(input.date ?? "", input.time ?? "");
    if (!when.ok) return { success: false, reason: "bad_time", error: when.reason };
    at = when.at;
    if (rows.some(dateBound) && nzParts(at).date !== nzParts(expected).date) {
      return { success: false, reason: "review", error: "This email's wording depends on the day it arrives, so a new day needs a fresh review. Use Cancel schedule & edit, check it, then schedule it again." };
    }
  }

  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("email_schedule_change", {
    p_ids: rows.map((r) => r.id),
    p_expected_for: expected.toISOString(),
    p_action: input.action,
    p_new_for: at ? at.toISOString() : null,
  });
  if (error && missingFunction(error)) {
    if (input.action === "reschedule") return { success: false, reason: "not_ready", error: NOT_READY_0153 };
    // Before 0153: copy by copy, but never while any copy is sending or sent.
    if (rows.some((r) => r.status !== "draft")) return refusal("sending", rows.filter((r) => r.status === "sent").length);
    const design = Boolean(rows[0].design);
    const { error: e2 } = await (supabase.from("email_messages") as any)
      .update({ scheduled_for: null, scheduled_by: null, scheduled_content: null, send_claimed_at: null, ...(design ? {} : { approved_at: null, approved_by: null, approved_hash: null }) })
      .in("id", rows.map((r) => r.id))
      .eq("status", "draft")
      .eq("scheduled_for", rows[0].scheduled_for);
    if (e2) return { success: false, error: notReady(e2.message) ? NOT_READY : `Couldn't cancel the schedule: ${e2.message}` };
  } else if (error) {
    return { success: false, error: `Couldn't change the schedule: ${error.message}` };
  } else if (!data?.ok) {
    return refusal(data?.reason, Number(data?.sent ?? 0));
  }
  if (input.action === "cancel" && hasGalleryPhotos(rows[0].design)) await syncEmailPhotoUses(createClient(), { created_at: rows[0].created_at, created_by: rows[0].created_by }, { hadGallery: true });
  revalidate();
  return { success: true, at: at ? at.toISOString() : null, label: at ? formatNzDateTime(at) : null, count: rows.length };
}

/** Takes an email off the schedule (it stays a draft). Kept for older
 * callers: uses the time it's scheduled for now as the expected time. */
export async function cancelScheduledEmail(leadId: string, expectedAt?: string): Promise<{ success: true } | { success: false; error: string }> {
  const rows = await scheduledCopies(leadId);
  if (!rows || rows.length === 0) return { success: false, error: "This email couldn't be found. It may already have been sent." };
  const res = await changeSchedule({ leadId, expectedAt: expectedAt ?? rows[0].scheduled_for, action: "cancel" });
  return res.success ? { success: true } : { success: false, error: res.error };
}
