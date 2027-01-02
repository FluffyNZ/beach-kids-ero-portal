import type { NzPublicHoliday } from "@/lib/nz-public-holidays";
import type {
  ActionPriority,
  ActionStatusValue,
  ComplianceStatus,
  EvidenceStatusValue,
  PolicyStatus,
  PolicyVersionStatus,
  PolicyReviewCycle,
  StaffStatus,
  StaffDocumentCategory,
  StaffContractType,
  EmergencyDrillType,
  StaffQualificationStatus,
  ChildStatus,
  StockSupplier,
  StockOrderItemStatus,
  FinancePaymentStatus,
  FinanceIncomeStatus,
  FinanceIncomeSource,
  LearningStoryStatus,
  LearningStoryMediaKind,
  HazardCheckCategory,
  HazardRiskLevel,
  StaffLeaveType,
  StaffLeaveStatus,
  RosterWeekStatus,
} from "@/lib/supabase/database.types";

// Re-exported so other modules can `import type { HazardCheckCategory }
// from "@/lib/types"` alongside the rest of this file's types, rather than
// reaching into "@/lib/supabase/database.types" directly for just these two.
export type { HazardCheckCategory, HazardRiskLevel, StaffLeaveType, StaffLeaveStatus };

export type Section = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sort_order: number;
};

export type Criterion = {
  id: string;
  section_id: string;
  code: string;
  title: string;
  official_requirement: string;
  source_reference: string | null;
  sort_order: number;
};

export type Assessment = {
  criterion_id: string;
  compliance_status: ComplianceStatus;
  evidence_status: EvidenceStatusValue;
  management_notes: string | null;
  is_flagged: boolean;
  flag_notes: string | null;
  last_reviewed_at: string | null;
  next_review_date: string | null;
  reviewed_by_name: string | null;
  updated_at: string | null;
};

export const DEFAULT_ASSESSMENT: Omit<Assessment, "criterion_id"> = {
  compliance_status: "not_assessed",
  evidence_status: "missing",
  management_notes: null,
  is_flagged: false,
  flag_notes: null,
  last_reviewed_at: null,
  next_review_date: null,
  reviewed_by_name: null,
  updated_at: null,
};

export type CriterionWithAssessment = Criterion & {
  assessment: Assessment;
  evidence_count: number;
  open_actions_count: number;
};

export type SectionWithCriteria = Section & {
  criteria: CriterionWithAssessment[];
};

export type EvidenceItem = {
  id: string;
  title: string;
  original_filename: string;
  storage_path: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  description: string | null;
  category: string | null;
  document_date: string | null;
  review_date: string | null;
  expiry_date: string | null;
  uploaded_by_name: string | null;
  uploaded_at: string;
  notes: string | null;
  linked_criteria: Array<{ link_id: string; criterion_id: string; code: string; title: string }>;
};

export type ActionItem = {
  id: string;
  criterion_id: string;
  criterion_code: string;
  criterion_title: string;
  section_code: string;
  description: string;
  responsible_person: string;
  due_date: string | null;
  priority: ActionPriority;
  status: ActionStatusValue;
  completion_date: string | null;
  created_at: string;
};

export type PolicyVersion = {
  id: string;
  policy_id: string;
  version_number: number;
  storage_path: string;
  original_filename: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  change_summary: string | null;
  status: PolicyVersionStatus;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
  created_by_name: string | null;
};

export type PolicyItem = {
  id: string;
  title: string;
  category: string | null;
  description: string | null;
  status: PolicyStatus;
  review_cycle: PolicyReviewCycle | null;
  next_review_date: string | null;
  created_at: string;
  updated_at: string;
  current_version: PolicyVersion | null;
  version_count: number;
};

export type PolicyWithVersions = PolicyItem & {
  versions: PolicyVersion[];
};

export type StaffDocument = {
  id: string;
  staff_id: string;
  category: StaffDocumentCategory;
  storage_path: string;
  original_filename: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  document_date: string | null;
  expiry_date: string | null;
  notes: string | null;
  uploaded_by_name: string | null;
  uploaded_at: string;
  /** The name it's shown and downloaded as (0151); null = original_filename. */
  display_name: string | null;
  /** Goes up with every details change (0151); null before 0151. */
  version: number | null;
};

/** What the AI photo reader guesses about a staff document photo before
 * upload — a draft to pre-fill the upload form with, never something saved
 * directly. Same "null when unclear, never invented" rule as the Accident &
 * Illness photo import. */
export type StaffDocumentExtractDraft = {
  category_guess: StaffDocumentCategory | null;
  document_date_guess: string | null;
  expiry_date_guess: string | null;
  low_confidence_fields: string[];
};

export type ChecklistItem = {
  id: string;
  criterion_id: string;
  description: string;
  sort_order: number;
  is_checked: boolean;
  checked_at: string | null;
  checked_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type StaffChecklistItem = {
  id: string;
  area_id: string;
  description: string;
  sort_order: number;
  document_category: StaffDocumentCategory | null;
  supports_expiry: boolean;
  is_checked: boolean;
  checked_at: string | null;
  checked_by_name: string | null;
  notes: string | null;
  document: StaffDocument | null;
};

export type StaffChecklistArea = {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  items: StaffChecklistItem[];
};

export type StaffQualification = {
  qualification_status: StaffQualificationStatus;
  qualification_level: string | null;
  registration_status: string | null;
  pay_parity_step: string | null;
  recognised_service: string | null;
  next_review_date: string | null;
  is_studying: boolean;
  studying_qualification: string | null;
  expected_completion_date: string | null;
  notes: string | null;
  updated_at: string | null;
};

export const DEFAULT_STAFF_QUALIFICATION: StaffQualification = {
  qualification_status: "not_qualified",
  qualification_level: null,
  registration_status: null,
  pay_parity_step: null,
  recognised_service: null,
  next_review_date: null,
  is_studying: false,
  studying_qualification: null,
  expected_completion_date: null,
  notes: null,
  updated_at: null,
};

// Whether the current viewer can see/edit pay, contracts and confidential
// notes — see isAuthorisedManagement() in src/lib/data/profiles.ts. "full"
// is profiles.role === "admin"; "restricted" is everyone else (including no
// profile row at all, which fails closed to restricted). Beach Kids
// currently has one shared login, so in practice every real person using
// the app today gets whichever role that one login's profile row has — see
// the report for what that does and doesn't protect against right now.
export type StaffAccessLevel = "full" | "restricted";

export type StaffMember = {
  id: string;
  full_name: string;
  role: string | null;
  start_date: string | null;
  end_date: string | null;
  status: StaffStatus;
  contract_type: StaffContractType | null;
  pay_rate: number | null;
  min_hours: number | null;
  date_of_birth: string | null;
  photo_storage_path: string | null;
  photo_url: string | null;
  notes: string | null;
  can_publish_learning_stories: boolean;
  room_id: string | null;
  // Set on the person's own profile (see migration 0061) -- used by the
  // Roster grid to split the "Float" column into a separate "Relief"
  // sub-section, and nowhere else. Doesn't change which room someone's
  // actually rostered to on a given day.
  is_relief: boolean;
  // IRD tax code, e.g. "M", "S", "SL", "M SL" (see migration 0063) -- plain
  // free text, not an enum, since codes combine and the set in use can
  // change. Deliberately just the tax code: bank account and IRD numbers
  // stay out of this app and live only in the payroll system.
  tax_code: string | null;
  room_name: string | null;
  room_color: string | null;
  email: string | null;
  mobile_phone: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  emergency_contact_relationship: string | null;
  created_at: string;
  updated_at: string;
  document_count: number;
  nearest_document_expiry: string | null;
  qualification: StaffQualification;
  required_docs_completed: number;
  required_docs_total: number;
  // The CURRENT viewer's access level — same value on every row in a given
  // request, included per-row purely so list/detail components don't need a
  // second round trip to know whether to show "Restricted" instead of the
  // real pay_rate/pay_parity_step/recognised_service values (which the data
  // layer has already masked to null for a "restricted" viewer, not just
  // hidden client-side).
  accessLevel: StaffAccessLevel;
};

export type StaffAvailability = {
  mon_start: string | null;
  mon_end: string | null;
  tue_start: string | null;
  tue_end: string | null;
  wed_start: string | null;
  wed_end: string | null;
  thu_start: string | null;
  thu_end: string | null;
  fri_start: string | null;
  fri_end: string | null;
  notes: string | null;
  updated_at: string | null;
  /** 1 = the same every week; 2 = "Repeats every 2 weeks" (migration 0092).
   * Missing before 0092 is applied, which means every week. */
  repeat_weeks?: 1 | 2;
  /** The Monday that is Week 1 of a 2-week pattern. */
  week1_starts?: string | null;
  /** Week 2 times. The mon_start…fri_end fields above are Week 1 (or every week). */
  w2_mon_start?: string | null;
  w2_mon_end?: string | null;
  w2_tue_start?: string | null;
  w2_tue_end?: string | null;
  w2_wed_start?: string | null;
  w2_wed_end?: string | null;
  w2_thu_start?: string | null;
  w2_thu_end?: string | null;
  w2_fri_start?: string | null;
  w2_fri_end?: string | null;
  /** Days they can open or close (either duty, not both), e.g. "w1_thu". */
  open_close_days?: string[];
};

export type StaffNote = {
  id: string;
  staff_id: string;
  body: string;
  created_at: string;
  created_by_name: string | null;
  // Optional single attachment (e.g. a PDF the note refers to) — reuses the
  // same staff-documents bucket and signed-URL action as the Documents tab.
  storage_path: string | null;
  original_filename: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
};

export type StaffGrowthGoal = {
  id: string;
  description: string;
  is_complete: boolean;
  sort_order: number;
  /** The agreed focus for the cycle (0156; false before it's run). */
  is_focus?: boolean;
};

export type StaffGrowthCycleStatus = "open" | "closed";

export type StaffGrowthCycle = {
  id: string;
  staff_id: string;
  title: string;
  start_date: string | null;
  review_date: string | null;
  status: StaffGrowthCycleStatus;
  reflections: string | null;
  goals: StaffGrowthGoal[];
  created_at: string;
  updated_at: string;
};

export type StaffWithDetails = StaffMember & {
  /** Shown in "Meet your teachers" in family welcome emails (0141); undefined before 0141. */
  show_in_family_emails?: boolean;
  /** The name they go by on the shared roster (0166). Undefined until that migration is in place. */
  roster_name?: string | null;
  documents: StaffDocument[];
  availability: StaffAvailability | null;
  // Empty + accessLevel "restricted" on the StaffMember itself means "not
  // shown to this viewer", never "no notes exist" — the Notes tab shows a
  // restricted banner rather than a plain empty state in that case.
  notes_log: StaffNote[];
  growthCycles: StaffGrowthCycle[];
};

// ---------------------------------------------------------------------------
// Digital Staff Induction — see src/lib/staff-induction-checklist.ts for the
// actual checklist content (sections/items); this is just the per-staff
// progress and sign-off state stored against it.
// ---------------------------------------------------------------------------

export type StaffInduction = {
  staff_id: string;
  /** Which item keys (from staff-induction-checklist.ts) are ticked. */
  checkedItemKeys: Set<string>;
  staff_signature_name: string | null;
  staff_signature_url: string | null;
  staff_signed_at: string | null;
  manager_signature_name: string | null;
  manager_signature_url: string | null;
  manager_signed_at: string | null;
  completed_at: string | null;
  updated_at: string | null;
};

export type EmergencyDrill = {
  id: string;
  drill_type: EmergencyDrillType;
  drill_date: string;
  duration_minutes: number | null;
  children_involved: boolean;
  children_present: number | null;
  staff_present: number | null;
  assembly_point: string | null;
  conducted_by: string | null;
  what_happened: string | null;
  what_went_well: string | null;
  improvements_needed: string | null;
  evaluation_notes: string | null;
  next_due_date: string | null;
  evidence_id: string | null;
  recorded_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type RosterRoom = {
  id: string;
  name: string;
  color: string;
  sort_order: number;
};

/** A shift that isn't in a room (migrations 0075/0076). */
export type RosterShiftRole = "admin" | "event" | "float";

export type RosterShift = {
  id: string;
  staff_id: string;
  room_id: string | null;
  shift_date: string;
  start_time: string;
  end_time: string;
  notes: string | null;
  /** Set for Float, Admin or Event shifts, which have no room. */
  role?: RosterShiftRole | null;
  /** A float's recorded cover of one room for part of the shift (migration 0076). */
  cover_room_id?: string | null;
  cover_start?: string | null;
  cover_end?: string | null;
  /** Arrange cover (migration 0078): whose leave this shift covers. */
  covering_for_staff_id?: string | null;
  covering_for_leave_id?: string | null;
  /** The absent person's own shift was handed over (Remove cover hands it back). */
  covering_for_was_rostered?: boolean;
};

export const ROSTER_SHIFT_ROLE_LABEL: Record<RosterShiftRole, string> = { admin: "Admin", event: "Event", float: "Float" };

export type RosterWeekSummary = {
  id: string;
  week_start_date: string;
  notes: string | null;
  shift_count: number;
  status: RosterWeekStatus;
};

export type RosterWeekDetail = {
  id: string;
  week_start_date: string;
  notes: string | null;
  shifts: RosterShift[];
  status: RosterWeekStatus;
  approved_by_name: string | null;
  approved_at: string | null;
  // True when a shift in this week was added/changed/removed after it was
  // approved — cleared by approving again. See markWeekTouchedIfApproved.
  needs_review: boolean;
  last_modified_at: string | null;
};

export type BillPayer = {
  id: string;
  full_name: string;
  /** Unique payment reference (0088), e.g. "BK1042". Still recognised in Match payments. */
  payment_reference?: string | null;
  /** 0103: the child's-name reference families put on bank transfers, e.g. "Oliver" (max 12 characters). */
  bank_reference?: string | null;
  bank_reference_child_id?: string | null;
  bank_reference_manual?: boolean;
  pays_by_automatic_payment?: boolean;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type ChildWinzSubsidy = {
  caregiver_name: string | null;
  weekly_cca_hours: number | null;
  weekly_payment: number | null;
  renewal_date: string | null;
  notes: string | null;
  updated_at: string | null;
};

export type ChildSibling = {
  id: string;
  full_name: string;
};

export type ChildMember = {
  id: string;
  full_name: string;
  /** The name they go by, when recorded (p213: also searched in the directory). */
  preferred_name?: string | null;
  gender: string | null;
  // age_years/age_months/age_as_of reflect the child's CURRENT age as of
  // today whenever date_of_birth is on file (age_is_exact: true) — computed
  // fresh on every read, never stale. Only for the few children with no
  // date_of_birth recorded do these fall back to the older manually-entered
  // snapshot (age_is_exact: false), which can drift between updates.
  age_years: number | null;
  age_months: number | null;
  age_as_of: string | null;
  age_is_exact: boolean;
  date_of_birth: string | null;
  residential_address: string | null;
  // The report's "PC 1" contact — the family's primary contact, which is
  // sometimes a different person from whoever the bill payer is.
  primary_contact_email: string | null;
  room_id: string | null;
  room_name: string | null;
  room_color: string | null;
  room_notes: string | null;
  bill_payer_id: string | null;
  bill_payer_name: string | null;
  bill_payer_unlisted_note: string | null;
  status: ChildStatus;
  // A short-lived signed URL (the photo lives in a private storage
  // bucket) — null when no photo has been uploaded yet.
  photo_url: string | null;
  hourly_rate: number | null;
  twenty_hours_ece: boolean;
  special_weekly_override: number | null;
  notes: string | null;
  // Purely informational — nothing auto-changes `status` from either of
  // these (see migration 0050). Used by the Email page's "Welcomes &
  // farewells" reminders.
  start_date: string | null;
  leaving_date: string | null;
  // Which sunblock to use for this child on the Sunblock Charts page --
  // see migration 0062. Edited from either the chart (click the child's
  // name) or this profile's Health & permissions tab; both read/write the
  // same two columns. Separate from sunscreen consent, which this app has
  // no data model for yet.
  uses_own_sunblock: boolean;
  sunblock_instructions: string | null;
  // Whether this child's photo/likeness may be used in centre marketing /
  // social media posts (migration 0064) — null means not yet confirmed
  // with the family. Set from the child's own profile (Health &
  // permissions tab) and checked by the Marketing feature's photo
  // permission review step before a post with this child tagged can be
  // scheduled or published. Separate from, and no relation to, sunscreen
  // consent or anything else.
  marketing_photo_consent: boolean | null;
  marketing_photo_consent_notes: string | null;
  marketing_photo_consent_updated_at: string | null;
  created_at: string;
  updated_at: string;
  // Derived, not stored: true when this child's bill payer is also billed
  // for at least one other active child — matches how the uploaded fees
  // report decides the 10% sibling discount, so nothing needs to be kept
  // in sync by hand.
  sibling_discount_eligible: boolean;
  siblings: ChildSibling[];
  has_winz_subsidy: boolean;
};

// The child's regular booked days/times (a template of a normal week),
// transcribed from the centre's own attendance report — distinct from
// child_weekly_hours, which is what actually happened in one given week.
// Times are Postgres "HH:MM:SS" strings; a null pair means not enrolled
// that day.
export type ChildEnrolledSchedule = {
  mon_start: string | null;
  mon_end: string | null;
  tue_start: string | null;
  tue_end: string | null;
  wed_start: string | null;
  wed_end: string | null;
  thu_start: string | null;
  thu_end: string | null;
  fri_start: string | null;
  fri_end: string | null;
  tbc: boolean;
  updated_at: string;
};

export type ChildWithDetails = ChildMember & {
  bill_payer: BillPayer | null;
  winz_subsidy: ChildWinzSubsidy | null;
  enrolled_schedule: ChildEnrolledSchedule | null;
};

export type FeeSettings = {
  standard_hourly_rate: number;
  sibling_discount_percent: number;
  ece_daily_max_hours: number;
  ece_weekly_max_hours: number;
  updated_at: string;
};

export type WeekdayHours = {
  mon_hours: number;
  tue_hours: number;
  wed_hours: number;
  thu_hours: number;
  fri_hours: number;
};

export type ChildWeeklyFee = {
  child_id: string;
  full_name: string;
  room_name: string | null;
  room_color: string | null;
  hours: WeekdayHours;
  weekly_hours: number;
  ece_free_hours: number;
  chargeable_hours: number;
  hourly_rate: number;
  base_fee: number;
  sibling_discount_amount: number;
  // What the centre earns from this child this week in total, before the
  // WINZ/parent split — a special weekly override replaces this entirely.
  fee_total: number;
  is_special_override: boolean;
  // WINZ applied to this fee (never more than the fee).
  winz_payment: number;
  /** The weekly WINZ subsidy on the child's record; more than winz_payment when it exceeds the fee. */
  winz_on_file?: number;
  // fee_total minus winz_payment, floored at 0.
  parent_pays: number;
  // true when `hours` came from the child's enrolled schedule (their usual
  // booked days/times) because nobody has entered this week's actual
  // attendance yet — false once a real child_weekly_hours row exists,
  // even if its values happen to match the schedule exactly.
  is_estimated: boolean;
  /** "ok" — the fee is settled. "estimate" — it uses a suggested 20 Hours
   * ECE allocation that isn't confirmed yet (shown and invoiced as a
   * flagged draft). "needs_checking" — something the calculation needs is
   * missing; fee_total / parent_pays are 0 and must never be shown. */
  fee_status?: "ok" | "estimate" | "needs_checking";
  fee_problems?: string[];
  ece_status?: "not_verified" | "confirmed_allocation" | "confirmed_not_using";
  /** This week's changes to the booking, day by day (planned absences, extra
   * hours, booked hours charged): kept when the full calculation isn't sent. */
  /** Hours the fee is worked out on (booked, plus any extra), when the full calculation isn't sent. */
  fee_hours?: number;
  day_notes?: Array<{ day: "mon" | "tue" | "wed" | "thu" | "fri"; kind: "absence_charge" | "absence_waive" | "attended" | "extra" | "booked_minimum" | "closed"; note: string }>;
  /** The full calculation (lib/fees/agreement.ts) for this week. */
  calc?: import("@/lib/fees/agreement").FeeCalc;
  /** The whole week is free for this child (fees paused, or "No fees this week"): reason and the fee not charged. */
  no_charge?: import("@/lib/fees/pause").NoCharge | null;
  /** p210: why a person should look at this week's fee before it's billed (the amount itself isn't changed). */
  review?: string[];
  /** p210: the week day by day in hours (booked, not charged, 20 Hours ECE, fee hours), kept when the full calculation isn't sent. */
  week_days?: import("@/lib/fees/weekly-view").WeekDay[];
  /** p210: the pieces of the fee the weekly breakdown shows that aren't elsewhere on this row. */
  fee_parts?: { basis: "hourly" | "fixed"; other_discounts: number; waived: number };
};

export type WeeklyFeesSummary = {
  weekStartDate: string;
  /** Set when this week is billed as an identical copy of another week (the Earlydesk start). */
  copiedFrom?: string | null;
  hasAnyHoursEntered: boolean;
  /** The week's closed and reduced-hours days, which estimates leave out.
   * `complete` is false when the Calendar's closures couldn't be read
   * (public holidays are still left out). */
  closures: { days: import("@/lib/centre-days").CentreWeek; complete: boolean };
  children: ChildWeeklyFee[];
  /** Whether the 0089 fee agreements update is in place. */
  agreementsReady?: boolean;
  /** The centre-wide pause covering this week (0160), if any. */
  pause?: import("@/lib/fees/pause").FeePause | null;
  pauseReady?: boolean;
  /** False when pauses or waivers couldn't be read. */
  feeStateComplete?: boolean;
  totalFees: number;
  totalWinz: number;
  totalParentPays: number;
};

// A trimmed-down per-child line for the family rollup below — just what's
// needed to show "this family's children" and add up to the family total.
export type FamilyWeeklyFeeChild = {
  child_id: string;
  full_name: string;
  room_name: string | null;
  room_color: string | null;
  fee_total: number;
  winz_payment: number;
  parent_pays: number;
  is_estimated: boolean;
  fee_status?: "ok" | "estimate" | "needs_checking";
  fee_problems?: string[];
  /** How the fee was worked out, kept on the invoice line for the PDF. */
  fee_detail?: FeeLineDetail | null;
  /** No charge this week (fees paused, or "No fees this week"). */
  no_charge?: import("@/lib/fees/pause").NoCharge | null;
  /** p210: why a person should look at this week's fee before it's billed (the amount itself isn't changed). */
  review?: string[];
};

/** How one child's fee was worked out when their invoice line was made
 * (hours, 20 Hours ECE, rate, discounts). Stored with the line (0101) and
 * shown on the PDF only while it still adds up to the line's fee, so a
 * fee edited by hand never shows a breakdown that disagrees with it.
 * Invoices made before 0101 have none. */
export type FeeLineDetail = {
  v: 1;
  basis: "hourly" | "fixed";
  booked_hours: number;
  ece_hours: number;
  charged_hours: number;
  hourly_rate: number;
  base_fee: number;
  sibling_discount: number;
  other_discounts: number;
  fee_total: number;
  /** Hours charged each day (closed days and days with no booking left out). Added for F1; older lines don't have it. */
  days?: Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri", number>>;
  /** No charge this week (0160): the family-facing reason and the fee not charged. `was` is kept when a draft's line was set to no charge, so withdrawing puts it back exactly. */
  /** p210: the child's WINZ subsidy on file when this was drafted (what's applied is never more than the fee). */
  winz_on_file?: number;
  waived?: { amount: number; reason: string | null; kind: "pause" | "waiver"; was?: { fee_total: number; winz_payment: number; parent_pays: number } };
};

// One family's (one bill payer's) weekly fee total — this is the number
// that would actually go on an invoice to them, across every child they're
// billed for, rather than Children & Fees' one-row-per-child view.
export type FamilyWeeklyFee = {
  bill_payer_id: string;
  bill_payer_name: string;
  bill_payer_email: string | null;
  children: FamilyWeeklyFeeChild[];
  totalFeeTotal: number;
  totalWinz: number;
  totalParentPays: number;
  // true if any child in this family is on an estimated (not yet
  // confirmed) week — the family total should be read as provisional.
  isEstimated: boolean;
  /** Children whose fee needs checking — not in the totals; the family's
   * invoice stays a draft until they're sorted. */
  heldChildren?: FamilyWeeklyFeeChild[];
  /** Children whose fee is an estimate (20 Hours ECE not confirmed). They
   * ARE in the totals and lines; the draft is flagged so it can't be sent
   * until the allocation is confirmed. */
  estimateChildren?: FamilyWeeklyFeeChild[];
};

export type WeeklyFeesByFamily = {
  weekStartDate: string;
  hasAnyHoursEntered: boolean;
  closures: WeeklyFeesSummary["closures"];
  families: FamilyWeeklyFee[];
  // Active children with no bill payer set yet — can't be billed until
  // one's assigned, so they're called out separately rather than silently
  // dropped from the totals.
  unassignedChildren: FamilyWeeklyFeeChild[];
  totalParentPays: number;
  agreementsReady?: boolean;
  pause?: import("@/lib/fees/pause").FeePause | null;
  pauseReady?: boolean;
  feeStateComplete?: boolean;
};

// ---------------------------------------------------------------------------
// Parent fee invoices + statements (see migration 0042). An invoice is a
// frozen snapshot of a family's fee numbers at the time it was drafted —
// it does not change if hours are edited afterwards.
// ---------------------------------------------------------------------------

export type InvoiceStatus = "draft" | "sent" | "paid" | "void";

export type InvoiceLineItem = {
  id: string;
  child_id: string | null;
  child_name: string;
  room_name: string | null;
  fee_total: number;
  winz_payment: number;
  parent_pays: number;
  is_estimated: boolean;
  fee_detail?: FeeLineDetail | null;
};

export type Invoice = {
  id: string;
  bill_payer_id: string;
  bill_payer_name: string;
  bill_payer_email: string | null;
  week_start_date: string;
  invoice_number: string;
  status: InvoiceStatus;
  subtotal: number;
  winz_total: number;
  total_due: number;
  issued_date: string;
  due_date: string | null;
  sent_at: string | null;
  sent_to_email: string | null;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
  line_items: InvoiceLineItem[];
  // Set only once a Xero bank payment has been confirmed against this
  // invoice (see migration 0043) — null for every invoice until then.
  xero_transaction_id: string | null;
  xero_matched_at: string | null;
  /** 0162: a small balance left on this invoice that was written off (the invoice then reads Paid). */
  write_off?: { id: string; amount: number; reason: string; date: string } | null;
  /** Fees (0088): payments matched to this invoice and approved — none until then. */
  allocations?: InvoicePayment[];
  /** Total of those payments. */
  paid_amount?: number;
  /** What the family puts on a bank transfer: their child's-name reference (0103, e.g. "Oliver"), or their BK reference until they have one. */
  bill_payer_reference?: string | null;
  /** 0089: why this draft can't be sent yet (a child's fee on hold). */
  hold_reason?: string | null;
  held_child_ids?: string[];
  recalculated_at?: string | null;
  /** 0098: approved to send (cleared if the draft is edited afterwards). */
  approved_at?: string | null;
  approved_by?: string | null;
  /** 0098: when it's due to be emailed (UTC). */
  scheduled_for?: string | null;
  /** 0098: a send in progress — stops two sends of the same invoice. */
  send_claimed_at?: string | null;
  send_attempts?: number;
  /** 0098: why the last delivery wasn't accepted (shown under Failed until retried). */
  last_send_error?: string | null;
  last_send_attempt_at?: string | null;
  /** 0098: the email service's id for the delivered email. */
  delivery_id?: string | null;
  /** 0101: the family has told the centre they pay by automatic payment. */
  bill_payer_ap?: boolean;
  /** 0100: created by a "starting balances" run — issued without being emailed. */
  transition_run_id?: string | null;
  /** 0103: the account summary as it was when this invoice was sent (null for drafts and invoices sent before 0103). */
  account_summary?: unknown;
  /** 0106: approved and issued by the weekly job's automatic payment rule. */
  posted_automatically_at?: string | null;
  /** 0103: the family's invoice emails are switched off (sending issues the invoice without emailing it). */
  bill_payer_emails_off?: boolean;
  /** 0160: a draft that was cleared (voided, never sent), when and why. Empty for every other invoice. */
  cleared_at?: string | null;
  cleared_reason?: string | null;
};

/** Part (or all) of a bank payment, approved against an invoice. */
export type InvoicePayment = { id: string; approvalId: string; amount: number; date: string; /** How it was paid: a matched bank payment, or a card payment through Stripe (0102). */ method?: "bank" | "card"; /** 0105: family credit carried onto this invoice (dated when the credit was received). */ fromCredit?: boolean };

/** Part of a payment left as family credit (approved explicitly). */
export type FamilyCredit = { id: string; approvalId: string; billPayerId: string; amount: number; date: string };

// One family's running balance — every sent-but-not-yet-paid invoice,
// totalled up. This is the "currently owing" figure for a statement.
export type FamilyStatement = {
  bill_payer_id: string;
  bill_payer_name: string;
  bill_payer_email: string | null;
  outstandingInvoices: Invoice[];
  totalOwing: number;
};

// ---------------------------------------------------------------------------
// Xero bank sync (see migration 0043). Read-only on Xero's side — this
// portal never writes anything back to Xero, it only reads bank
// transactions from your dedicated fees account and proposes matches
// against outstanding invoices for you to confirm.
// ---------------------------------------------------------------------------

export type XeroConnectionStatus = {
  connected: boolean;
  tenantId?: string | null;
  tenantName: string | null;
  bankAccountId: string | null;
  bankAccountName: string | null;
  connectedAt: string | null;
};

export type XeroBankAccountOption = {
  accountId: string;
  name: string;
  code: string | null;
};

// One Xero bank transaction (a "money received" line in your dedicated
// fees account) that doesn't yet have a confirmed match to an invoice.
export type XeroReceivedPayment = {
  bankTransactionId: string;
  date: string;
  amount: number;
  reference: string | null;
  contactName: string | null;
};

// A payment whose amount matches more than one outstanding invoice (e.g.
// two families both owing $45 this week) — you pick which one, rather
// than the portal guessing.
export type XeroAmbiguousMatch = {
  payment: XeroReceivedPayment;
  // Same invoices as returned, but with any name-plausible ones (see
  // likelyInvoiceIds) listed first.
  candidates: Invoice[];
  // IDs of candidates whose bill payer or child names look close to the
  // payment's own bank reference/contact text — a hint for which to pick,
  // never applied automatically (more than one still-ambiguous candidate
  // can look plausible, e.g. two invoices for siblings in different
  // families with similar surnames).
  likelyInvoiceIds: string[];
};

export type XeroSyncResult = {
  // Exactly one outstanding invoice shares this payment's amount — a
  // one-click confirm away from being marked paid.
  confidentMatches: Array<{ invoice: Invoice; payment: XeroReceivedPayment }>;
  ambiguousMatches: XeroAmbiguousMatch[];
  // Payments in the account with no outstanding invoice at that amount —
  // could be a deposit from before this feature existed, an overpayment,
  // or something else entirely. Shown so nothing silently gets dropped.
  unmatchedPayments: XeroReceivedPayment[];
  // Outstanding invoices with no payment of that amount found in Xero yet.
  unmatchedInvoices: Invoice[];
  syncedAt: string;
};

export type StockOrderItem = {
  id: string;
  supplier: StockSupplier;
  item_name: string;
  quantity: number;
  unit: string | null;
  notes: string | null;
  status: StockOrderItemStatus;
  ordered_at: string | null;
  created_at: string;
};

// One supplier's section of the Stock Orders page: its still-to-order
// items, plus a quick summary of the last time an order was placed so
// it's obvious at a glance whether anything's been sent recently.
export type StockSupplierSummary = {
  supplier: StockSupplier;
  pendingItems: StockOrderItem[];
  lastOrder: { orderedAt: string; itemCount: number } | null;
};

export type StockOrderSettings = {
  cleanBossEmail: string | null;
};

export type FinanceOutgoing = {
  id: string;
  expense_date: string;
  supplier: string | null;
  category: string | null;
  description: string | null;
  amount: number;
  gst_amount: number | null;
  status: FinancePaymentStatus;
  due_date: string | null;
  paid_date: string | null;
  notes: string | null;
  external_id: string | null;
  subcategory: string | null;
  xero_account: string | null;
  needs_more_detail: boolean;
  raw_description: string | null;
  source_detail: string | null;
  source_reference: string | null;
};

export type FinanceIncomeEntry = {
  id: string;
  income_date: string;
  source: FinanceIncomeSource;
  payer_name: string | null;
  description: string | null;
  invoice_number: string | null;
  amount: number;
  gst_amount: number | null;
  status: FinanceIncomeStatus;
  due_date: string | null;
  received_date: string | null;
  notes: string | null;
};

// The auto-calculated slice of income that comes from the Children & Fees
// area — parent payments plus WINZ payments across whatever weeks fall in
// the period, pulled in live rather than re-entered by hand. `confirmedWeeks`
// vs `estimatedWeeks` tells you how much of this figure is real recorded
// attendance vs a schedule-based estimate for weeks nobody's confirmed yet.
export type FeeRevenueForPeriod = {
  totalParentPays: number;
  totalWinz: number;
  total: number;
  confirmedWeeks: number;
  estimatedWeeks: number;
  totalWeeks: number;
};

export type FinanceOverview = {
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  feeRevenue: FeeRevenueForPeriod;
  otherIncomeReceived: number;
  totalIncome: number;
  totalOutgoings: number;
  estimatedProfitBeforeTax: number;
  outstandingBillsCount: number;
  outstandingBillsAmount: number;
  outstandingIncomeCount: number;
  outstandingIncomeAmount: number;
};

// ---------------------------------------------------------------------------
// Learning Stories
// ---------------------------------------------------------------------------

export type LearningTag = {
  id: string;
  set_id: string;
  set_key: string;
  set_name: string;
  parent_tag_id: string | null;
  name: string;
  maori_name: string | null;
  sort_order: number;
};

export type LearningTagSet = {
  id: string;
  key: string;
  name: string;
  sort_order: number;
  // Top-level tags (e.g. Te Whāriki's 5 strands) with any child tags
  // (goals) nested underneath them.
  tags: Array<LearningTag & { children: LearningTag[] }>;
};

export type LearningStoryHeadingBlock = { id: string; type: "heading"; text: string; level: 2 | 3 };
export type LearningStoryParagraphBlock = { id: string; type: "paragraph"; html: string };
export type LearningStoryImageBlock = { id: string; type: "image"; mediaId: string | null };
export type LearningStoryImagePairBlock = { id: string; type: "image_pair"; mediaIds: (string | null)[] };
export type LearningStoryVideoBlock = { id: string; type: "video"; mediaId: string | null };
export type LearningStoryPdfBlock = { id: string; type: "pdf"; mediaId: string | null };

export type LearningStoryBlock =
  | LearningStoryHeadingBlock
  | LearningStoryParagraphBlock
  | LearningStoryImageBlock
  | LearningStoryImagePairBlock
  | LearningStoryVideoBlock
  | LearningStoryPdfBlock;

export type LearningStoryMedia = {
  id: string;
  story_id: string;
  storage_path: string;
  original_filename: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  kind: LearningStoryMediaKind;
  caption: string | null;
  sort_order: number;
  uploaded_by_name: string | null;
  uploaded_at: string;
  url: string | null;
};

export type LearningStoryChildRef = {
  id: string;
  full_name: string;
  room_name: string | null;
  room_color: string | null;
  photo_url: string | null;
};

export type LearningStoryStatusHistoryEntry = {
  id: string;
  from_status: LearningStoryStatus | null;
  to_status: LearningStoryStatus;
  comment: string | null;
  changed_by_name: string | null;
  changed_at: string;
};

export type LearningStory = {
  id: string;
  story_number: string;
  title: string;
  story_date: string;
  status: LearningStoryStatus;
  author_staff_id: string | null;
  author_name: string | null;
  content_blocks: LearningStoryBlock[];
  media: LearningStoryMedia[];
  children: LearningStoryChildRef[];
  tags: LearningTag[];
  requires_approval: boolean;
  review_comments: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_by_name: string | null;
  updated_at: string;
  submitted_by_name: string | null;
  submitted_at: string | null;
  reviewed_by_name: string | null;
  approved_at: string | null;
  published_at: string | null;
  last_autosaved_at: string | null;
  status_history: LearningStoryStatusHistoryEntry[];
};

// The condensed shape used for story cards and list views — everything a
// card needs, nothing a full editor needs.
export type LearningStoryListItem = {
  id: string;
  story_number: string;
  title: string;
  story_date: string;
  status: LearningStoryStatus;
  author_name: string | null;
  children: LearningStoryChildRef[];
  coverMediaUrl: string | null;
  tags: LearningTag[];
};

export type LearningStoriesOverview = {
  monthLabel: string;
  childrenWithPublished: number;
  childrenNeedingStory: number;
  totalActiveChildren: number;
  draftCount: number;
  awaitingApprovalCount: number;
  publishedThisMonthCount: number;
};

export type MonthlyTrackerChildCell = {
  id: string;
  full_name: string;
  status: LearningStoryStatus | "none";
  storyId: string | null;
};

export type MonthlyTrackerRoomRow = {
  room: { id: string; name: string; color: string } | null;
  children: MonthlyTrackerChildCell[];
};

// ---------------------------------------------------------------------------
// Accident & Illness Records
// ---------------------------------------------------------------------------

/** Mirrors the real Beach Kids "Accident & Illness Form" field for field.
 * "Staff Signature" and "Parent Signature" are not captured digital
 * signatures — staff_name records who filled the form in, and parent_signed
 * is an acknowledgement checkbox. The actual signed paper is the legal
 * record, filed as evidencePhotoUrl. */
export type AccidentIllnessRecord = {
  id: string;
  child_id: string;
  child_name: string;
  incident_date: string;
  incident_time: string | null;
  time_parent_contacted: string | null;
  description: string | null;
  equipment_involved: boolean | null;
  another_child_involved: boolean | null;
  first_aid_provided: string | null;
  further_first_aid_required: boolean | null;
  first_aid_supplies_used: string | null;
  staff_id: string | null;
  staff_name: string | null;
  parent_signed: boolean;
  evidence_id: string | null;
  evidencePhotoUrl: string | null;
  recorded_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type AccidentIllnessYesNoGuess = "yes" | "no" | "unclear";

/** What AI Story Assist's photo-import counterpart returns after reading a
 * photo of a completed, signed paper form — a draft to review and edit,
 * never data that gets saved on its own. child_name_guess/staff_name_guess
 * are plain text hints for a human to match against the real children/staff
 * lists; nothing here is ever wired directly to a real record's id. */
export type AccidentIllnessDraft = {
  child_name_guess: string | null;
  staff_name_guess: string | null;
  incident_date: string | null;
  incident_time: string | null;
  time_parent_contacted: string | null;
  description: string | null;
  equipment_involved: AccidentIllnessYesNoGuess;
  another_child_involved: AccidentIllnessYesNoGuess;
  first_aid_provided: string | null;
  further_first_aid_required: AccidentIllnessYesNoGuess;
  first_aid_supplies_used: string | null;
  parent_signed_guess: boolean | null;
  low_confidence_fields: string[];
};

/** A single checklist item as it appears on one specific hazard check —
 * already a snapshot of the template text at the time the check was
 * created, so later template edits never rewrite history. */
export type HazardCheckItem = {
  id: string;
  category: HazardCheckCategory;
  item_text: string;
  is_checked: boolean;
  sort_order: number;
};

/** One "Hazard & location / Risk / Resolved" row on a check. This is the
 * same data the Hazard Register lists across every check — an unresolved
 * entry is what surfaces as a job on the dashboard. */
export type HazardLogEntry = {
  id: string;
  check_id: string;
  hazard_description: string;
  risk_level: HazardRiskLevel;
  resolved: boolean;
  resolved_at: string | null;
  created_at: string;
};

/** One day's sign-off within a week's hazard chart — its own staff member,
 * time, and signed-off state, mirroring one "Mon/Tue/Wed/Thu/Fri" column
 * on the real paper chart. */
export type HazardCheckDailySignoff = {
  id: string;
  check_date: string;
  staff_id: string | null;
  staff_name: string | null;
  completed_time: string | null;
  signed_off: boolean;
  signed_off_at: string | null;
};

/** A completed (or in-progress) Weekly Hazard Checklist for one room, one
 * week — mirrors the real paper chart: the tick-box sections and embedded
 * hazard log cover the whole week, while each weekday gets its own
 * sign-off (see dailySignoffs) since a different staff member may do the
 * walk-through on different days. */
export type HazardCheck = {
  id: string;
  room_id: string;
  room_name: string;
  room_color: string;
  week_start_date: string;
  notes: string | null;
  createdAt: string;
  items: HazardCheckItem[];
  logEntries: HazardLogEntry[];
  dailySignoffs: HazardCheckDailySignoff[];
  evidence_id: string | null;
  evidencePhotoUrl: string | null;
};

/** One room's fixed checklist item, as defined in hazard_checklist_templates
 * — used both to render a fresh check's tick-boxes and, during photo
 * import, as the exact known list the AI is asked to match against (it is
 * never allowed to invent a new item). */
export type HazardChecklistTemplateItem = {
  category: HazardCheckCategory;
  item_text: string;
  sort_order: number;
};

export type HazardCheckItemGuess = {
  item_text: string;
  checked: "yes" | "no" | "unclear";
};

export type HazardLogEntryGuess = {
  hazard_description: string;
  risk_level: HazardRiskLevel;
};

/** What a photo of one day's completed Daily Hazard Checklist yields before
 * a human reviews it — nothing here is saved until the room is confirmed,
 * anything misread is corrected, and the reviewer clicks Save. The date
 * read from the photo decides which week (and which weekday's sign-off
 * column within that week) this photo's data attaches to — the week
 * itself is found or created automatically. room_name_guess is only ever
 * matched against the real rooms with a checklist; it's never wired to a
 * room id without an exact match or an explicit human pick, and item_text
 * values are always the room's own known items, never invented. */
export type HazardCheckDraft = {
  room_name_guess: string | null;
  check_date: string | null;
  items: HazardCheckItemGuess[];
  hazard_log_entries: HazardLogEntryGuess[];
  notes: string | null;
  staff_name_guess: string | null;
  completed_time: string | null;
  signed_off_guess: boolean | null;
  low_confidence_fields: string[];
};

/** A lighter-weight row for list views — no items/log detail, just enough
 * to show progress and how many of the week's weekdays are signed off. */
export type HazardCheckSummary = {
  id: string;
  room_id: string;
  room_name: string;
  room_color: string;
  week_start_date: string;
  daysSignedOff: number;
  totalWeekdays: number;
  itemsTotal: number;
  itemsChecked: number;
  openHazardCount: number;
};

/** A hazard register row — a hazard_log_entries record together with
 * enough context (room, week) to make sense of it outside its own check. */
export type HazardRegisterEntry = HazardLogEntry & {
  room_id: string;
  room_name: string;
  week_start_date: string;
};

export type DashboardStats = {
  overallPercent: number;
  sections: Array<{ code: string; name: string; percent: number; total: number; assessed: number }>;
  criteriaTotal: number;
  criteriaCompleted: number; // compliance_status in (yes, na) AND evidence_status in (ready, not_required)
  criteriaRemaining: number;
  markedNo: number;
  markedUnsure: number;
  evidenceMissing: number;
  openActions: number;
  overdueActions: number;
  documentsApproachingReview: number;
};

// ---------------------------------------------------------------------------
// Centre Calendar — NZ public holidays (computed, never stored), staff
// leave, and staff/child birthdays (only ever shown once a real date of
// birth has been entered on that person's own profile).
// ---------------------------------------------------------------------------

export type StaffLeave = {
  id: string;
  staff_id: string;
  staff_name: string;
  leave_type: StaffLeaveType;
  start_date: string;
  end_date: string;
  /** Set only for a single-day block (start_date === end_date) — a partial
   * day off. Either both are set or both are null; never just one. */
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
  /** Office-eyes-only notes. There's no technical access boundary for this
   * (same as everywhere else in the app) — it's just left out of the
   * public-facing Calendar/Home/print views by the components that render
   * those, not by the database. Only shown in the editable leave manager. */
  private_notes: string | null;
  status: StaffLeaveStatus;
  /** 0116: paid hours for Statutory/Alternative Holiday Taken, hours
   * worked for Public Holiday Worked. Null for other leave. */
  paid_hours?: number | null;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CalendarEvent =
  | { kind: "public_holiday"; date: string; name: string }
  | { kind: "staff_leave"; date: string; leave: StaffLeave }
  | { kind: "staff_birthday"; date: string; staffId: string; name: string; photoUrl: string | null }
  | { kind: "child_birthday"; date: string; childId: string; name: string; photoUrl: string | null };

export type CalendarDay = {
  date: string;
  inMonth: boolean;
  events: CalendarEvent[];
};

// ---------------------------------------------------------------------------
// Email — templates, family contacts, enquiries, and sent/drafted history
// (migration 0050). See src/lib/data/email.ts and src/lib/actions/email.ts.
// ---------------------------------------------------------------------------

export type EmailTemplateCategory = "enrolment" | "everyday" | "fees" | "events";

export type EmailTemplate = {
  id: string;
  key: string;
  label: string;
  category: EmailTemplateCategory;
  icon: string;
  subject: string;
  body: string;
  is_active: boolean;
  sort_order: number;
  updated_at: string;
  /** When it was made, and who last saved it (null: never saved through Earlydesk). */
  created_at?: string | null;
  updated_by?: string | null;
  /** A design email's sections (migration 0094); null for a plain template. */
  design?: unknown | null;
  preview_text?: string | null;
  /** This design template opens from that reminder (migration 0109). */
  reminder_default?: EmailReminderKind | null;
};

export type FamilyContact = {
  id: string;
  bill_payer_id: string;
  full_name: string;
  relationship: string | null;
  email: string | null;
  phone: string | null;
  is_primary: boolean;
};

/** One person an email could go to for a given child — the bill payer, the
 * child's own primary contact (PC1) if set and different, and any extra
 * family_contacts rows for that family. Always has a real email address
 * already (no option without one is ever offered); `source` is only for
 * labelling in the recipient picker. */
export type EmailRecipientOption = {
  source: "bill_payer" | "primary_contact" | "family_contact" | "staff";
  id: string | null; // family_contacts.id when source is "family_contact", else null
  name: string;
  relationship: string | null;
  email: string;
};

export type FamilyEnquiryStatus = "enquiry" | "converted" | "dismissed";

export type FamilyEnquiry = {
  id: string;
  child_full_name: string;
  parent_full_name: string;
  parent_email: string;
  parent_phone: string | null;
  intended_room_id: string | null;
  intended_room_name: string | null;
  intended_start_date: string | null;
  status: FamilyEnquiryStatus;
  converted_child_id: string | null;
  notes: string | null;
  created_at: string;
  /** What the family said when asked how they heard about Beach Kids
   * (family_enquiries.reported_source, migration 0066). Reported by the
   * family, not tracked automatically. undefined when the migration hasn't
   * been run; null when not asked/recorded. */
  reported_source?: EnquiryReportedSource | null;
  reported_source_detail?: string | null;
};

export type EnquiryReportedSource = "facebook" | "instagram" | "google" | "word_of_mouth" | "drove_past" | "other";

export type PotentialDuplicateFamily = {
  kind: "bill_payer" | "enquiry";
  id: string;
  parent_name: string;
  email: string | null;
  childNames: string[];
};

export type EmailMessageStatus = "draft" | "sending" | "sent" | "failed";
export type EmailReminderKind = "birthday" | "welcome" | "farewell";

export type EmailAttachment = {
  name: string;
  storage_path: string;
  size: number;
};

export type EmailMessage = {
  id: string;
  template_key: string | null;
  template_label: string | null;
  child_id: string | null;
  child_name: string | null;
  staff_id: string | null;
  staff_name: string | null;
  bill_payer_id: string | null;
  family_enquiry_id: string | null;
  recipient_name: string | null;
  recipient_email: string;
  subject: string;
  body: string;
  status: EmailMessageStatus;
  reminder_kind: EmailReminderKind | null;
  reminder_event_date: string | null;
  attachments: EmailAttachment[];
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
};

/** A birthday, start date or leaving date falling within the next few days
 * — what the Email page's two "coming up" panels show. `alreadyHandled` is
 * set once a draft or sent email_messages row already exists for this
 * exact occurrence, so the panel can show that instead of inviting a second
 * one (see the uniq_email_messages_reminder_occurrence index). */
export type UpcomingFamilyReminder = {
  kind: EmailReminderKind;
  date: string; // this occurrence's real calendar date (this year's birthday, the actual start/leaving date)
  childId: string;
  childName: string;
  roomName: string | null;
  turningAge: number | null; // only set for "birthday"
  isToday: boolean;
  alreadyHandled: "draft" | "scheduled" | "sent" | null;
  draftEmailId: string | null; // set when alreadyHandled is "draft" or "scheduled", to open it
  /** First days only: the personalised welcome email (0141+) this child is already in, if any.
   * Welcome emails are prepared in Children → Welcome email, never the general composer. */
  welcome?: { id: string; status: string } | null;
  /** When the email is scheduled to send (alreadyHandled === "scheduled"). */
  scheduledFor?: string | null;
};

// ---------------------------------------------------------------------------
// Marketing — social media post planning, scheduling and real Facebook/
// Instagram publishing via the Meta Graph API (migration 0064). See
// src/lib/data/marketing.ts, src/lib/actions/marketing.ts and
// src/lib/marketing/*. Connections NEVER carry a raw access token out of
// the data layer — see MarketingConnection below.
// ---------------------------------------------------------------------------

export type MarketingPlatform = "facebook" | "instagram";
export type MarketingPostStatus = "draft" | "scheduled" | "publishing" | "published" | "failed";
export type MarketingPlatformResultStatus = "pending" | "publishing" | "published" | "failed" | "skipped";
export type MarketingConnectionPlatform = "facebook_page" | "instagram_business";
export type MarketingConnectionStatus = "disconnected" | "connected" | "expired" | "error";
export type MarketingMediaConsentSource = "on_file" | "unknown" | "declined";

/** One real child identified in a piece of media, and the actual
 * permission-review outcome recorded for them on this post. Never implies
 * permission exists just because a photo was uploaded — consentConfirmed
 * only becomes true when a staff member explicitly ticks it on the
 * Create/Edit post screen, after checking consentSource (a snapshot of
 * children.marketing_photo_consent at review time). */
export type MarketingPostMediaChildTag = {
  childId: string | null;
  childName: string | null;
  consentConfirmed: boolean;
  consentSource: MarketingMediaConsentSource;
  /** The child's public-media permission as recorded on their profile
   * right now (children.marketing_photo_consent) — true, false (family
   * declined) or null (not recorded). This, not the tag, decides whether
   * the child can appear in a post. */
  currentConsent: boolean | null;
};

export type MarketingPostMedia = {
  id: string;
  url: string; // public URL into the marketing-media bucket
  mediaType: "image" | "video";
  mimeType: string;
  fileSize: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  sortOrder: number;
  altText: string | null;
  taggedChildren: MarketingPostMediaChildTag[];
  /** Photos (stage 4): the gallery photo this is a copy of. */
  photoId?: string | null;
  /** When someone confirmed every child who can be identified is accounted
   * for. Undefined: the database update (0126) hasn't been run. */
  peopleConfirmedAt?: string | null;
  /** What Photos says about the gallery photo NOW (checked again before publishing). */
  gallery?: { checked: boolean; deleted: boolean; children: Array<{ id: string; name: string }> } | null;
};

export type MarketingPostPlatformResult = {
  platform: MarketingPlatform;
  status: MarketingPlatformResultStatus;
  externalPostId: string | null;
  externalPermalink: string | null;
  errorMessage: string | null;
  attemptCount: number;
  lastAttemptedAt: string | null;
  publishedAt: string | null;
};

export type MarketingPost = {
  id: string;
  /** Internal title, never posted (marketing_posts.title, migration 0066).
   * null when not set — or when that migration hasn't been run yet, in
   * which case titleSupported is false. */
  title: string | null;
  titleSupported: boolean;
  caption: string;
  captionFacebook: string | null; // null = falls back to `caption` for Facebook
  captionInstagram: string | null; // null = falls back to `caption` for Instagram
  platforms: MarketingPlatform[];
  status: MarketingPostStatus;
  scheduledAt: string | null; // ISO instant (UTC) — render in Pacific/Auckland, see src/lib/marketing/timezone.ts
  publishedAt: string | null;
  suggestionKey: string | null;
  photoPermissionReviewed: boolean;
  media: MarketingPostMedia[];
  platformResults: MarketingPostPlatformResult[];
  createdAt: string;
  updatedAt: string;
  // Derived: true when any tagged child on this post's media has not had
  // consent explicitly confirmed — used to block scheduling/publishing and
  // to show the "Needs review" badge from the reference mockup honestly
  // (driven by real per-child state, not a fixed example).
  needsPhotoPermissionReview: boolean;
};

/** A connection's app-facing shape — deliberately has no token field at
 * all, encrypted or otherwise. The data layer (getMarketingConnections)
 * never selects access_token_encrypted into this type. */
export type MarketingConnection = {
  platform: MarketingConnectionPlatform;
  externalAccountId: string | null;
  externalAccountName: string | null;
  status: MarketingConnectionStatus;
  scopes: string[];
  tokenExpiresAt: string | null;
  connectedAt: string | null; // long_lived_token_obtained_at
  lastVerifiedAt: string | null;
  lastError: string | null;
};

export type MarketingSettings = {
  monthlyGoal: number;
  weeklyGoalEnabled: boolean;
  weeklyGoal: number | null;
  christmasClosureStart: string | null;
  christmasReopeningDate: string | null;
  updatedAt: string;
};

export type MarketingOverviewStats = {
  monthlyGoal: number;
  weeklyGoalEnabled: boolean;
  weeklyGoal: number | null;
  publishedThisMonth: number; // content items (one per post, dual-platform counts once)
  scheduledThisMonth: number;
  draftCount: number;
  scheduledCount: number;
  failedCount: number; // failed-and-unresolved platform results needing attention
};

export type MarketingSuggestionCategory =
  | "enrolment"
  | "activity"
  | "staff_intro"
  | "whanau_reminder"
  | "event"
  | "public_holiday"
  | "christmas_closure"
  | "christmas_reopening";

/** An editable, non-fabricated post idea. Every suggestion is generated
 * from real data (a real public holiday date, Ethan's own entered
 * Christmas dates, a real upcoming event already on the Calendar) — see
 * src/lib/marketing/post-suggestions.ts. There is no "promotions" or
 * "available spaces" category here unless real data backs it; nothing
 * invents numbers or dates. */
export type MarketingSuggestion = {
  key: string;
  category: MarketingSuggestionCategory;
  title: string;
  description: string;
  suggestedCaption: string;
  relevantDate: string | null;
  alreadyDrafted: boolean;
};

export type MarketingCalendarDay = {
  date: string;
  inMonth: boolean;
  posts: MarketingPost[];
  publicHoliday: NzPublicHoliday | null;
};

export type MarketingCalendarWeek = {
  weekStartDate: string;
  days: MarketingCalendarDay[];
};
