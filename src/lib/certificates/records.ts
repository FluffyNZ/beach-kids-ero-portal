import { isValidDate } from "@/lib/calendar/dates";

// Existing register extracts live under both Other and Qualification. A
// qualification review, by itself, is not the expiry of a practising certificate.
export const CERTIFICATE_DOC_SELECT = "id, staff_id, category, original_filename, expiry_date, notes";
export const CERTIFICATE_QUAL_SELECT = "staff_id, registration_status, notes";

type DocumentRow = {
  id: string;
  staff_id: string;
  category: string;
  original_filename: string;
  expiry_date: string | null;
  notes: string | null;
};
type QualificationRow = { staff_id: string; registration_status: string | null; notes: string | null };

export type PractisingCertificate = {
  staffId: string;
  expiry: string;
  category: string;
  registration: string | null;
  registeredName: string | null;
};

const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Parse only a labelled expiry. Don't infer dates from unrelated staff notes
 * or rely on the server's locale to interpret a day/month value. */
export function recordedExpiry(notes: string): string | null {
  const value = notes.match(/^\s*practi[cs]ing certificate expiry(?: date)?:[ \t]*([^\r\n]+)/im)?.[1].trim().replace(/\.$/, "");
  if (!value) return null;
  if (isValidDate(value)) return value;
  const match = /^(\d{1,2})[ /-]([a-z]+|\d{1,2})[ /-](\d{4})$/i.exec(value);
  if (!match) return null;
  const [, day, rawMonth, year] = match;
  const m = rawMonth.toLowerCase().replace(/^sept$/, "sep");
  const month = /^\d+$/.test(m) ? Number(m) : months.findIndex((name) => name === m || name.slice(0, 3) === m) + 1;
  const iso = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isValidDate(iso) ? iso : null;
}

// Never copy unstructured notes into a reminder.
export function certificateType(value: string): string {
  if (/^(?:t[ōo]mua|prov(?:isional)?)\b/i.test(value)) return "Tōmua / Provisional";
  if (/^(?:t[ūu]turu|full\s*1)\b/i.test(value)) return "Tūturu / Full 1";
  if (/^(?:p[ūu]mau|full\s*2)\b/i.test(value)) return "Pūmau / Full 2";
  return "";
}

export function registerFields(notes: string) {
  return {
    registeredName: notes.match(/\bTeaching Council register(?: extract for|:)[ \t]*([\p{L}\p{M} ’'\-]{2,100})(?=\.|\r?\n|$)/iu)?.[1].trim() || null,
    registration: notes.match(/\bregistration (?:number|no\.?):[ \t]*(\d{3,10})\b/i)?.[1] ?? null,
    category: certificateType(notes.match(/\bpracti[cs]ing certificate(?: category)?:[ \t]*([^\r\n.]+)/i)?.[1].trim() ?? ""),
  };
}

export function isRegisterDocument(d: DocumentRow, notedDate: string | null) {
  if (d.category !== "qualification" && d.category !== "other") return false;
  const filename = d.original_filename.replace(/[-_]+/g, " ");
  return /\b(?:teaching council register|practi[cs]ing certificate)\b/i.test(filename)
    || /\b(?:teaching council register extract|practi[cs]ing certificate(?: category)?:)/i.test(d.notes ?? "")
    || (d.category === "qualification" && notedDate !== null && d.expiry_date === notedDate);
}

/** Resolve across both sources before filtering dates. Keep the matched
 * document ids so Calendar can exclude even superseded register extracts
 * from generic document reminders, without hiding unrelated Other files. */
export function certificateRecords(documents: DocumentRow[], qualifications: QualificationRow[]) {
  const certificates = new Map<string, PractisingCertificate>();
  const documentIds = new Set<string>();
  const profiles = new Map<string, Omit<PractisingCertificate, "expiry"> & { expiry: string | null }>();
  for (const q of qualifications) {
    const fields = registerFields(q.notes ?? "");
    const expiry = recordedExpiry(q.notes ?? "");
    const category = certificateType(q.registration_status?.trim() ?? "") || fields.category;
    const profile = { ...fields, category, staffId: q.staff_id, expiry };
    if (expiry) certificates.set(q.staff_id, { ...profile, expiry });
    profiles.set(q.staff_id, profile);
  }
  for (const d of documents) {
    const profile = profiles.get(d.staff_id);
    if (!isValidDate(d.expiry_date) || !isRegisterDocument(d, profile?.expiry ?? null)) continue;
    documentIds.add(d.id);
    const current = certificates.get(d.staff_id);
    if (current && current.expiry > d.expiry_date) continue;
    const fields = registerFields(d.notes ?? "");
    certificates.set(d.staff_id, {
      staffId: d.staff_id,
      expiry: d.expiry_date,
      category: fields.category || profile?.category || "",
      registration: fields.registration ?? profile?.registration ?? null,
      registeredName: fields.registeredName ?? profile?.registeredName ?? null,
    });
  }
  return { certificates, documentIds };
}

export function resolveCertificates(documents: DocumentRow[], qualifications: QualificationRow[]) {
  return certificateRecords(documents, qualifications).certificates;
}
