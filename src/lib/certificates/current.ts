// Teaching Council registration, stage 2: one answer to "what is this
// person's practising certificate?" for every feature (renewal emails,
// Calendar, Home, the profile Overview, safety checking, pay parity).
//
// Once someone has a registration record or a certificate in the 0140 records,
// those records are the only source for them: their newest certificate that
// isn't history or removed. Until then, the old reading of Qualifications notes
// and register extracts carries on, so nobody drops out during the changeover.
// Pure: no database access.
import type { PractisingCertificate } from "@/lib/certificates/records";
import {
  awaitingVerification,
  categoryLabel,
  certState,
  verifiedBy,
  type CertCategory,
  type CertState,
  type RegisterCheck,
} from "@/lib/registration/rules";

export type RegRow = { staff_id: string; registered_name: string | null; registration_number: string | null };
export type CertRow = {
  id: string;
  staff_id: string;
  category: CertCategory;
  category_other: string | null;
  expires_on: string | null;
  document_id: string | null;
  superseded_at: string | null;
  removed_at: string | null;
  version: number;
  created_at: string;
};
export type CheckRow = {
  id: string;
  staff_id: string;
  certificate_id: string | null;
  certificate_version: number | null;
  checked_on: string;
  result: RegisterCheck["result"];
  created_at: string;
};
export type RegisterRecords = { regs: RegRow[]; certs: CertRow[]; checks: CheckRow[] };
export const NO_RECORDS: RegisterRecords = { regs: [], certs: [], checks: [] };

/**
 * The words the renewal email has always used for each category, so the email
 * reads exactly as before (its provisional wording keys off "Tōmua").
 * Anything else (Other, or not a category) gives "", as the old notes did.
 */
export const EMAIL_CATEGORY: Partial<Record<CertCategory, string>> = {
  tomua: "Tōmua / Provisional",
  tuturu: "Tūturu / Full 1",
  pumau: "Pūmau / Full 2",
  other: "",
};

/** Only these have a renewal: not "Not held", and not a Limited Authority to Teach (not a practising certificate). */
const RENEWS = (c: CertCategory) => c !== "not_held" && c !== "lat";

export type TeacherCertificate = {
  staffId: string;
  /** Where it came from: the registration records, or the old Qualifications notes (not yet moved). */
  source: "records" | "notes";
  category: CertCategory | null;
  /** For people: the Teaching Council wording ("Tūturu – Full (Category One)"). */
  label: string;
  expiry: string | null;
  state: CertState;
  registrationNumber: string | null;
  registeredName: string | null;
  /** Records only: a matching register check for the certificate as it stands. Notes are never verified. */
  verifiedOn: string | null;
  awaiting: boolean;
  lastCheck: { on: string; result: RegisterCheck["result"] } | null;
  certificateId: string | null;
};

const newestFirst = (a: { created_at: string }, b: { created_at: string }) => b.created_at.localeCompare(a.created_at);

function asCheck(k: CheckRow): RegisterCheck {
  return {
    id: k.id, staffId: k.staff_id, certificateId: k.certificate_id, certificateVersion: k.certificate_version, checkedOn: k.checked_on, checkedByName: "",
    numberSeen: null, categorySeen: null, expiresSeen: null, annotationsSeen: null, result: k.result, note: null, createdAt: k.created_at,
  };
}

/** Everyone whose certificate is known, from whichever source applies to them. */
export function teacherCertificates(
  old: { certificates: Map<string, PractisingCertificate> },
  records: RegisterRecords,
  today: string,
): Map<string, TeacherCertificate> {
  const out = new Map<string, TeacherCertificate>();
  const withRecords = new Set<string>([...records.regs.map((r) => r.staff_id), ...records.certs.map((c) => c.staff_id)]);

  // Not yet moved: the notes, as before. Never counted as verified.
  for (const c of Array.from(old.certificates.values())) {
    if (withRecords.has(c.staffId)) continue;
    const category = categoryFromLegacy(c.category);
    out.set(c.staffId, {
      staffId: c.staffId, source: "notes", category, label: category ? categoryLabel(category) : c.category || "Category not recorded",
      expiry: c.expiry, state: certState({ category: category ?? "other", expiresOn: c.expiry } as never, today),
      registrationNumber: c.registration, registeredName: c.registeredName, verifiedOn: null, awaiting: true, lastCheck: null, certificateId: null,
    });
  }

  for (const staffId of Array.from(withRecords)) {
    const reg = records.regs.find((r) => r.staff_id === staffId) ?? null;
    const current = records.certs.filter((c) => c.staff_id === staffId && !c.superseded_at && !c.removed_at).sort(newestFirst)[0] ?? null;
    const checks = records.checks.filter((k) => k.staff_id === staffId).map(asCheck);
    const cert = current
      ? { id: current.id, staffId, category: current.category, categoryOther: current.category_other, expiresOn: current.expires_on, version: current.version } as never
      : null;
    const verified = verifiedBy(cert, checks);
    const last = [...checks].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
    out.set(staffId, {
      staffId,
      source: "records",
      category: current?.category ?? null,
      label: current ? categoryLabel(current.category, current.category_other) : "Not yet recorded",
      expiry: current?.expires_on ?? null,
      state: certState(cert, today),
      registrationNumber: reg?.registration_number ?? null,
      registeredName: reg?.registered_name ?? null,
      verifiedOn: verified?.checkedOn ?? null,
      awaiting: awaitingVerification(cert, checks),
      lastCheck: last ? { on: last.checkedOn, result: last.result } : null,
      certificateId: current?.id ?? null,
    });
  }
  return out;
}

/**
 * The shape renewal emails and Calendar have always used: one certificate with
 * an expiry per person, plus every document that is a register extract or
 * certificate, so Calendar never shows those as separate document expiries.
 */
export function mergeCertificates(
  old: { certificates: Map<string, PractisingCertificate>; documentIds: Set<string> },
  records: RegisterRecords,
): { certificates: Map<string, PractisingCertificate>; documentIds: Set<string>; fromRecords: Set<string> } {
  const fromRecords = new Set<string>([...records.regs.map((r) => r.staff_id), ...records.certs.map((c) => c.staff_id)]);
  const certificates = new Map<string, PractisingCertificate>();
  for (const [id, c] of Array.from(old.certificates.entries())) if (!fromRecords.has(id)) certificates.set(id, c);
  for (const staffId of Array.from(fromRecords)) {
    const current = records.certs.filter((c) => c.staff_id === staffId && !c.superseded_at && !c.removed_at).sort(newestFirst)[0];
    if (!current?.expires_on || !RENEWS(current.category)) continue;
    const reg = records.regs.find((r) => r.staff_id === staffId);
    certificates.set(staffId, {
      staffId,
      expiry: current.expires_on,
      category: EMAIL_CATEGORY[current.category] ?? "",
      registration: reg?.registration_number ?? null,
      registeredName: reg?.registered_name ?? null,
    });
  }
  const documentIds = new Set(old.documentIds);
  for (const c of records.certs) if (c.document_id) documentIds.add(c.document_id);
  return { certificates, documentIds, fromRecords };
}

/** The old notes' category words, as a category. */
export function categoryFromLegacy(value: string): CertCategory | null {
  if (/t[ōo]mua|provisional/i.test(value)) return "tomua";
  if (/t[ūu]turu|full 1/i.test(value)) return "tuturu";
  if (/p[ūu]mau|full 2/i.test(value)) return "pumau";
  return null;
}

/** "Certificated teacher" for safety checking: a practising certificate on file that hasn't expired. */
export function isCertificated(t: TeacherCertificate | null | undefined): boolean {
  return Boolean(t && (t.state === "current" || t.state === "expiring") && t.category !== "lat" && t.category !== "not_held");
}
