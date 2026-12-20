import { REQUIRED_STAFF_DOCUMENT_CATEGORIES, REQUIRED_QUALIFIED_DOCUMENT_CATEGORIES, STAFF_DOCUMENT_CATEGORIES } from "@/lib/constants";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";

/** Every category a staff document can be moved to, in the order the
 * profile shows them: required ones first, then the optional ones. The two
 * older CV categories are left out (an existing document keeps its own). */
export const STAFF_EDITABLE_DOCUMENT_CATEGORIES: StaffDocumentCategory[] = Array.from(
  new Set<StaffDocumentCategory>([...REQUIRED_STAFF_DOCUMENT_CATEGORIES, ...REQUIRED_QUALIFIED_DOCUMENT_CATEGORIES, ...STAFF_DOCUMENT_CATEGORIES])
);

/** The Documents filter's groups (staff profile redesign, stage 3). Every category belongs to one. */
export const STAFF_DOCUMENT_GROUPS: { key: string; label: string; description: string; categories: StaffDocumentCategory[] }[] = [
  { key: "employment", label: "Employment", description: "Agreement, job description, profile form and induction", categories: ["contract", "job_description", "staff_profile_form", "induction"] },
  { key: "identity", label: "Identity & recruitment", description: "Identification, CV, interview and work entitlement", categories: ["identification", "secondary_identification", "cv_interview", "cv_work_history", "interview_recruitment", "visa_work_entitlement"] },
  { key: "safety", label: "Safety & vetting", description: "Safety checking, Police vetting and child protection", categories: ["safety_check", "police_vet", "child_protection"] },
  { key: "qualifications", label: "Qualifications & first aid", description: "Teaching records, certificates, first aid and growth", categories: ["qualification", "first_aid", "professional_growth_cycle"] },
  { key: "pay", label: "Pay & tax", description: "Pay parity agreement, tax and KiwiSaver", categories: ["pay_parity_agreement", "tax_kiwisaver"] },
  { key: "other", label: "Other documents", description: "General and uncategorised files", categories: ["other"] },
];

export function groupOfCategory(category: string): string {
  return STAFF_DOCUMENT_GROUPS.find((g) => (g.categories as string[]).includes(category))?.key ?? "other";
}

export type DocFilter = { query: string; group: string; missingOnly: boolean };

/** Whether a document or required slot matches the Documents filter: its group, and the search words in its label or file names. */
export function matchesDocFilter(f: DocFilter | undefined, category: string, label: string, names: string[], missing: boolean): boolean {
  if (!f) return true;
  if (f.missingOnly && !missing) return false;
  if (f.group && f.group !== "all" && groupOfCategory(category) !== f.group) return false;
  const words = f.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [label, ...names].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}
