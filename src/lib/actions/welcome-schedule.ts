"use server";

// Scheduled family welcomes (Email redesign, stage 4; migration 0154).
// Management logins only. Saving, testing and previewing never commit a
// send: only "Approve & schedule" does, for this exact draft version, with
// each adult's copy exactly as previewed for the delivery day. A sign-in
// code is never scheduled. Changing the time keeps the approval only when
// every copy reads the same on the new day.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { loadWelcome } from "@/lib/data/onboarding";
import { renderDesignEmail } from "@/lib/email-design/render";
import { checkScheduleTime, formatNzDateTime, nzParts } from "@/lib/nz-time";
import { listNames } from "@/lib/onboarding/welcome";
import { buildWelcomeCopies, changedSinceApproval, fingerprintsOf } from "@/lib/onboarding/scheduled";

const NOT_AUTHORISED = "This needs a manager or admin login.";
const NEEDS_0154 = "Scheduling a welcome needs the latest database update (0154). Approve & send works meanwhile.";
const CODE_REFUSED = "A welcome with a personal sign-in code can't be scheduled: a code only ever goes straight away, to the adult it belongs to. Leave the code out to schedule it, or review and send it now.";

const MESSAGES: Record<string, string> = {
  onboarding_not_authorised: NOT_AUTHORISED,
  onboarding_not_found: "That welcome email couldn't be found.",
  onboarding_changed_elsewhere: "This welcome changed somewhere else (another tab or person). Nothing was changed here. Reload the page to see where it is now.",
  onboarding_not_sendable: "This welcome has already been sent, scheduled or cancelled.",
  onboarding_code_not_scheduled: CODE_REFUSED,
  onboarding_bad_time: "Choose a time at least 2 minutes from now and no more than 60 days ahead.",
  onboarding_already_sending: "It has started sending, so it can't be changed now. Each copy shows here as it goes.",
  onboarding_needs_review: "On the new day the copies would read differently, so they need a fresh review. Use Cancel schedule & edit, check them, then schedule again.",
  onboarding_bad_step: "Only the welcome email can be scheduled.",
};
function friendly(message: string | undefined): string {
  const code = Object.keys(MESSAGES).find((k) => (message ?? "").includes(k));
  if (code) return MESSAGES[code];
  if (/family_onboarding_(schedule|unschedule|reschedule)|scheduled_for|schedule_fingerprints|schema cache|does not exist/i.test(message ?? "")) return NEEDS_0154;
  return `Couldn't do that: ${message ?? "unknown error"}`;
}

function revalidate(childIds: string[] = [], familyId?: string) {
  revalidatePath("/children/welcome");
  revalidatePath("/email/drafts");
  revalidatePath("/email/scheduled");
  revalidatePath("/email/sent");
  if (familyId) revalidatePath(`/finances/clients/${familyId}`);
  for (const id of childIds) revalidatePath(`/children/${id}`);
}

export type WelcomeScheduleCopy = { key: string; name: string; email: string; about: string; fees: boolean; subject: string; html: string; fingerprint: string };
export type WelcomeSchedulePreview =
  | { ok: true; at: string; label: string; day: string; copies: WelcomeScheduleCopy[]; warnings: string[] }
  | { ok: false; error: string };

/** What each adult will see on the delivery day, and anything to check about that day. Read-only. */
export async function previewWelcomeSchedule(input: { emailId: string; date: string; time: string; withCode?: boolean }): Promise<WelcomeSchedulePreview> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  if (input.withCode) return { ok: false, error: CODE_REFUSED };
  const when = checkScheduleTime(input.date, input.time);
  if (!when.ok) return { ok: false, error: when.reason };
  const day = nzParts(when.at).date;
  const { data } = await loadWelcome({ emailId: input.emailId }, { photos: "links", today: day });
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : NOT_AUTHORISED };
  if (!data.scheduleReady) return { ok: false, error: NEEDS_0154 };
  const built = buildWelcomeCopies(data, input.emailId);
  if (!built.ok) return { ok: false, error: `On ${formatNzDateTime(when.at)}: ${built.reason}` };
  return {
    ok: true,
    at: when.at.toISOString(),
    label: formatNzDateTime(when.at),
    day,
    warnings: built.warnings,
    copies: built.copies.map((c) => ({
      key: c.r.key,
      name: c.r.name,
      email: c.r.email,
      about: listNames(c.r.childIds.map((id) => data.details[id]?.name ?? "").filter(Boolean)),
      fees: Boolean(built.e.includeFees && c.r.billing),
      subject: c.copy.subject,
      html: renderDesignEmail(c.copy.design, { subject: c.copy.subject, previewText: c.copy.previewText, logoUrl: data.logoUrl }),
      fingerprint: c.fingerprint,
    })),
  };
}

export type WelcomeScheduleResult = { ok: true; at: string; label: string; count: number } | { ok: false; error: string; changed?: boolean; reason?: "code" | "review" | "sending" | "changed" | "not_ready" };

/** Approve & schedule: this saved version, each copy exactly as previewed for the delivery day. */
export async function scheduleWelcome(input: { emailId: string; version: number; date: string; time: string; fingerprints: Record<string, string>; withCode?: boolean }): Promise<WelcomeScheduleResult> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  // Refused here and again by the database (a code can never be part of a schedule).
  if (input.withCode) return { ok: false, error: CODE_REFUSED, reason: "code" };
  const when = checkScheduleTime(input.date, input.time);
  if (!when.ok) return { ok: false, error: when.reason };
  const { data } = await loadWelcome({ emailId: input.emailId }, { photos: "none", today: nzParts(when.at).date });
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : NOT_AUTHORISED };
  if (!data.scheduleReady) return { ok: false, error: NEEDS_0154, reason: "not_ready" };
  const built = buildWelcomeCopies(data, input.emailId);
  if (!built.ok) return { ok: false, error: `Nothing was scheduled. ${built.reason}`, changed: true };
  if (built.e.version !== input.version) return { ok: false, error: MESSAGES.onboarding_changed_elsewhere, changed: true, reason: "changed" };
  const now = fingerprintsOf(built.copies);
  const shown = Object.fromEntries(Object.entries(input.fingerprints ?? {}).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const diff = changedSinceApproval(built.copies, shown);
  if (diff) return { ok: false, error: `Nothing was scheduled. ${diff.replace("approved", "previewed")}`, changed: true, reason: "review" };
  const { error } = await (createClient() as any).rpc("family_onboarding_schedule", { p_id: input.emailId, p_expected_version: input.version, p_at: when.at.toISOString(), p_fingerprints: now, p_code_recipient: null });
  if (error) return { ok: false, error: friendly(error.message), changed: /changed_elsewhere/.test(error.message ?? "") };
  revalidate(built.e.childIds, data.family.id);
  return { ok: true, at: when.at.toISOString(), label: formatNzDateTime(when.at), count: built.copies.length };
}

export type WelcomeScheduleState = { state: "scheduled"; at: string } | { state: "sending" } | { state: "draft"; holdReason: string | null } | { state: "other"; status: string } | { state: "missing" };

/** Where a welcome is now (after a lost response). Read-only. */
export async function getWelcomeScheduleState(emailId: string): Promise<WelcomeScheduleState> {
  if (!(await isManagementLogin())) return { state: "missing" };
  const { data } = await (createClient() as any).from("family_onboarding_emails").select("*").eq("id", emailId).maybeSingle();
  if (!data) return { state: "missing" };
  if (data.status === "scheduled") return { state: "scheduled", at: data.scheduled_for };
  if (data.status === "approved") return { state: "sending" };
  if (data.status === "draft") return { state: "draft", holdReason: data.hold_reason ?? null };
  return { state: "other", status: data.status };
}

/** Return to drafts / Cancel schedule & edit (both take it off the schedule), or Change time. */
export async function changeWelcomeSchedule(input: { emailId: string; expectedAt: string; action: "cancel" | "reschedule"; date?: string; time?: string }): Promise<WelcomeScheduleResult> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  const db = createClient() as any;
  const { data: row } = await db.from("family_onboarding_emails").select("*").eq("id", input.emailId).maybeSingle();
  if (!row) return { ok: false, error: MESSAGES.onboarding_not_found };
  if (input.action === "cancel") {
    const { error } = await db.rpc("family_onboarding_unschedule", { p_id: input.emailId, p_expected_for: input.expectedAt });
    if (error) return { ok: false, error: friendly(error.message), reason: /already_sending/.test(error.message ?? "") ? "sending" : "changed" };
    revalidate([], row.bill_payer_id);
    return { ok: true, at: "", label: "", count: Array.isArray(row.recipients) ? row.recipients.length : 0 };
  }
  const when = checkScheduleTime(input.date ?? "", input.time ?? "");
  if (!when.ok) return { ok: false, error: when.reason };
  const { data } = await loadWelcome({ emailId: input.emailId }, { photos: "none", today: nzParts(when.at).date });
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : NOT_AUTHORISED };
  const built = buildWelcomeCopies(data, input.emailId, { statuses: ["scheduled"] });
  if (!built.ok) return { ok: false, error: `The time wasn't changed. On the new day: ${built.reason}`, reason: "review" };
  const approved = (row.schedule_fingerprints ?? {}) as Record<string, string>;
  const diff = changedSinceApproval(built.copies, approved);
  if (diff) return { ok: false, error: `The time wasn't changed. ${diff.replace("Review", "Use Cancel schedule & edit to review")}`, reason: "review" };
  const { error } = await db.rpc("family_onboarding_reschedule", { p_id: input.emailId, p_expected_for: input.expectedAt, p_at: when.at.toISOString(), p_fingerprints: approved });
  if (error) return { ok: false, error: friendly(error.message), reason: /already_sending/.test(error.message ?? "") ? "sending" : /needs_review/.test(error.message ?? "") ? "review" : "changed" };
  revalidate(built.e.childIds, data.family.id);
  return { ok: true, at: when.at.toISOString(), label: formatNzDateTime(when.at), count: built.copies.length };
}

/** For the read-only scheduled view: each copy as it will read on the day, and whether it still matches what was approved. */
export async function scheduledWelcomeCopies(emailId: string): Promise<{ ok: true; at: string; copies: Array<WelcomeScheduleCopy & { same: boolean }>; problem: string | null } | { ok: false; error: string }> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  const { data: row } = await (createClient() as any).from("family_onboarding_emails").select("*").eq("id", emailId).maybeSingle();
  if (!row || row.status !== "scheduled") return { ok: false, error: "This welcome isn't scheduled." };
  const { data } = await loadWelcome({ emailId }, { photos: "links", today: nzParts(row.scheduled_for).date });
  if (data.state !== "ready") return { ok: false, error: data.state === "error" ? data.message : NOT_AUTHORISED };
  const built = buildWelcomeCopies(data, emailId, { statuses: ["scheduled"] });
  if (!built.ok) return { ok: true, at: row.scheduled_for, copies: [], problem: `${built.reason} If nothing changes, it will be held at the scheduled time instead of sent.` };
  const approved = (row.schedule_fingerprints ?? {}) as Record<string, string>;
  return {
    ok: true,
    at: row.scheduled_for,
    problem: changedSinceApproval(built.copies, approved) ? `${changedSinceApproval(built.copies, approved)!.split(". Review")[0]}. If it isn't put back, it will be held at the scheduled time instead of sent.` : null,
    copies: built.copies.map((c) => ({
      key: c.r.key,
      name: c.r.name,
      email: c.r.email,
      about: listNames(c.r.childIds.map((id) => data.details[id]?.name ?? "").filter(Boolean)),
      fees: Boolean(built.e.includeFees && c.r.billing),
      subject: c.copy.subject,
      html: renderDesignEmail(c.copy.design, { subject: c.copy.subject, previewText: c.copy.previewText, logoUrl: data.logoUrl }),
      fingerprint: c.fingerprint,
      same: approved[c.r.key.trim().toLowerCase()] === c.fingerprint,
    })),
  };
}

/** A copy whose outcome is unknown (the sending service didn't answer): ask
 * again with the same delivery key. The service delivers a key at most once,
 * so this can only confirm what happened or send it the one time. Not for a
 * copy that carried a sign-in code (the code isn't kept, so it can't be
 * repeated exactly): that one is confirmed by a person instead. */
export async function checkWelcomeCopyAgain(input: { emailId: string; messageId: string }): Promise<{ ok: true; status: "sent" | "failed" } | { ok: false; error: string }> {
  if (!(await isManagementLogin())) return { ok: false, error: NOT_AUTHORISED };
  const db = createClient() as any;
  const [{ data: m }, { data: w }] = await Promise.all([
    db.from("email_messages").select("id, status, recipient_email, subject, preview_text, design, onboarding_email_id").eq("id", input.messageId).eq("onboarding_email_id", input.emailId).maybeSingle(),
    db.from("family_onboarding_emails").select("id, code_recipient, bill_payer_id").eq("id", input.emailId).maybeSingle(),
  ]);
  if (!m || !w) return { ok: false, error: "That copy couldn't be found." };
  if (m.status !== "sending") return { ok: false, error: "That copy's outcome is already known." };
  if (w.code_recipient && String(w.code_recipient).toLowerCase() === String(m.recipient_email).trim().toLowerCase()) {
    return { ok: false, error: "This copy carried a sign-in code, which isn't kept, so it can't be checked by sending it again. Check with the family whether it arrived, then mark it." };
  }
  const { buildFamilyEmail } = await import("@/lib/email/family-email");
  const { getResendClient } = await import("@/lib/email/resend-client");
  const { designToText } = await import("@/lib/email-design/render");
  const { normalizeDesign } = await import("@/lib/email-design/model");
  try {
    const design = normalizeDesign(m.design);
    const message = await buildFamilyEmail({ subject: m.subject, body: designToText(design), attachments: [], design, previewText: m.preview_text ?? "" }, db);
    const { data, error } = await getResendClient().emails.send({ ...message, to: [m.recipient_email], tags: [{ name: "earlydesk_welcome", value: "true" }] } as any, { idempotencyKey: `earlydesk-welcome-${m.id}` } as any);
    if (error) {
      await db.from("email_messages").update({ status: "failed", error_message: `The sending service refused it: ${String(error.message ?? "no reason given").slice(0, 300)}` }).eq("id", m.id).eq("status", "sending");
      await db.rpc("family_onboarding_finish", { p_id: input.emailId });
      revalidate([], w.bill_payer_id);
      return { ok: true, status: "failed" };
    }
    if (!data?.id) return { ok: false, error: "The sending service still didn't confirm it. Try again in a few minutes." };
    await db.from("email_messages").update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: data.id, error_message: null }).eq("id", m.id).eq("status", "sending");
    await db.rpc("family_onboarding_finish", { p_id: input.emailId });
    revalidate([], w.bill_payer_id);
    return { ok: true, status: "sent" };
  } catch {
    return { ok: false, error: "The sending service still didn't answer. Nothing has changed; try again in a few minutes." };
  }
}
