// Protected Police vet results (0137): labels, file names and when a result
// is due for destruction. Pure, so the rules are tested on their own.
// Decided 17 Dec 2026: every result is kept while the person works here;
// once they've left, each result is listed for destruction, and an admin
// confirms each one. Nothing is destroyed automatically.

export type PoliceVetKind = "nz_police" | "overseas_certificate";
export type PoliceVetOutcome = "no_information" | "information_released";

export type PoliceVetResult = {
  id: string;
  staffId: string;
  kind: PoliceVetKind;
  country: string | null;
  vetDate: string | null;
  reference: string | null;
  outcome: PoliceVetOutcome | null;
  receivedOn: string | null;
  filename: string | null;
  mimeType: string | null;
  size: number | null;
  movedFromDocumentId: string | null;
  uploadedAt: string;
  uploadedByName: string | null;
  destroyedAt: string | null;
  destroyedByName: string | null;
  destructionReason: string | null;
  version: number;
};

export const KIND_LABEL: Record<PoliceVetKind, string> = { nz_police: "NZ Police vet", overseas_certificate: "Overseas police certificate" };
export const OUTCOME_LABEL: Record<PoliceVetOutcome, string> = { no_information: "No information held", information_released: "Information released" };
export const ACTION_LABEL: Record<string, string> = { uploaded: "Uploaded", moved: "Moved to protected storage", viewed: "Opened", downloaded: "Downloaded", corrected: "Details corrected", destroyed: "Destroyed" };

/** Wording for the vetting consent pack: the person is told how long it's kept and why (Ministry of Education). */
export const CONSENT_WORDING =
  "Your Police vet result is used only to safety check you as a children's worker. It is kept securely, seen only by Beach Kids' administrators, kept while you work at Beach Kids, and then destroyed.";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const EXT_BY_MIME: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/webp": "webp" };

/** The file type to store it as, or null if it isn't a PDF or a picture. */
export function storedExtension(mimeType: string | null | undefined, filename: string | null | undefined): string | null {
  const byMime = EXT_BY_MIME[(mimeType ?? "").toLowerCase()];
  if (byMime) return byMime;
  const ext = (filename ?? "").toLowerCase().match(/\.(pdf|jpe?g|png|heic|webp)$/)?.[1];
  return ext ? (ext === "jpeg" ? "jpg" : ext) : null;
}

/** Where the file goes in the protected store: the person's folder and a random name (never their name). */
export function storedPath(staffId: string, fileId: string, ext: string): string {
  return `${staffId}/${fileId}.${ext}`;
}

/** Due for destruction: the person has left (not active, or their end date has passed). */
export function dueForDestruction(r: Pick<PoliceVetResult, "destroyedAt">, staff: { status: string | null; endDate: string | null }, today: string): boolean {
  if (r.destroyedAt) return false;
  return staff.status !== "active" || Boolean(staff.endDate && staff.endDate < today);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function shortDate(d: string | null | undefined): string {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return "—";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

/** How a result is named in lists and the safety check (its file name stays in the protected store). */
export function resultTitle(r: Pick<PoliceVetResult, "kind" | "vetDate" | "country" | "reference">): string {
  const what = r.kind === "overseas_certificate" ? `Overseas police certificate${r.country ? ` (${r.country})` : ""}` : "Police vet result";
  return `${what}, ${r.vetDate ? shortDate(r.vetDate) : "date not recorded"}${r.reference ? ` · ${r.reference}` : ""}`;
}

export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
