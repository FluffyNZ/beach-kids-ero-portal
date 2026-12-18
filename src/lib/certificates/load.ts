import "server-only";
import { certificateRecords, CERTIFICATE_DOC_SELECT, CERTIFICATE_QUAL_SELECT } from "@/lib/certificates/records";
import { mergeCertificates, NO_RECORDS, teacherCertificates, type RegisterRecords } from "@/lib/certificates/current";

// Reads practising certificates for renewal emails, Calendar, Home, safety
// checking and pay parity (Teaching Council registration, stage 2). Works with
// the signed-in client or the scheduler's service client. Before 0140, or for a
// login the registration records aren't shared with, the old notes are used.

type Db = any;
const notReady = (m: string | undefined) => /teacher_|practising_certificates|does not exist|schema cache|not find/i.test(m ?? "");

/** The 0140 records (registrations, certificates, register checks). Empty before 0140. */
export async function loadRegisterRecords(db: Db, staffId?: string): Promise<RegisterRecords> {
  const q = (table: string, cols: string) => {
    const base = db.from(table).select(cols);
    return staffId ? base.eq("staff_id", staffId) : base;
  };
  const [regs, certs, checks] = await Promise.all([
    q("teacher_registrations", "staff_id, registered_name, registration_number"),
    q("practising_certificates", "id, staff_id, category, category_other, expires_on, document_id, superseded_at, removed_at, version, created_at"),
    q("teacher_register_checks", "id, staff_id, certificate_id, certificate_version, checked_on, result, created_at"),
  ]);
  const err = regs.error ?? certs.error ?? checks.error;
  if (err) {
    if (notReady(err.message)) return NO_RECORDS;
    throw new Error("Could not read Teaching Council registration records.");
  }
  return { regs: regs.data ?? [], certs: certs.data ?? [], checks: checks.data ?? [] };
}

/** The old notes and register extracts. */
export async function loadNoteCertificates(db: Db, staffId?: string) {
  let docs = db.from("staff_documents").select(CERTIFICATE_DOC_SELECT).in("category", ["other", "qualification"]).not("expiry_date", "is", null);
  let quals = db.from("staff_qualifications").select(CERTIFICATE_QUAL_SELECT);
  if (staffId) {
    docs = docs.eq("staff_id", staffId);
    quals = quals.eq("staff_id", staffId);
  }
  const [d, q] = await Promise.all([docs, quals]);
  if (d.error || q.error) throw new Error("Could not read practising certificates.");
  return certificateRecords(d.data ?? [], q.data ?? []);
}

/** One certificate (with an expiry) per person: records first, notes for anyone not yet moved. */
export async function loadCertificates(db: Db, staffId?: string) {
  const [old, records] = await Promise.all([loadNoteCertificates(db, staffId), loadRegisterRecords(db, staffId)]);
  return mergeCertificates(old, records);
}

/** Everyone's certificate, with its state and verification, for people-facing screens. */
export async function loadTeacherCertificates(db: Db, today: string, staffId?: string) {
  const [old, records] = await Promise.all([loadNoteCertificates(db, staffId), loadRegisterRecords(db, staffId)]);
  return teacherCertificates(old, records, today);
}
