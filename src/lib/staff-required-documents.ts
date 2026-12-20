import { getRequiredStaffDocumentCategories } from "@/lib/constants";
import type { StaffDocument } from "@/lib/types";
import type { StaffContractType, StaffDocumentCategory, StaffQualificationStatus } from "@/lib/supabase/database.types";

export type RequiredDocumentSlot = {
  category: StaffDocumentCategory;
  /** Every document on file for this category, newest first — some
   * requirements (e.g. "Qualification & Teacher Registration") genuinely
   * need more than one piece of evidence, so a slot isn't limited to a
   * single file the way it used to be. */
  documents: StaffDocument[];
};

/** Groups documents by category — `documents` is expected already sorted
 * newest-first (as getStaffById returns it), so each category's list stays
 * newest-first too. */
function groupByCategory(documents: StaffDocument[]): Map<StaffDocumentCategory, StaffDocument[]> {
  const map = new Map<StaffDocumentCategory, StaffDocument[]>();
  for (const d of documents) {
    const existing = map.get(d.category);
    if (existing) existing.push(d);
    else map.set(d.category, [d]);
  }
  return map;
}

/** The required-document slots for this person's profile — 8 for everyone,
 * plus 2 more once they're ticked "Qualified" — each paired with every file
 * currently on hand for it (which may be more than one, or none). */
export function getRequiredDocumentSlots(
  qualificationStatus: StaffQualificationStatus,
  documents: StaffDocument[],
  contractType?: StaffContractType | null
): RequiredDocumentSlot[] {
  const grouped = groupByCategory(documents);
  return getRequiredStaffDocumentCategories(qualificationStatus, contractType).map((category) => ({
    category,
    documents: grouped.get(category) ?? [],
  }));
}

/** How many of the required slots are actually filled — used for both the
 * ring on the profile page and the "Profile X%" figure shown elsewhere. */
export function countRequiredDocuments(
  qualificationStatus: StaffQualificationStatus,
  documents: StaffDocument[],
  contractType?: StaffContractType | null
): { completed: number; total: number } {
  const required = getRequiredStaffDocumentCategories(qualificationStatus, contractType);
  const present = new Set(documents.map((d) => d.category));
  return { completed: required.filter((c) => present.has(c)).length, total: required.length };
}

// ---------------------------------------------------------------------------
// The one calculation of "which required documents are on file / missing".
// The Staff list, each profile and its Documents tab all use these two
// functions, so they can't disagree.
// ---------------------------------------------------------------------------

/** Everything that counts as on file for one person: the categories of their
 * uploaded documents, plus Police Verification when a Police vet result is
 * held in protected storage (0137). That result is deliberately not a staff
 * document, so it has to be counted here or it would look missing. */
export function categoriesOnFile(uploaded: Iterable<string>, protectedPoliceVet: boolean, safetyCheckRecorded = false): Set<string> {
  const onFile = new Set<string>(uploaded);
  if (protectedPoliceVet) onFile.add("police_vet");
  // A completed safety check recorded in Earlydesk counts without a PDF (0150).
  if (safetyCheckRecorded) onFile.add("safety_check");
  return onFile;
}

/** Required documents for this person, split into on file and missing. */
export function requiredDocumentStatus(
  qualificationStatus: StaffQualificationStatus,
  contractType: StaffContractType | null | undefined,
  onFile: Set<string>
): { required: StaffDocumentCategory[]; missing: StaffDocumentCategory[]; completed: number; total: number } {
  const required = getRequiredStaffDocumentCategories(qualificationStatus, contractType);
  const missing = required.filter((c) => !onFile.has(c));
  return { required, missing, completed: required.length - missing.length, total: required.length };
}

/** Anything on file that isn't one of the required categories — first aid,
 * visa/work entitlement, etc. — so nothing already uploaded goes missing
 * from view just because it's not part of the required set. */
export function getOtherDocuments(
  qualificationStatus: StaffQualificationStatus,
  documents: StaffDocument[],
  contractType?: StaffContractType | null
): StaffDocument[] {
  const required = new Set(getRequiredStaffDocumentCategories(qualificationStatus, contractType));
  return documents.filter((d) => !required.has(d.category));
}
