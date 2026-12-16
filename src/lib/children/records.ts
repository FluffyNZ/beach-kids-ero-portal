// Child enrolment records — the shared rules for details, contacts,
// allergies, restrictions and permissions (migration 0084). Pure functions
// and constants only: no database, no secrets, safe in the browser and in
// tests. The server code (lib/data/child-records.ts, lib/actions/
// child-records.ts) and every screen use these, so "who may collect" and
// "is this permission current" are worked out the same way everywhere.

import { getCurrentAge } from "@/lib/age";
import { isEceEligible } from "@/lib/constants";

// ---------------------------------------------------------------------------
// Child details
// ---------------------------------------------------------------------------

export const GENDER_OPTIONS = ["Female", "Male", "Another gender", "Prefer not to say"] as const;

/** Common choices; anything else can be written in. Stored as plain text so
 * a family's own description is kept exactly. */
export const ETHNICITY_OPTIONS = [
  "NZ European / Pākehā",
  "Māori",
  "Samoan",
  "Cook Islands Māori",
  "Tongan",
  "Niuean",
  "Fijian",
  "Chinese",
  "Indian",
  "Filipino",
  "Other European",
  "Other Pacific peoples",
  "Other Asian",
  "Middle Eastern / Latin American / African",
] as const;

export const LANGUAGE_OPTIONS = [
  "English",
  "Te reo Māori",
  "NZ Sign Language",
  "Samoan",
  "Tongan",
  "Cook Islands Māori",
  "Hindi",
  "Punjabi",
  "Mandarin",
  "Cantonese",
  "Tagalog",
  "Afrikaans",
] as const;

/** Trims, drops blanks and case-insensitive duplicates, keeps order. */
export function cleanList(values: Array<string | null | undefined>, max = 12): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    const t = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

export function isIsoDate(v: string | null | undefined): v is string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Whether a change to the date of birth would change the child's fees:
 * fees use the age from the date of birth when there is one, otherwise the
 * age that was entered. 20 Hours ECE starts at 3. */
export function feeEffectOfDob(
  current: { date_of_birth: string | null; age_years: number | null },
  nextDob: string | null,
  today: string
): { before: boolean; after: boolean; changes: boolean } {
  const asOf = new Date(`${today}T12:00:00Z`);
  const ageNow = (dob: string | null) => (dob ? getCurrentAge(dob, asOf)?.years ?? null : current.age_years);
  const before = isEceEligible(ageNow(current.date_of_birth));
  const after = isEceEligible(ageNow(nextDob));
  return { before, after, changes: before !== after };
}

// ---------------------------------------------------------------------------
// Contacts and collection
// ---------------------------------------------------------------------------

export type ContactRow = {
  id: string;
  child_id: string;
  full_name: string;
  relationship: string | null;
  phone: string | null;
  alt_phone: string | null;
  email: string | null;
  call_priority: number | null;
  is_parent_guardian: boolean;
  is_primary_caregiver: boolean;
  is_emergency_contact: boolean;
  can_pick_up: boolean;
  conditional_access: boolean;
  forbidden_access: boolean;
  notes: string | null;
  person_id: string | null;
  /** Migration 0091 — undefined until that update is applied. */
  postal_address?: string | null;
};

export type RestrictionKind = "must_not_collect" | "no_contact_or_collection" | "conditional_only" | "information_only";

export const RESTRICTION_KIND_LABEL: Record<RestrictionKind, string> = {
  must_not_collect: "Must not collect",
  no_contact_or_collection: "No contact and must not collect",
  conditional_only: "Contact or collection only under stated conditions",
  information_only: "No information or photos (collection not affected)",
};

export const RESTRICTION_KINDS = Object.keys(RESTRICTION_KIND_LABEL) as RestrictionKind[];

/** Restrictions that limit who can collect. An information-only one never does. */
export function limitsCollection(kind: RestrictionKind): boolean {
  return kind !== "information_only";
}

export type RestrictionRow = {
  id: string;
  child_id: string;
  person_name: string;
  contact_id: string | null;
  person_id: string | null;
  kind: RestrictionKind;
  restriction_text: string;
  staff_instructions: string;
  starts_on: string | null;
  ends_on: string | null;
  archived_at: string | null;
  /** Migration 0127. Does it also cover information and photos about the
   * child? null = not answered yet; undefined = 0127 not applied. */
  covers_information?: boolean | null;
};

/** Yes, no, or not answered yet — for the information question. */
export function informationAnswer(r: Pick<RestrictionRow, "kind" | "covers_information">): "yes" | "no" | "unanswered" {
  if (r.kind === "information_only" || r.covers_information === true) return "yes";
  if (r.covers_information === false) return "no";
  return "unanswered";
}

export function normName(n: string | null | undefined): string {
  return String(n ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** In force today (not archived, within its dates). */
export function restrictionActive(r: RestrictionRow, today: string): boolean {
  if (r.archived_at) return false;
  if (r.starts_on && r.starts_on > today) return false;
  if (r.ends_on && r.ends_on < today) return false;
  return true;
}

const KIND_RANK: Record<RestrictionKind, number> = { no_contact_or_collection: 0, must_not_collect: 1, conditional_only: 2, information_only: 3 };

function matches(c: Pick<ContactRow, "id" | "child_id" | "full_name" | "person_id">, r: RestrictionRow): boolean {
  return r.child_id === c.child_id && (r.contact_id === c.id || (r.person_id !== null && r.person_id === c.person_id) || (normName(r.person_name) !== "" && normName(r.person_name) === normName(c.full_name)));
}

/** The strongest current collection restriction that matches a contact:
 * linked to that contact, to the same shared person, or with the same
 * name. Information-only restrictions never count here. */
export function restrictionFor(c: Pick<ContactRow, "id" | "child_id" | "full_name" | "person_id">, restrictions: RestrictionRow[], today: string): RestrictionRow | null {
  const hits = restrictions.filter((r) => limitsCollection(r.kind) && restrictionActive(r, today) && matches(c, r));
  hits.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  return hits[0] ?? null;
}

/** A current restriction that says staff must not share information or
 * photos with this person (answered yes, or information-only). */
export function informationRestrictionFor(c: Pick<ContactRow, "id" | "child_id" | "full_name" | "person_id">, restrictions: RestrictionRow[], today: string): RestrictionRow | null {
  return restrictions.find((r) => restrictionActive(r, today) && informationAnswer(r) === "yes" && matches(c, r)) ?? null;
}

export type PickupEntry = {
  contact: ContactRow;
  /** May be released the child: marked "may collect", not marked "no
   * access", and no current restriction applies to them. */
  cleared: boolean;
  /** Marked "may collect" but a current restriction applies — shown as a
   * conflict, never as cleared. */
  conflict: boolean;
  restriction: RestrictionRow | null;
};

/** Same rule as the database view child_pickup_status. */
export function pickupStatus(contacts: ContactRow[], restrictions: RestrictionRow[], today: string): PickupEntry[] {
  return contacts.map((c) => {
    const restriction = restrictionFor(c, restrictions, today);
    return {
      contact: c,
      cleared: c.can_pick_up && !c.forbidden_access && !restriction,
      conflict: c.can_pick_up && Boolean(restriction),
      restriction,
    };
  });
}

/** Call order: set priority first (1, 2, …), then parents/guardians, then
 * emergency contacts, then everyone else, by name. */
export function sortContacts<T extends ContactRow>(list: T[]): T[] {
  const rank = (c: ContactRow) => (c.forbidden_access ? 3 : c.is_parent_guardian ? 0 : c.is_emergency_contact ? 1 : 2);
  return list.slice().sort((a, b) => {
    const pa = a.call_priority ?? 99;
    const pb = b.call_priority ?? 99;
    if (pa !== pb) return pa - pb;
    return rank(a) - rank(b) || a.full_name.localeCompare(b.full_name, "en-NZ", { sensitivity: "base" });
  });
}

// ---------------------------------------------------------------------------
// Allergies
// ---------------------------------------------------------------------------

export type AllergyStatus = "not_confirmed" | "none_known" | "recorded";

export const ALLERGY_STATUS_LABEL: Record<AllergyStatus, string> = {
  not_confirmed: "Not yet confirmed",
  none_known: "No known allergies",
  recorded: "Allergies recorded",
};

export type AllergyRow = {
  id: string;
  child_id: string;
  allergen: string;
  known_reaction: string | null;
  instructions: string | null;
  instructions_source: "whanau" | "care_plan" | "both" | null;
  plan_location: string | null;
  medication_location: string | null;
};

export const INSTRUCTIONS_SOURCE_LABEL = { whanau: "From whānau", care_plan: "From the care plan", both: "From whānau and the care plan" } as const;

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

export type PermissionDecision = "granted" | "declined" | "withdrawn";
export type PermissionState = PermissionDecision | "not_recorded";

export const PERMISSION_STATE_LABEL: Record<PermissionState, string> = {
  not_recorded: "Not recorded",
  granted: "Granted",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

export const PURPOSE_KEYS = [
  "local_walks",
  "medical_centre",
  "health_nurse",
  "image_facebook",
  "image_newsletter",
  "image_centre_notices",
  "image_programme_planning",
  "image_study_training",
  // Migration 0127 — for the family app (not switched on yet).
  "image_family_app",
  "image_family_group",
  "image_family_group_save",
] as const;
export type PurposeKey = (typeof PURPOSE_KEYS)[number];

export type PurposeRow = {
  key: string;
  label: string;
  enrolment_wording: string;
  who_sees: string | null;
  staff_guidance: string | null;
  is_image_use: boolean;
  wording_confirmed: boolean;
  sort_order: number;
};

export type PermissionEvent = {
  id: string;
  seq: number;
  child_id: string;
  purpose: string;
  decision: PermissionDecision;
  given_by: string;
  given_by_contact_id: string | null;
  decided_on: string;
  evidence_reference: string;
  notes: string | null;
  entered_by: string | null;
  entered_at: string;
};

/** Latest decision for each purpose (by entry order). */
export function currentPermissions(events: PermissionEvent[]): Map<string, PermissionEvent> {
  const out = new Map<string, PermissionEvent>();
  for (const e of events.slice().sort((a, b) => a.seq - b.seq)) out.set(`${e.child_id}|${e.purpose}`, e);
  return out;
}

export function permissionState(events: PermissionEvent[], childId: string, purpose: string): PermissionState {
  return currentPermissions(events).get(`${childId}|${purpose}`)?.decision ?? "not_recorded";
}

/** Only a current grant for that exact purpose counts. */
export function hasPermission(events: PermissionEvent[], childId: string, purpose: string): boolean {
  return permissionState(events, childId, purpose) === "granted";
}

/** Which decisions can be recorded next. Withdrawn only follows a grant. */
export function nextDecisions(state: PermissionState): PermissionDecision[] {
  return state === "granted" ? ["withdrawn", "declined"] : state === "not_recorded" ? ["granted", "declined"] : ["granted", "declined"];
}

// ---------------------------------------------------------------------------
// The Yes / No checklist
// ---------------------------------------------------------------------------

/** The question on each checklist row. */
export const PERMISSION_QUESTION: Record<PurposeKey, string> = {
  local_walks: "Attend walks with the centre",
  medical_centre: "Be taken to a medical centre",
  health_nurse: "Be seen by the health nurse",
  image_facebook: "Use the child\u2019s image on Facebook",
  image_newsletter: "Use the child\u2019s image in newsletters",
  image_centre_notices: "Use the child\u2019s image in centre notices",
  image_programme_planning: "Use the child\u2019s image for programme planning",
  image_study_training: "Use the child\u2019s image for study purposes",
  image_family_app: "Share the child\u2019s photos with their own wh\u0101nau in the family app",
  image_family_group: "Include the child in group photos shared with other families",
  image_family_group_save: "Let other families save group photos that include the child",
};

/** Short name for flags, e.g. "Facebook photos: No". */
export const PERMISSION_SHORT: Record<PurposeKey, string> = {
  local_walks: "Walks",
  medical_centre: "Medical centre",
  health_nurse: "Health nurse",
  image_facebook: "Facebook photos",
  image_newsletter: "Newsletter photos",
  image_centre_notices: "Centre notice photos",
  image_programme_planning: "Planning photos",
  image_study_training: "Study photos",
  image_family_app: "Family app",
  image_family_group: "Group photos",
  image_family_group_save: "Group downloads",
};

/** Purposes for the family app, which isn't switched on yet. */
export const FAMILY_APP_PURPOSES = ["image_family_app", "image_family_group", "image_family_group_save"] as const;

export function isFamilyAppPurpose(key: string): boolean {
  return (FAMILY_APP_PURPOSES as readonly string[]).includes(key);
}

export type PermissionAnswer = "yes" | "no";

export function questionFor(key: string): string {
  return (PERMISSION_QUESTION as Record<string, string>)[key] ?? key;
}
export function shortFor(key: string): string {
  return (PERMISSION_SHORT as Record<string, string>)[key] ?? key;
}

/** Yes = a current grant. No = declined or withdrawn. Anything else is
 * Not recorded — never treated as Yes. */
export function answerOf(state: PermissionState): PermissionAnswer | null {
  return state === "granted" ? "yes" : state === "declined" || state === "withdrawn" ? "no" : null;
}

export const ANSWER_LABEL = { yes: "Yes", no: "No", none: "Not recorded" } as const;

export function answerLabel(state: PermissionState): string {
  const a = answerOf(state);
  return a ? ANSWER_LABEL[a] : ANSWER_LABEL.none;
}

/** "Facebook photos: No" for one permission, or null if it isn't a No. */
export function permissionFlag(key: string, state: PermissionState): string | null {
  return answerOf(state) === "no" ? `${shortFor(key)}: No` : null;
}

/** What to record when the answer changes — or null for no change.
 * No after a current Yes is recorded as a withdrawal. */
export function decisionFor(state: PermissionState, answer: PermissionAnswer | null | undefined): PermissionDecision | null {
  if (!answer || answerOf(state) === answer) return null;
  if (answer === "yes") return "granted";
  return state === "granted" ? "withdrawn" : "declined";
}

// ---------------------------------------------------------------------------
// What still needs confirming
// ---------------------------------------------------------------------------

export type ToConfirm = { key: string; section: "details" | "contacts" | "health" | "restrictions" | "permissions"; text: string };

export function stillToConfirm(r: {
  child: {
    date_of_birth: string | null;
    gender: string | null;
    residential_address: string | null;
    ethnicities: string[];
    home_languages: string[];
    allergy_status: AllergyStatus;
  };
  contacts: ContactRow[];
  pickup: PickupEntry[];
  restrictions: RestrictionRow[];
  permissionStates: Array<{ key: string; label: string; state: PermissionState }>;
  today: string;
}): ToConfirm[] {
  const out: ToConfirm[] = [];
  const c = r.child;
  if (!c.date_of_birth) out.push({ key: "dob", section: "details", text: "Date of birth not recorded" });
  if (!c.gender) out.push({ key: "gender", section: "details", text: "Gender not recorded" });
  if (!c.residential_address) out.push({ key: "address", section: "details", text: "Residential address not recorded" });
  if (c.ethnicities.length === 0) out.push({ key: "ethnicity", section: "details", text: "Ethnicity not recorded" });
  if (c.home_languages.length === 0) out.push({ key: "languages", section: "details", text: "Languages spoken at home not recorded" });
  const live = r.contacts.filter((x) => !x.forbidden_access);
  if (!live.some((x) => x.is_parent_guardian)) out.push({ key: "guardian", section: "contacts", text: "No parent or guardian marked" });
  if (!live.some((x) => x.is_emergency_contact)) out.push({ key: "emergency", section: "contacts", text: "No emergency contact marked" });
  if (!r.pickup.some((p) => p.cleared)) out.push({ key: "collect", section: "contacts", text: "Nobody is cleared to collect" });
  const conflicts = r.pickup.filter((p) => p.conflict);
  if (conflicts.length) out.push({ key: "conflict", section: "restrictions", text: `Collection conflict: ${conflicts.map((p) => p.contact.full_name).join(", ")} is marked “may collect” but has a restriction` });
  const legacy = r.contacts.filter((x) => x.forbidden_access && !restrictionFor(x, r.restrictions, r.today));
  if (legacy.length) out.push({ key: "legacy_forbidden", section: "restrictions", text: `Add staff instructions for ${legacy.map((x) => x.full_name).join(", ")} (marked “no access”)` });
  const unanswered = r.restrictions.filter((x) => !x.archived_at && x.covers_information !== undefined && informationAnswer(x) === "unanswered");
  if (unanswered.length) out.push({ key: "restriction_information", section: "restrictions", text: `Say whether the restriction for ${unanswered.map((x) => x.person_name).join(", ")} covers information and photos` });
  if (c.allergy_status === "not_confirmed") out.push({ key: "allergy", section: "health", text: "Allergies not yet confirmed" });
  // The family app isn't switched on yet: its permissions are tracked on
  // Children → Family access, not counted here.
  const counted = r.permissionStates.filter((p) => !isFamilyAppPurpose(p.key));
  const missing = counted.filter((p) => p.state === "not_recorded");
  if (missing.length) out.push({ key: "permissions", section: "permissions", text: `${missing.length} of ${counted.length} permissions not recorded` });
  return out;
}
