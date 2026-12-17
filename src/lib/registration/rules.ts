// Teaching Council registration, practising certificates and teaching
// qualifications (0140). Pure: no database access, so every rule is tested on
// its own. Nothing here decides someone is verified because a date exists:
// only a recorded register check that matched the current certificate counts.
import { certificateType, isRegisterDocument, recordedExpiry, registerFields } from "@/lib/certificates/records";

export type CertCategory = "tomua" | "tuturu" | "pumau" | "lat" | "other" | "not_held";
export type RegistrationStatus = "registered" | "not_registered" | "not_recorded" | "other";
export type CheckResult = "matches" | "differs" | "not_found";
export type CertState = "current" | "expiring" | "expired" | "not_recorded" | "not_held";

/** Teaching Council names, checked 17 Dec 2026 (teachingcouncil.nz, types of practising certificates). */
export const CATEGORY_OPTIONS: Array<{ value: CertCategory; label: string; long: string }> = [
  { value: "tomua", label: "Tōmua – Provisional", long: "Tiwhikete Whakaakoranga Tōmua | Provisional Practising Certificate" },
  { value: "tuturu", label: "Tūturu – Full (Category One)", long: "Tiwhikete Whakaakoranga Tūturu | Full Practising Certificate (Category One)" },
  { value: "pumau", label: "Pūmau – Full (Category Two)", long: "Tiwhikete Whakaakoranga Pūmau | Full Practising Certificate (Category Two)" },
  { value: "lat", label: "Limited Authority to Teach", long: "Tūranga Whakaako Whai-herenga | Limited Authority to Teach (not a practising certificate)" },
  { value: "other", label: "Other (describe)", long: "Other" },
  { value: "not_held", label: "Not held", long: "No practising certificate held" },
];
export const STATUS_OPTIONS: Array<{ value: RegistrationStatus; label: string }> = [
  { value: "registered", label: "Registered" },
  { value: "not_registered", label: "Not registered" },
  { value: "not_recorded", label: "Not yet recorded" },
  { value: "other", label: "Other (describe)" },
];
export const QUAL_TYPES = [
  { value: "certificate", label: "Certificate" },
  { value: "diploma", label: "Diploma" },
  { value: "degree", label: "Bachelor's degree" },
  { value: "graduate_diploma", label: "Graduate diploma" },
  { value: "postgraduate", label: "Postgraduate" },
  { value: "other", label: "Other" },
] as const;
export const SECTORS = [
  { value: "ece", label: "Early childhood (ECE)" },
  { value: "primary", label: "Primary" },
  { value: "ece_primary", label: "ECE and primary" },
  { value: "secondary", label: "Secondary" },
  { value: "other", label: "Other" },
] as const;
export const NZQA_OPTIONS = [
  { value: "not_needed", label: "Not needed (NZ qualification)" },
  { value: "needed", label: "Needed, not started" },
  { value: "in_progress", label: "In progress" },
  { value: "assessed", label: "Assessed" },
] as const;
export const RECOGNITION_OPTIONS = [
  { value: "recognised_ece", label: "Recognised ECE teaching qualification" },
  { value: "recognised_other", label: "Recognised teaching qualification (other sector)" },
  { value: "awaiting", label: "Awaiting recognition" },
  { value: "not_recognised", label: "Not recognised" },
  { value: "not_checked", label: "Not checked" },
] as const;

/** "Expiring soon" window (decided 17 Dec 2026). */
export const EXPIRING_DAYS = 90;

export type Registration = {
  staffId: string;
  registeredName: string | null;
  registrationNumber: string | null;
  status: RegistrationStatus;
  statusNote: string | null;
  notes: string | null;
  source: "entered" | "moved";
  sourceNote: string | null;
  version: number;
};
export type Certificate = {
  id: string;
  staffId: string;
  category: CertCategory;
  categoryOther: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  annotations: string | null;
  documentId: string | null;
  source: "entered" | "moved" | "renewal";
  sourceNote: string | null;
  supersedesId: string | null;
  supersededAt: string | null;
  removedAt: string | null;
  removedReason: string | null;
  version: number;
  createdAt: string;
};
export type RegisterCheck = {
  id: string;
  staffId: string;
  certificateId: string | null;
  certificateVersion: number | null;
  checkedOn: string;
  checkedByName: string;
  numberSeen: string | null;
  categorySeen: CertCategory | null;
  expiresSeen: string | null;
  annotationsSeen: string | null;
  result: CheckResult;
  note: string | null;
  createdAt: string;
};
export type TeachingQualification = {
  id: string;
  staffId: string;
  title: string;
  nzqfLevel: number | null;
  type: string | null;
  institution: string | null;
  country: string | null;
  completedOn: string | null;
  sector: string | null;
  nzqaAssessment: string | null;
  nzqaReference: string | null;
  recognition: string;
  documentId: string | null;
  notes: string | null;
  removedAt: string | null;
  removedReason: string | null;
  version: number;
  createdAt: string;
};

export function categoryLabel(c: CertCategory | null | undefined, other?: string | null): string {
  if (!c) return "Not yet recorded";
  if (c === "other") return other?.trim() || "Other";
  return CATEGORY_OPTIONS.find((o) => o.value === c)?.label ?? c;
}
export function statusLabel(s: RegistrationStatus, note?: string | null): string {
  if (s === "other") return note?.trim() || "Other";
  return STATUS_OPTIONS.find((o) => o.value === s)?.label ?? s;
}
export const optionLabel = (list: ReadonlyArray<{ value: string; label: string }>, v: string | null | undefined) => (v ? list.find((o) => o.value === v)?.label ?? v : null);

const DAY = 86400000;
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

/** The newest certificate that isn't history or removed. */
export function currentCertificate(certs: Certificate[]): Certificate | null {
  return certs.find((c) => !c.supersededAt && !c.removedAt) ?? null;
}
/** Earlier certificates, newest expiry first (removed ones are listed separately). */
export function certificateHistory(certs: Certificate[]): Certificate[] {
  return certs
    .filter((c) => c.supersededAt && !c.removedAt)
    .sort((a, b) => (b.expiresOn ?? "").localeCompare(a.expiresOn ?? "") || b.createdAt.localeCompare(a.createdAt));
}

/** From the dates only. "Current" never means verified. */
export function certState(cert: Certificate | null, today: string, window = EXPIRING_DAYS): CertState {
  if (!cert) return "not_recorded";
  if (cert.category === "not_held") return "not_held";
  if (!cert.expiresOn) return "not_recorded";
  if (cert.expiresOn < today) return "expired";
  return daysBetween(today, cert.expiresOn) <= window ? "expiring" : "current";
}
export const STATE_LABEL: Record<CertState, string> = {
  current: "Current",
  expiring: "Expiring soon",
  expired: "Expired",
  not_recorded: "Not recorded",
  not_held: "Not held",
};
export const STATE_TONE: Record<CertState, "ready" | "attention" | "action" | "neutral"> = {
  current: "ready",
  expiring: "attention",
  expired: "action",
  not_recorded: "neutral",
  not_held: "neutral",
};

/** Verified only by a matching register check recorded against this certificate as it now stands. */
export function verifiedBy(cert: Certificate | null, checks: RegisterCheck[]): RegisterCheck | null {
  if (!cert) return null;
  return (
    checks
      .filter((k) => k.result === "matches" && k.certificateId === cert.id && k.certificateVersion === cert.version)
      .sort((a, b) => b.checkedOn.localeCompare(a.checkedOn) || b.createdAt.localeCompare(a.createdAt))[0] ?? null
  );
}
export function lastCheck(checks: RegisterCheck[]): RegisterCheck | null {
  return [...checks].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}
/** A certificate that's on file (with a category other than Not held) but has no matching check for its current details. */
export function awaitingVerification(cert: Certificate | null, checks: RegisterCheck[]): boolean {
  return Boolean(cert && cert.category !== "not_held" && !verifiedBy(cert, checks));
}

/** "Surname, First names" as the register's name search expects. */
export function registerSearchName(name: string): string {
  const parts = name.replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(" ")}` : parts.join(" ");
}
/** The public register, with the number (or else the name) filled in. */
export function registerUrl(number: string | null, name: string): string {
  const url = new URL("https://teachingcouncil.nz/en/find-a-registered-teacher");
  url.searchParams.set("teacherType", "Teacher");
  url.searchParams.set("name", number ? "" : registerSearchName(name));
  url.searchParams.set("regNum", number ?? "");
  return url.toString();
}

/** The certificate category from wording used in existing notes ("Tūturu/Full 1", "Provisional", "Full 2"). */
export function categoryFromText(value: string | null | undefined): CertCategory | null {
  const t = certificateType((value ?? "").trim());
  if (t.startsWith("Tōmua")) return "tomua";
  if (t.startsWith("Tūturu")) return "tuturu";
  if (t.startsWith("Pūmau")) return "pumau";
  return null;
}

// ---------------------------------------------------------------------------
// Moving details out of existing notes and documents
// ---------------------------------------------------------------------------

export type MoveSource = { label: string; registrationNumber: string | null; registeredName: string | null; category: CertCategory | null; expiry: string | null; documentId?: string };
export type MovePlan =
  | { kind: "done" }
  | { kind: "nothing" }
  | { kind: "missing"; what: string[]; sources: MoveSource[] }
  | { kind: "review"; problems: string[]; sources: MoveSource[] }
  | { kind: "ready"; registrationNumber: string | null; registeredName: string | null; category: CertCategory | null; expiry: string | null; documentId: string | null; sources: MoveSource[]; sourceNote: string };

type QualRow = { staff_id: string; qualification_status?: string | null; registration_status: string | null; notes: string | null };
type DocRow = { id: string; staff_id: string; category: string; original_filename: string; expiry_date: string | null; notes: string | null };

/**
 * What can be moved for one person. Every value found in a source must agree
 * with every other source; anything that disagrees goes to review. A number
 * that appears for more than one person (passed in as `numbersInUse`) is a
 * conflict too. Never guesses: missing stays missing.
 */
export function movePlan(input: {
  hasRecords: boolean;
  qual: QualRow | null;
  documents: DocRow[];
  /** Registration numbers found for other staff, or already on other registrations. */
  otherNumbers: Set<string>;
  today: string;
}): MovePlan {
  if (input.hasRecords) return { kind: "done" };
  const sources: MoveSource[] = [];
  const q = input.qual;
  const notes = q?.notes ?? "";
  if (notes.trim()) {
    const f = registerFields(notes);
    const s: MoveSource = { label: "Qualifications notes", registrationNumber: f.registration, registeredName: f.registeredName, category: categoryFromText(f.category), expiry: recordedExpiry(notes) };
    if (s.registrationNumber || s.registeredName || s.category || s.expiry) sources.push(s);
  }
  if (q?.registration_status?.trim()) {
    sources.push({ label: "Registration status box", registrationNumber: null, registeredName: null, category: categoryFromText(q.registration_status), expiry: null });
  }
  const notedExpiry = recordedExpiry(notes);
  for (const d of input.documents) {
    if (!isRegisterDocument(d, notedExpiry)) continue;
    const f = registerFields(d.notes ?? "");
    sources.push({ label: `Document: ${d.original_filename}`, registrationNumber: f.registration, registeredName: f.registeredName, category: categoryFromText(f.category), expiry: d.expiry_date, documentId: d.id });
  }
  if (q?.registration_status?.trim() && !categoryFromText(q.registration_status)) {
    return { kind: "review", problems: [`The registration status box says "${q.registration_status.trim()}", which isn't a certificate category Earlydesk recognises.`], sources };
  }
  if (!sources.length) {
    return q?.qualification_status === "qualified" ? { kind: "missing", what: ["registration number", "certificate category", "certificate expiry"], sources } : { kind: "nothing" };
  }
  const distinct = <K extends keyof MoveSource>(k: K) => Array.from(new Set(sources.map((s) => s[k]).filter((v): v is NonNullable<MoveSource[K]> => v !== null && v !== undefined && v !== "")));
  const problems: string[] = [];
  const numbers = distinct("registrationNumber") as string[];
  const names = distinct("registeredName") as string[];
  const categories = distinct("category") as CertCategory[];
  const expiries = distinct("expiry") as string[];
  if (numbers.length > 1) problems.push(`Different registration numbers: ${numbers.join(", ")}.`);
  if (names.length > 1 && new Set(names.map((n) => n.toLowerCase())).size > 1) problems.push(`Different registered names: ${names.join("; ")}.`);
  if (categories.length > 1) problems.push(`Different certificate categories: ${categories.map((c) => categoryLabel(c)).join(", ")}.`);
  if (expiries.length > 1) problems.push(`Different expiry dates: ${expiries.join(", ")}.`);
  if (numbers.length === 1 && input.otherNumbers.has(numbers[0])) problems.push(`Registration number ${numbers[0]} is also recorded for someone else.`);
  if (expiries.length === 1 && categories.length === 0) problems.push("An expiry date is recorded but no certificate category.");
  if (problems.length) return { kind: "review", problems, sources };
  const expiry = expiries[0] ?? null;
  const missing: string[] = [];
  if (!numbers.length) missing.push("registration number");
  if (!categories.length) missing.push("certificate category");
  if (!expiry && categories.length) missing.push("certificate expiry");
  if (!numbers.length && !expiry) return { kind: "missing", what: missing, sources };
  const docs = sources.filter((s) => s.documentId && s.expiry === expiry);
  return {
    kind: "ready",
    registrationNumber: numbers[0] ?? null,
    registeredName: names[0] ?? null,
    category: categories[0] ?? null,
    expiry,
    documentId: docs.length === 1 ? docs[0].documentId! : null,
    sources,
    sourceNote: `Moved from ${listWords(sources.map((s) => (s.documentId ? "a register document" : `the ${s.label.toLowerCase()}`)).filter((v, i, a) => a.indexOf(v) === i))}, ${longDateNz(input.today)}`,
  };
}

function listWords(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function longDateNz(d: string | null | undefined): string {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}
