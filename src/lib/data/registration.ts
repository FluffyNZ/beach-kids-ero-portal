import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, isManagementLogin } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { registerFields } from "@/lib/certificates/records";
import { CERTIFICATE_KEY } from "@/lib/certificates/constants";
import { loadTeacherCertificates } from "@/lib/certificates/load";
import { registrationRows, type RegisterStaff, type RegistrationRow } from "@/lib/registration/register";
import { currentCertificate, movePlan, type CertState, type Certificate, type MovePlan, type RegisterCheck, type Registration, type TeachingQualification } from "@/lib/registration/rules";

// Teaching Council registration (0140). Management logins only: the database
// refuses everyone else too. Changes go through lib/actions/registration.ts.

export const REG_COLS = "staff_id, registered_name, registration_number, registration_status, status_note, notes, source, source_note, version";
export const CERT_COLS = "id, staff_id, category, category_other, issued_on, expires_on, annotations, document_id, source, source_note, supersedes_id, superseded_at, removed_at, removed_reason, version, created_at";
export const CHECK_COLS = "id, staff_id, certificate_id, certificate_version, checked_on, checked_by_name, registration_number_seen, category_seen, expires_seen, annotations_seen, result, note, created_at";
export const QUAL_COLS = "id, staff_id, title, nzqf_level, qualification_type, institution, country, completed_on, sector, nzqa_assessment, nzqa_reference, recognition, document_id, notes, removed_at, removed_reason, version, created_at";

export const regNotReady = (m: string | undefined) => /teacher_|practising_certificates|teaching_qualifications/.test(m ?? "") && /does not exist|schema cache|not find/i.test(m ?? "");

export const toRegistration = (r: any): Registration => ({
  staffId: r.staff_id, registeredName: r.registered_name, registrationNumber: r.registration_number, status: r.registration_status, statusNote: r.status_note,
  notes: r.notes, source: r.source, sourceNote: r.source_note, version: r.version,
});
export const toCertificate = (r: any): Certificate => ({
  id: r.id, staffId: r.staff_id, category: r.category, categoryOther: r.category_other, issuedOn: r.issued_on, expiresOn: r.expires_on, annotations: r.annotations,
  documentId: r.document_id, source: r.source, sourceNote: r.source_note, supersedesId: r.supersedes_id, supersededAt: r.superseded_at, removedAt: r.removed_at,
  removedReason: r.removed_reason, version: r.version, createdAt: r.created_at,
});
export const toCheck = (r: any): RegisterCheck => ({
  id: r.id, staffId: r.staff_id, certificateId: r.certificate_id, certificateVersion: r.certificate_version, checkedOn: r.checked_on, checkedByName: r.checked_by_name,
  numberSeen: r.registration_number_seen, categorySeen: r.category_seen, expiresSeen: r.expires_seen, annotationsSeen: r.annotations_seen, result: r.result, note: r.note, createdAt: r.created_at,
});
export const toQualification = (r: any): TeachingQualification => ({
  id: r.id, staffId: r.staff_id, title: r.title, nzqfLevel: r.nzqf_level, type: r.qualification_type, institution: r.institution, country: r.country, completedOn: r.completed_on,
  sector: r.sector, nzqaAssessment: r.nzqa_assessment, nzqaReference: r.nzqa_reference, recognition: r.recognition, documentId: r.document_id, notes: r.notes,
  removedAt: r.removed_at, removedReason: r.removed_reason, version: r.version, createdAt: r.created_at,
});

export type ProfileDoc = { id: string; category: string; filename: string; expiry: string | null; uploadedAt: string | null };

export type RegistrationPanelData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "error"; message: string }
  | {
      state: "ready";
      today: string;
      staffId: string;
      staffName: string;
      meName: string;
      registration: Registration | null;
      certificates: Certificate[];
      checks: RegisterCheck[];
      qualifications: TeachingQualification[];
      documents: ProfileDoc[];
      move: MovePlan;
      qualificationLevel: string | null;
      /** A renewal reminder scheduled for the current certificate's expiry (Record renewal takes it off the schedule). */
      scheduledReminder: { id: string; scheduledFor: string } | null;
    };

const DOC_SELECT = "id, staff_id, category, original_filename, expiry_date, notes, uploaded_at";

/** Registration numbers found in other people's notes or registrations, for spotting a number used twice. */
function otherNumbers(staffId: string, quals: Array<{ staff_id: string; notes: string | null }>, regs: Array<{ staff_id: string; registration_number: string | null }>): Set<string> {
  const out = new Set<string>();
  for (const q of quals) if (q.staff_id !== staffId) { const n = registerFields(q.notes ?? "").registration; if (n) out.add(n); }
  for (const r of regs) if (r.staff_id !== staffId && r.registration_number) out.add(r.registration_number);
  return out;
}

export async function getRegistrationPanel(staffId: string): Promise<RegistrationPanelData> {
  if (!(await isManagementLogin())) return { state: "not_authorised" };
  const me = await getCurrentProfile();
  const db = createClient() as any;
  const today = nzTodayDateString();
  const [reg, certs, checks, quals, docs, staff, sq, allQuals, allRegs, scheduled] = await Promise.all([
    db.from("teacher_registrations").select(REG_COLS).eq("staff_id", staffId).maybeSingle(),
    db.from("practising_certificates").select(CERT_COLS).eq("staff_id", staffId).order("created_at", { ascending: false }),
    db.from("teacher_register_checks").select(CHECK_COLS).eq("staff_id", staffId).order("created_at", { ascending: false }),
    db.from("teaching_qualifications").select(QUAL_COLS).eq("staff_id", staffId).order("created_at", { ascending: false }),
    db.from("staff_documents").select(DOC_SELECT).eq("staff_id", staffId).order("uploaded_at", { ascending: false }),
    db.from("staff").select("full_name").eq("id", staffId).maybeSingle(),
    db.from("staff_qualifications").select("staff_id, qualification_status, qualification_level, registration_status, notes").eq("staff_id", staffId).maybeSingle(),
    db.from("staff_qualifications").select("staff_id, notes"),
    db.from("teacher_registrations").select("staff_id, registration_number"),
    db.from("email_messages").select("id, reminder_event_date, scheduled_for").eq("template_key", CERTIFICATE_KEY).eq("staff_id", staffId).in("status", ["draft", "failed"]).not("scheduled_for", "is", null),
  ]);
  const err = reg.error ?? certs.error ?? checks.error ?? quals.error;
  if (err) return regNotReady(err.message) ? { state: "needs_update" } : { state: "error", message: err.message };
  const certificates = ((certs.data ?? []) as any[]).map(toCertificate);
  const documentRows = (docs.data ?? []) as Array<{ id: string; staff_id: string; category: string; original_filename: string; expiry_date: string | null; notes: string | null; uploaded_at: string | null }>;
  const registration = reg.data ? toRegistration(reg.data) : null;
  return {
    state: "ready",
    today,
    staffId,
    staffName: (staff.data?.full_name as string | undefined) ?? "",
    meName: (me as { full_name?: string | null } | null)?.full_name ?? "",
    registration,
    certificates,
    checks: ((checks.data ?? []) as any[]).map(toCheck),
    qualifications: ((quals.data ?? []) as any[]).map(toQualification),
    documents: documentRows.map((d) => ({ id: d.id, category: d.category, filename: d.original_filename, expiry: d.expiry_date, uploadedAt: d.uploaded_at })),
    move: movePlan({
      hasRecords: Boolean(registration) || certificates.length > 0,
      qual: sq.data ?? null,
      documents: documentRows,
      otherNumbers: otherNumbers(staffId, (allQuals.data ?? []) as any[], (allRegs.data ?? []) as any[]),
      today,
    }),
    qualificationLevel: (sq.data?.qualification_level as string | null | undefined)?.trim() || null,
    scheduledReminder: (() => {
      const cur = currentCertificate(certificates);
      const row = ((scheduled.data ?? []) as Array<{ id: string; reminder_event_date: string | null; scheduled_for: string }>).find((r) => cur?.expiresOn && r.reminder_event_date === cur.expiresOn);
      return row ? { id: row.id, scheduledFor: row.scheduled_for } : null;
    })(),
  };
}

export type MoveRow = {
  staffId: string; name: string; plan: MovePlan; qualificationLevel: string | null;
  /** Their certificate as every feature now reads it (stage 2). */
  certificate: { label: string; expiry: string | null; state: CertState; awaiting: boolean; source: "records" | "notes"; verifiedOn: string | null } | null;
};

/** Everyone active, with what can be moved for them. */
export async function getRegistrationMoveList(): Promise<{ state: "not_authorised" } | { state: "needs_update" } | { state: "error"; message: string } | { state: "ready"; today: string; rows: MoveRow[] }> {
  if (!(await isManagementLogin())) return { state: "not_authorised" };
  const db = createClient() as any;
  const today = nzTodayDateString();
  const [staff, quals, docs, regs, certs, teacherCerts] = await Promise.all([
    db.from("staff").select("id, full_name, status").eq("status", "active").order("full_name"),
    db.from("staff_qualifications").select("staff_id, qualification_status, qualification_level, registration_status, notes"),
    db.from("staff_documents").select(DOC_SELECT).in("category", ["qualification", "other"]),
    db.from("teacher_registrations").select("staff_id, registration_number"),
    db.from("practising_certificates").select("staff_id"),
    loadTeacherCertificates(db, today).catch(() => null),
  ]);
  const err = regs.error ?? certs.error;
  if (err) return regNotReady(err.message) ? { state: "needs_update" } : { state: "error", message: err.message };
  const qualBy = new Map(((quals.data ?? []) as any[]).map((q) => [q.staff_id, q]));
  const has = new Set<string>([...((regs.data ?? []) as any[]).map((r) => r.staff_id), ...((certs.data ?? []) as any[]).map((c) => c.staff_id)]);
  const rows: MoveRow[] = ((staff.data ?? []) as Array<{ id: string; full_name: string }>).map((s) => ({
    staffId: s.id,
    name: s.full_name,
    qualificationLevel: (qualBy.get(s.id)?.qualification_level as string | null | undefined)?.trim() || null,
    plan: movePlan({
      hasRecords: has.has(s.id),
      qual: qualBy.get(s.id) ?? null,
      documents: ((docs.data ?? []) as any[]).filter((d) => d.staff_id === s.id),
      otherNumbers: otherNumbers(s.id, (quals.data ?? []) as any[], (regs.data ?? []) as any[]),
      today,
    }),
    certificate: (() => {
      const c = teacherCerts?.get(s.id);
      return c ? { label: c.label, expiry: c.expiry, state: c.state, awaiting: c.awaiting, source: c.source, verifiedOn: c.verifiedOn } : null;
    })(),
  }));
  return { state: "ready", today, rows };
}

export type RegistrationRegisterData =
  | { state: "not_authorised" }
  | { state: "error"; message: string }
  | { state: "ready"; today: string; meName: string; rows: RegistrationRow[]; recordsReady: boolean };

/** Staff → Registrations (stage 3): every current staff member who is Qualified or has registration details. Management logins. */
export async function getRegistrationRegister(): Promise<RegistrationRegisterData> {
  if (!(await isManagementLogin())) return { state: "not_authorised" };
  const me = await getCurrentProfile();
  const db = createClient() as any;
  const today = nzTodayDateString();
  try {
    const [staff, quals, certs, probe] = await Promise.all([
      db.from("staff").select("id, full_name, role, status").eq("status", "active").order("full_name"),
      db.from("staff_qualifications").select("staff_id, qualification_status"),
      loadTeacherCertificates(db, today),
      db.from("teacher_registrations").select("staff_id").limit(1),
    ]);
    if (staff.error || quals.error) return { state: "error", message: staff.error?.message ?? quals.error?.message ?? "Couldn't read staff" };
    const qualified = new Set(((quals.data ?? []) as Array<{ staff_id: string; qualification_status: string | null }>).filter((q) => q.qualification_status === "qualified").map((q) => q.staff_id));
    const people: RegisterStaff[] = ((staff.data ?? []) as Array<{ id: string; full_name: string; role: string | null }>).map((s) => ({ id: s.id, name: s.full_name, role: s.role, qualified: qualified.has(s.id) }));
    return {
      state: "ready",
      today,
      meName: (me as { full_name?: string | null } | null)?.full_name ?? "",
      rows: registrationRows(people, certs),
      recordsReady: !probe.error,
    };
  } catch (e) {
    return { state: "error", message: e instanceof Error ? e.message : "Couldn't read registrations" };
  }
}
