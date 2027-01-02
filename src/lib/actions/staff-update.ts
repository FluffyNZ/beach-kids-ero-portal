"use server";
// The monthly staff update: everything a person can do. Each action goes to
// one database function (0167), which checks the login, the permission and
// the current state again. Nothing here decides who may do what on its own.
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, managementOnly } from "@/lib/data/profiles";
import { getDayStatuses } from "@/lib/data/day-status";
import { getContactFromAddress, getResendClient } from "@/lib/email/resend-client";
import { explainTestSendError, normaliseAddress } from "@/lib/email/test-email";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { getEdition, suMissing } from "@/lib/staff-update/data";
import { copyFor, samplePerson } from "@/lib/staff-update/copy";
import { sendWaiting } from "@/lib/staff-update/deliver";
import { prepareMonth, refreshSuggestions, type RefreshResult } from "@/lib/staff-update/prepare";
import { renderStaffUpdate } from "@/lib/staff-update/render";
import { sendDayIssue } from "@/lib/staff-update/suggest";
import { canOpenFile, CANT_OPEN } from "@/lib/staff-update/link";
import type { EditionData, Mark, Snapshot } from "@/lib/staff-update/types";

export type Done<T = unknown> = ({ ok: true } & T) | { ok: false; error: string; conflict?: boolean };

const SETUP = "The staff update needs database update 0167 to be run first.";
const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Messages written for people are shown; anything technical isn't. */
function wrong(e: { code?: string; message?: string }): { ok: false; error: string; conflict?: boolean } {
  if (suMissing(e)) return { ok: false, error: SETUP };
  const ours = ["22023", "42501", "40001", "P0002"].includes(e.code ?? "") && !/permission denied|row-level|violates/i.test(e.message ?? "");
  return { ok: false, error: ours ? e.message! : "That didn't save. Check your connection and try again.", ...(e.code === "40001" ? { conflict: true } : {}) };
}
async function call<T = any>(fn: string, args: Record<string, unknown>, paths: string[] = ["/email", "/my"]): Promise<{ ok: true; data: T } | { ok: false; error: string; conflict?: boolean }> {
  try {
    const { data, error } = await (createClient() as any).rpc(fn, args);
    if (error) return wrong(error);
    paths.forEach((p) => revalidatePath(p, "layout"));
    return { ok: true, data };
  } catch {
    return { ok: false, error: "That didn't save. Check your connection and try again." };
  }
}
const plain = async (fn: string, args: Record<string, unknown>, paths?: string[]): Promise<Done> => {
  const r = await call(fn, args, paths);
  return r.ok ? { ok: true } : r;
};

// --- Preparing and editing ---------------------------------------------------

export async function prepareUpdate(month: string): Promise<Done<{ id: string; created: boolean }>> {
  const no = await managementOnly();
  if (no) return { ok: false, error: no };
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month)) return { ok: false, error: "Choose a month." };
  const db = createClient() as any;
  const home = await db.rpc("su_home");
  if (home.error) return wrong(home.error);
  const r = await prepareMonth(db, month, home.data.settings.sendTime, new Date(home.data.now));
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/email", "layout");
  return { ok: true, id: r.id, created: r.created };
}

export async function refreshUpdate(id: string, month: string, sendDate: string | null): Promise<RefreshResult> {
  const no = await managementOnly();
  if (no) return { ok: false, error: no };
  const r = await refreshSuggestions(createClient(), id, month, sendDate);
  revalidatePath("/email", "layout");
  return r;
}

/** Saves the draft. The send day is checked against the calendar each time it changes. */
export async function saveUpdate(id: string, version: number, fields: Record<string, unknown>): Promise<Done<{ version: number; savedAt: string; sendIssue?: string | null }>> {
  const no = await managementOnly();
  if (no) return { ok: false, error: no };
  const p = { ...fields };
  if (typeof p.sendDate === "string" && DATE.test(p.sendDate)) {
    const s = await getDayStatuses(p.sendDate, p.sendDate).catch(() => ({ statuses: {}, complete: false }));
    p.sendIssue = sendDayIssue(p.sendDate, s.statuses, s.complete);
  }
  const r = await call<{ version: number; savedAt: string }>("su_save", { p_id: id, p_version: version, p }, ["/email/staff-update"]);
  return r.ok ? { ok: true, ...r.data, ...("sendIssue" in p ? { sendIssue: p.sendIssue as string | null } : {}) } : r;
}

/** The draft as it is now, for the editor after a save. */
export async function loadUpdate(id: string): Promise<EditionData | null> {
  const r = await getEdition(id);
  return r.kind === "ok" ? r.data : null;
}

export async function saveReview(p: Record<string, unknown>): Promise<Done<{ id: string }>> {
  const r = await call<{ id: string }>("su_save_round", { p });
  return r.ok ? { ok: true, id: r.data.id } : r;
}
/** A newer version for the same people, as a fresh review. */
export async function nextReview(oldId: string, p: Record<string, unknown>): Promise<Done<{ id: string }>> {
  const r = await call<{ id: string }>("su_next_round", { p_old: oldId, p });
  return r.ok ? { ok: true, id: r.data.id } : r;
}
export const attachReview = async (editionId: string, roundId: string, on: boolean) => plain("su_attach_round", { p_edition: editionId, p_round: roundId, p_on: on });
export const endReview = async (roundId: string, to: "replaced" | "withdrawn" | "closed" | "open", note: string) => plain("su_end_round", { p_round: roundId, p_to: to, p_note: note });

export async function approveUpdate(id: string, version: number, fingerprint: string): Promise<Done<{ sendAt: string }> | { ok: false; error: string; problems?: string[] }> {
  const r = await call<any>("su_approve", { p_id: id, p_version: version, p_fingerprint: fingerprint });
  if (!r.ok) return r;
  if (r.data.ok) return { ok: true, sendAt: r.data.sendAt };
  if (r.data.reason === "changed") return { ok: false, error: "Something changed while you were checking. Look through it again before approving.", conflict: true };
  return { ok: false, error: "A few things need sorting out first.", problems: (r.data.problems ?? []).map((x: { text: string }) => x.text) };
}
export const cancelUpdate = async (id: string, version: number) => plain("su_cancel", { p_id: id, p_version: version });
export async function startCorrection(id: string): Promise<Done<{ id: string }>> {
  const r = await call<{ id: string }>("su_correction", { p_edition: id });
  return r.ok ? { ok: true, id: r.data.id } : r;
}

/** A test with sample details and safe links, to a staff login's own address only. Creates no task, signature or delivery. */
export async function sendUpdateTest(id: string, to: string): Promise<Done<{ to: string }>> {
  const no = await managementOnly();
  if (no) return { ok: false, error: no };
  const address = normaliseAddress(to);
  if (!(await getAuthorisedTestAddresses()).includes(address)) return { ok: false, error: "Tests can only go to a manager or admin login's own email address." };
  const { data, error } = await (createClient() as any).rpc("su_edition", { p_id: id });
  if (error || !data) return error ? wrong(error) : { ok: false, error: "This update couldn't be found." };
  const snap = data.snapshot as Snapshot;
  const m = renderStaffUpdate(copyFor(snap, samplePerson(snap)), { test: true });
  const from = getContactFromAddress();
  try {
    const r = await getResendClient().emails.send({ from, to: address, subject: m.subject, html: m.html, text: m.text });
    if (r.error) return { ok: false, error: explainTestSendError(r.error.message ?? "", from, address) };
    return { ok: true, to: address };
  } catch (e) {
    return { ok: false, error: explainTestSendError(e instanceof Error ? e.message : "", from, address) };
  }
}

// --- Following up ------------------------------------------------------------

async function sendNow(): Promise<void> {
  // The scheduler would pick these up within a minute; this saves the wait.
  try {
    await sendWaiting(createAdminClient());
  } catch {
    // They stay in the queue.
  }
}
export async function remindPeople(roundId: string, staffIds: string[]): Promise<Done<{ queued: number; skipped: number }>> {
  const r = await call<{ queued: number; skipped: number }>("su_remind", { p_round: roundId, p_staff: staffIds.filter((s) => UUID.test(s)) });
  if (!r.ok) return r;
  if (r.data.queued) await sendNow();
  return { ok: true, ...r.data };
}
export async function retryDelivery(id: string, email: string | null, again: boolean): Promise<Done> {
  const r = await plain("su_retry", { p_delivery: id, p_email: email ?? "", p_again: again });
  if (r.ok && again) await sendNow();
  return r;
}
/** Ends the private links in someone's email, or ends them and sends a fresh one. */
export async function changeLink(deliveryId: string, send: boolean): Promise<Done> {
  const r = await plain("su_link_act", { p_delivery: deliveryId, p_send: send });
  if (r.ok && send) await sendNow();
  return r;
}
export const setDue = async (assignmentId: string, p: Record<string, unknown>) => plain("su_set_due", { p_assignment: assignmentId, p });
export async function actOnFeedback(id: string, action: string, p: Record<string, unknown> = {}): Promise<Done> {
  const r = await plain("su_feedback_act", { p_id: id, p_action: action, p });
  // A reply (or telling someone it's been shared) emails them a private link, never the words.
  if (r.ok && (action === "reply" || action === "share")) await sendNow();
  return r;
}
export const addOffline = async (p: Record<string, unknown>) => plain("su_add_offline", { p });
export const recordDecision = async (p: Record<string, unknown>) => plain("su_decide", { p }, ["/email", "/my", "/policies"]);
export const followDecision = async (id: string, p: Record<string, unknown>) => plain("su_decision_follow", { p_id: id, p }, ["/email", "/my", "/policies"]);
export const saveUpdateSettings = async (p: Record<string, unknown>) => plain("su_save_settings", { p });
export const setApprover = async (profileId: string, on: boolean) => plain("su_set_access", { p_profile: profileId, p_on: on });
export const saveOccasion = async (p: Record<string, unknown>) => plain("su_save_occasion", { p });

// --- Staff, for themselves ----------------------------------------------------

export async function signReview(assignmentId: string, versionId: string, confirmed: boolean, mark: Mark | null, feedback: { kind: string; body: string; key: string } | null): Promise<Done<{ no: number; at: string; already: boolean }>> {
  // A document nobody can open can't be signed for. The database then checks the person, version and dates itself.
  const me = (await getCurrentProfile()) as { id: string } | null;
  if (me && confirmed) {
    const admin = createAdminClient() as any;
    const f = await admin.rpc("su_file", { p_profile: me.id, p_assignment: assignmentId, p_which: "assigned" });
    if (f.data?.path && !(await canOpenFile(f.data.path))) return { ok: false, error: CANT_OPEN };
  }
  const r = await call<{ no: number; at: string; already: boolean }>("su_sign", { p_assignment: assignmentId, p_version: versionId, p_confirm: confirmed, p_mark: mark, p_feedback: feedback });
  return r.ok ? { ok: true, ...r.data } : r;
}
export const sendMyFeedback = async (assignmentId: string, p: { kind: string; body: string; key: string }) => plain("su_my_send", { p_assignment: assignmentId, p });
export const answerMyThread = async (feedbackId: string, body: string) => plain("su_my_answer", { p_feedback: feedbackId, p_body: body });
export const markMyThreadSeen = async (feedbackId: string) => plain("su_my_seen", { p_feedback: feedbackId }, []);
export const replyToUpdate = async (editionId: string, body: string, key: string) => plain("su_my_say", { p_edition: editionId, p_body: body, p_key: key });
