"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, isManagementLogin } from "@/lib/data/profiles";
import { getRegistrationPanel, getRegistrationMoveList } from "@/lib/data/registration";
import type { CertCategory, CheckResult, RegistrationStatus } from "@/lib/registration/rules";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";

// Teaching Council registration (0140). Every change goes through a database
// function that records who and when; nothing is deleted.

export type RegResult = { ok: true; id?: string; version?: number; result?: CheckResult; cancelledReminders?: number } | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  teacher_not_authorised: "This needs a manager or admin login.",
  teacher_no_staff: "That staff member couldn't be found.",
  teacher_bad_number: "A registration number is 3 to 10 digits.",
  teacher_number_in_use: "That registration number is already on another staff member's profile. Check you have the right person.",
  teacher_bad_status: "Choose a registration status.",
  teacher_status_note_required: "Describe the registration status.",
  teacher_changed_elsewhere: "Someone else changed this while you were editing. Reload the page and try again.",
  teacher_bad_category: "Choose a certificate category.",
  teacher_category_other_required: "Describe the certificate.",
  teacher_not_held_dates: "\"Not held\" can't have issue or expiry dates.",
  teacher_bad_dates: "Check the dates: the expiry must be after the issue date.",
  teacher_bad_document: "That document isn't on this person's profile.",
  teacher_certificate_exists: "There's already a current certificate. Use Record renewal for a new one, or Edit to correct it.",
  teacher_certificate_not_current: "Only the current certificate can be changed. Earlier certificates are kept as history.",
  teacher_renewal_needs_expiry: "A renewal needs the new certificate's category and expiry date.",
  teacher_no_current_certificate: "There's no current certificate to renew. Add the certificate instead.",
  teacher_renewal_not_later: "The new certificate must expire after the current one.",
  teacher_reason_required: "Give a reason.",
  teacher_bad_check_date: "Enter the date you checked the register. It can't be in the future.",
  teacher_name_required: "Enter who checked the register.",
  teacher_number_seen_required: "Enter the registration number shown on the register entry you checked.",
  teacher_number_mismatch: "That registration number isn't the one on this profile. Check you looked at the right person's entry.",
  teacher_title_required: "Enter the qualification's title.",
  teacher_qualification_not_found: "That qualification couldn't be found.",
  teacher_already_moved: "Registration details have already been set up for this person.",
};

function friendly(message: string | undefined): string {
  const code = Object.keys(MESSAGES).find((k) => (message ?? "").includes(k));
  if (code) return MESSAGES[code];
  if (/nzqf_level/.test(message ?? "")) return "The NZQF level is 1 to 10.";
  if (/teacher_|practising_certificates|teaching_qualifications|schema cache|does not exist/i.test(message ?? "")) return "Teaching Council registration needs the latest database update (0140).";
  return `Couldn't save: ${message ?? "unknown error"}`;
}

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const dateOrNull = (s: unknown) => (isDate(s) ? s : null);
const text = (s: unknown) => (typeof s === "string" ? s : null);

function done(staffId: string) {
  revalidatePath(`/staff/${staffId}`);
  revalidatePath("/staff/registrations");
  revalidatePath("/staff/registrations/move");
}

export async function saveRegistration(input: { staffId: string; registeredName: string; registrationNumber: string; status: RegistrationStatus; statusNote: string; notes: string; version: number | null }): Promise<RegResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.teacher_not_authorised };
  const { data, error } = await (createClient() as any).rpc("teacher_registration_save", {
    p_staff_id: input.staffId, p_registered_name: text(input.registeredName), p_registration_number: text(input.registrationNumber), p_status: input.status,
    p_status_note: text(input.statusNote), p_notes: text(input.notes), p_expected_version: input.version,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true, version: Number(data) };
}

export type CertificateInput = { staffId: string; certificateId: string | null; category: CertCategory; categoryOther: string; issuedOn: string; expiresOn: string; annotations: string; documentId: string | null; version: number | null };

export async function saveCertificate(input: CertificateInput): Promise<RegResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.teacher_not_authorised };
  const { data, error } = await (createClient() as any).rpc("teacher_certificate_save", {
    p_staff_id: input.staffId, p_certificate_id: input.certificateId, p_category: input.category, p_category_other: text(input.categoryOther),
    p_issued_on: dateOrNull(input.issuedOn), p_expires_on: dateOrNull(input.expiresOn), p_annotations: text(input.annotations), p_document_id: input.documentId || null,
    p_expected_version: input.version,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true, id: String(data) };
}

export async function renewCertificate(input: Omit<CertificateInput, "certificateId" | "version">): Promise<RegResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.teacher_not_authorised };
  if (!isDate(input.expiresOn)) return { ok: false, error: MESSAGES.teacher_renewal_needs_expiry };
  const db = createClient() as any;
  // The certificate being replaced: its renewal reminder, if one is scheduled, is taken off the schedule below.
  const { data: before } = await db.from("practising_certificates").select("expires_on").eq("staff_id", input.staffId).is("superseded_at", null).is("removed_at", null).maybeSingle();
  const { data, error } = await db.rpc("teacher_certificate_renew", {
    p_staff_id: input.staffId, p_category: input.category, p_category_other: text(input.categoryOther), p_issued_on: dateOrNull(input.issuedOn),
    p_expires_on: input.expiresOn, p_annotations: text(input.annotations), p_document_id: input.documentId || null,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  const cancelled = isDate(before?.expires_on) ? await cancelOldReminders(db, input.staffId, before.expires_on) : 0;
  done(input.staffId);
  revalidatePath("/email/history");
  revalidatePath("/dashboard");
  return { ok: true, id: String(data), cancelledReminders: cancelled };
}

/**
 * Decided 17 Dec 2026: a renewal reminder scheduled for the old certificate is
 * taken off the schedule (and its approval cleared, since it's about a
 * certificate that's now history). It stays in Email history as a draft.
 * Nothing is sent, and sent reminders aren't touched.
 */
async function cancelOldReminders(db: any, staffId: string, oldExpiry: string): Promise<number> {
  const { data } = await db
    .from("email_messages")
    .update({ scheduled_for: null, scheduled_by: null, scheduled_content: null, send_claimed_at: null, approved_at: null, approved_by: null, approved_hash: null })
    .eq("template_key", CERTIFICATE_KEY)
    .eq("staff_id", staffId)
    .eq("reminder_event_date", oldExpiry)
    .in("status", ["draft", "failed"])
    .not("scheduled_for", "is", null)
    .select("id");
  return ((data ?? []) as unknown[]).length;
}

export async function removeCertificate(input: { staffId: string; certificateId: string; reason: string }): Promise<RegResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.teacher_not_authorised };
  if (!input.reason?.trim()) return { ok: false, error: MESSAGES.teacher_reason_required };
  const { error } = await (createClient() as any).rpc("teacher_certificate_remove", { p_certificate_id: input.certificateId, p_reason: input.reason });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true };
}

export type CheckInput = {
  staffId: string; checkedOn: string; found: boolean; numberSeen: string; categorySeen: CertCategory | ""; categoryOtherSeen: string; expiresSeen: string;
  annotationsSeen: string; note: string; updateProfile: boolean; confirmed: boolean;
};

export async function recordRegisterCheck(input: CheckInput): Promise<RegResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.teacher_not_authorised };
  if (!input.confirmed) return { ok: false, error: "Tick to confirm you checked the Teaching Council register yourself." };
  if (!isDate(input.checkedOn)) return { ok: false, error: MESSAGES.teacher_bad_check_date };
  if (input.found && !/^\d{3,10}$/.test((input.numberSeen ?? "").replace(/\s/g, ""))) return { ok: false, error: MESSAGES.teacher_number_seen_required };
  if (input.found && !input.categorySeen) return { ok: false, error: "Choose the certification category shown on the register." };
  const me = (await getCurrentProfile()) as { full_name?: string | null } | null;
  const { data, error } = await (createClient() as any).rpc("teacher_register_check", {
    p_staff_id: input.staffId, p_checked_on: input.checkedOn, p_found: input.found, p_number_seen: input.found ? input.numberSeen : null,
    p_category_seen: input.found ? input.categorySeen : null, p_category_other_seen: text(input.categoryOtherSeen), p_expires_seen: input.found ? dateOrNull(input.expiresSeen) : null,
    p_annotations_seen: text(input.annotationsSeen), p_note: text(input.note), p_update_profile: Boolean(input.updateProfile), p_checked_by_name: me?.full_name?.trim() || "Management login",
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true, result: data as CheckResult };
}

export type QualificationInput = {
  staffId: string; id: string | null; title: string; nzqfLevel: string; type: string; institution: string; country: string; completedOn: string; sector: string;
  nzqaAssessment: string; nzqaReference: string; recognition: string; documentId: string | null; notes: string; version: number | null;
};

export async function saveQualification(input: QualificationInput): Promise<RegResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.teacher_not_authorised };
  const level = input.nzqfLevel ? Number(input.nzqfLevel) : null;
  if (level !== null && (!Number.isInteger(level) || level < 1 || level > 10)) return { ok: false, error: "The NZQF level is 1 to 10." };
  const { data, error } = await (createClient() as any).rpc("teaching_qualification_save", {
    p_staff_id: input.staffId, p_id: input.id, p_title: input.title, p_nzqf_level: level, p_type: input.type || null, p_institution: text(input.institution),
    p_country: text(input.country), p_completed_on: dateOrNull(input.completedOn), p_sector: input.sector || null, p_nzqa_assessment: input.nzqaAssessment || null,
    p_nzqa_reference: text(input.nzqaReference), p_recognition: input.recognition || "not_checked", p_document_id: input.documentId || null, p_notes: text(input.notes),
    p_expected_version: input.version,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true, id: String(data) };
}

export async function removeQualification(input: { staffId: string; id: string; reason: string }): Promise<RegResult> {
  if (!(await isManagementLogin())) return { ok: false, error: MESSAGES.teacher_not_authorised };
  if (!input.reason?.trim()) return { ok: false, error: MESSAGES.teacher_reason_required };
  const { error } = await (createClient() as any).rpc("teaching_qualification_remove", { p_id: input.id, p_reason: input.reason });
  if (error) return { ok: false, error: friendly(error.message) };
  done(input.staffId);
  return { ok: true };
}

/** Moves one person's details, worked out again on the server (never from what the page sent). Only when everything agrees. */
export async function moveRegistration(staffId: string): Promise<RegResult> {
  const data = await getRegistrationPanel(staffId);
  if (data.state === "not_authorised") return { ok: false, error: MESSAGES.teacher_not_authorised };
  if (data.state !== "ready") return { ok: false, error: data.state === "needs_update" ? friendly("teacher_ schema cache") : data.message };
  const p = data.move;
  if (p.kind !== "ready") return { ok: false, error: p.kind === "done" ? MESSAGES.teacher_already_moved : "These details don't all agree, so they need reviewing by hand." };
  const { error } = await (createClient() as any).rpc("teacher_registration_move", {
    p_staff_id: staffId, p_registered_name: p.registeredName, p_registration_number: p.registrationNumber, p_category: p.category, p_expires_on: p.expiry,
    p_document_id: p.documentId, p_source_note: p.sourceNote,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  done(staffId);
  return { ok: true };
}

/** Moves everyone whose details all agree. Anyone else is left for review. */
export async function moveAllReady(): Promise<{ ok: true; moved: number; failed: Array<{ name: string; error: string }> } | { ok: false; error: string }> {
  const list = await getRegistrationMoveList();
  if (list.state === "not_authorised") return { ok: false, error: MESSAGES.teacher_not_authorised };
  if (list.state !== "ready") return { ok: false, error: list.state === "needs_update" ? friendly("teacher_ schema cache") : list.message };
  let moved = 0;
  const failed: Array<{ name: string; error: string }> = [];
  for (const row of list.rows) {
    if (row.plan.kind !== "ready") continue;
    const r = await moveRegistration(row.staffId);
    if (r.ok) moved += 1;
    else failed.push({ name: row.name, error: r.error });
  }
  return { ok: true, moved, failed };
}
