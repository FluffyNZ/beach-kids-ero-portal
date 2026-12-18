// Teaching Council registration, stage 3: the staff-wide Registrations view,
// with the same rows as its PDF and CSV. Pure: no database access.
//
// Who's listed: every current staff member who is marked Qualified, or has any
// registration or certificate details (from the records, or their notes if not
// moved yet). Nothing here calls anyone verified because a date exists: only a
// matching register check counts, and anything from notes is "not checked".
import type { TeacherCertificate } from "@/lib/certificates/current";
import { STATE_LABEL, longDateNz, type CertState } from "@/lib/registration/rules";

export type RegisterFilter = "all" | "current" | "expiring" | "expired" | "missing" | "awaiting";
export const FILTERS: Array<{ value: RegisterFilter; label: string }> = [
  { value: "all", label: "Everyone" },
  { value: "current", label: "Current" },
  { value: "expiring", label: "Expiring soon" },
  { value: "expired", label: "Expired" },
  { value: "missing", label: "Missing" },
  { value: "awaiting", label: "Awaiting verification" },
];
export const asFilter = (v: string | null | undefined): RegisterFilter => (FILTERS.some((f) => f.value === v) ? (v as RegisterFilter) : "all");

export type RegisterStaff = { id: string; name: string; role: string | null; qualified: boolean };

export type RegistrationRow = {
  staffId: string;
  name: string;
  role: string | null;
  /** Shown only when it differs from their everyday name (a surname change, say). */
  registeredName: string | null;
  number: string | null;
  certificate: string;
  expiry: string | null;
  state: CertState;
  stateText: string;
  /** "Register checked 12 December 2026", "Awaiting verification", "From notes, not checked" or "—". */
  verification: string;
  verifiedOn: string | null;
  awaiting: boolean;
  missing: boolean;
  source: "records" | "notes" | "none";
};

const sameName = (a: string, b: string) => a.replace(/\s*\(.*?\)\s*/g, " ").trim().toLowerCase() === b.replace(/\s*\(.*?\)\s*/g, " ").trim().toLowerCase();

export function registrationRows(staff: RegisterStaff[], certs: Map<string, TeacherCertificate>): RegistrationRow[] {
  return staff
    .filter((s) => s.qualified || certs.has(s.id))
    .map((s): RegistrationRow => {
      const c = certs.get(s.id) ?? null;
      const state: CertState = c?.state ?? "not_recorded";
      const missing = state === "not_recorded";
      const notHeld = state === "not_held";
      return {
        staffId: s.id,
        name: s.name,
        role: s.role,
        registeredName: c?.registeredName && !sameName(c.registeredName, s.name) ? c.registeredName : null,
        number: c?.registrationNumber ?? null,
        certificate: notHeld ? "Not held" : c?.expiry || c?.category ? c.label : "Not recorded",
        expiry: c?.expiry ?? null,
        state,
        stateText: missing ? "Missing" : STATE_LABEL[state],
        verification: !c || missing || notHeld ? "—" : c.source === "notes" ? "From notes, not checked" : c.verifiedOn ? `Register checked ${longDateNz(c.verifiedOn)}` : "Awaiting verification",
        verifiedOn: c?.source === "records" ? c.verifiedOn : null,
        awaiting: Boolean(c && !missing && !notHeld && (c.source === "notes" || c.awaiting)),
        missing,
        source: c?.source ?? "none",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function matchesFilter(r: RegistrationRow, f: RegisterFilter): boolean {
  if (f === "all") return true;
  if (f === "missing") return r.missing;
  if (f === "awaiting") return r.awaiting;
  return r.state === f;
}

/** Name, registered name or registration number. */
export function matchesSearch(r: RegistrationRow, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [r.name, r.registeredName ?? "", r.number ?? ""].some((v) => v.toLowerCase().includes(t));
}

export function filterRows(rows: RegistrationRow[], f: RegisterFilter, q: string): RegistrationRow[] {
  return rows.filter((r) => matchesFilter(r, f) && matchesSearch(r, q));
}

export function registerCounts(rows: RegistrationRow[]): Record<RegisterFilter, number> {
  return Object.fromEntries(FILTERS.map((f) => [f.value, rows.filter((r) => matchesFilter(r, f.value)).length])) as Record<RegisterFilter, number>;
}

/** What the list shows, in words, for the PDF heading and file names. */
export function filterWords(f: RegisterFilter, q: string): string {
  const label = FILTERS.find((x) => x.value === f)!.label;
  return [f === "all" ? null : label, q.trim() ? `matching “${q.trim()}”` : null].filter(Boolean).join(", ");
}

/** A cell that starts like a formula is opened as text by spreadsheets, not run. */
function csvCell(v: string | null | undefined): string {
  let s = v ?? "";
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function registrationCsv(rows: RegistrationRow[]): string {
  const head = ["Staff member", "Registered name", "Registration number", "Practising certificate", "Expires", "Status", "Verification", "Details from"];
  const lines = rows.map((r) =>
    [r.name, r.registeredName, r.number, r.certificate, r.expiry ?? "", r.stateText, r.verification, r.source === "records" ? "Registration records" : r.source === "notes" ? "Qualifications notes (not moved)" : ""].map(csvCell).join(","),
  );
  // A byte-order mark so Excel reads the macrons (Tōmua, Tūturu, Pūmau) correctly.
  return "\uFEFF" + [head.join(","), ...lines].join("\r\n") + "\r\n";
}

export function registerFileName(today: string, ext: "pdf" | "csv"): string {
  return `Teaching Council registrations ${today}.${ext}`;
}
