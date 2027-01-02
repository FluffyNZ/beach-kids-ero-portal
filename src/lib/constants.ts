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
  StaffGrowthCycleStatus,
  ChildStatus,
  StockSupplier,
  FinanceIncomeSource,
  LearningStoryStatus,
  HazardCheckCategory,
  HazardRiskLevel,
  StaffLeaveType,
  StaffLeaveStatus,
} from "@/lib/supabase/database.types";
import type { EmailTemplateCategory, EmailMessageStatus, EmailReminderKind } from "@/lib/types";

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/checklist", label: "ERO Checklist", icon: "checklist" },
  { href: "/evidence", label: "Evidence Library", icon: "library" },
  { href: "/policies", label: "Policies", icon: "policies" },
  { href: "/records", label: "Health & Safety", icon: "records" },
  { href: "/staff", label: "Staff", icon: "staff" },
  { href: "/roster", label: "Roster", icon: "roster" },
  { href: "/children", label: "Children", icon: "children" },
  { href: "/children/hours", label: "Attendance", icon: "attendance" },
  { href: "/internal-evaluation", label: "Internal evaluation", icon: "evaluation" },
  { href: "/calendar", label: "Calendar", icon: "calendar" },
  { href: "/email", label: "Email", icon: "email" },
  { href: "/marketing", label: "Marketing", icon: "marketing" },
  { href: "/stock-orders", label: "Stock Orders", icon: "stock" },
  { href: "/finances/fees", label: "Fees", icon: "fees" },
  { href: "/finances", label: "Finances", icon: "finances" },
  { href: "/tasks", label: "Tasks", icon: "actions" },
  { href: "/audit-pack", label: "Audit Pack", icon: "pack" },
  { href: "/settings", label: "Settings", icon: "settings" },
] as const;

// ---------------------------------------------------------------------------
// Application shell navigation (Phase 1 -- CRM-direction IA)
// ---------------------------------------------------------------------------
//
// This is the sidebar's information architecture, distinct from the flat
// NAV_ITEMS above (which mobile-nav.tsx still uses as-is -- untouched by
// this pass). Every item here maps to a route that already exists and
// already works; nothing new was built to fill a gap. Two kinds of items
// don't have their own dedicated page yet:
//
//   - status: "soon"  -- no existing implementation at all (e.g. Reports).
//     Rendered disabled, never a real link, so nothing fake is exposed.
//     ("Messages" used to be one of these -- it's now the real, built
//     "Email" page below, linking to /email.)
//   - children        -- an existing feature (e.g. Evidence Library, Audit
//     Pack) that's real and built, but doesn't have its "final" combined
//     section yet, so it's nested under the closest existing page instead
//     of being dropped from the nav.
//
// A few labels intentionally point at an existing page whose current name
// doesn't match the new label ("Attendance" ->
// /children/hours, "Health & Safety" -> /records) -- see DESIGN_SYSTEM.md
// for the reasoning behind each of those. ("Rooms" -> /roster used to be
// one of these too, but Ethan asked for the nav label to just say "Roster"
// since that's what the page actually is. Tasks moved from /actions to
// /tasks in December 2026; /actions redirects there.)

export type ShellNavStatus = "active" | "soon";

export type ShellNavChild = {
  href: string;
  label: string;
};

export type ShellNavItem = {
  label: string;
  icon: string;
  status: ShellNavStatus;
  href?: string; // set when status is "active"
  children?: ShellNavChild[];
  // Set on exactly the Email nav item — tells the sidebar to look up a live
  // count (outstanding birthday/welcome/farewell reminders) in the
  // `badgeCounts` map passed in from the layout, rather than baking a
  // number into this static list.
  //
  // "inboxUnread" (Business Inbox) is the live unread-conversation count,
  // kept up to date in the browser by InboxLiveProvider.
  badgeKey?: "emailReminders" | "inboxUnread" | "email";
  // Shown only to logins with Business Inbox access (admins, plus anyone an
  // admin has given access in Settings → Business Inbox).
  requires?: "inbox" | "photos";
  // Other routes that belong to this item's area even though they live
  // under another path — e.g. the printable booked roll (/roster/
  // attendance-roll) belongs to Attendance, not Roster.
  alsoActiveFor?: string[];
};

/** Which nav item a route belongs to: the item whose href (or one of its
 * `alsoActiveFor` paths or child links) is the longest match for the
 * current path. Only that one item is highlighted, so /children/hours
 * highlights Attendance and not Children as well. Returns the item's index
 * in `items`, or -1 when nothing matches. */
export function activeNavIndex(
  pathname: string,
  items: Array<{ href?: string; alsoActiveFor?: string[]; children?: Array<{ href: string }> }>
): number {
  let best = -1;
  let bestLength = -1;
  items.forEach((item, i) => {
    const paths = [item.href, ...(item.alsoActiveFor ?? []), ...(item.children?.map((c) => c.href) ?? [])].filter(
      (p): p is string => Boolean(p)
    );
    paths.forEach((p) => {
      if ((pathname === p || pathname.startsWith(`${p}/`)) && p.length > bestLength) {
        best = i;
        bestLength = p.length;
      }
    });
  });
  return best;
}

export type ShellNavGroup = {
  label: string;
  items: ShellNavItem[];
};

export const NAV_GROUPS: ShellNavGroup[] = [
  {
    label: "Home",
    items: [{ href: "/dashboard", label: "Home", icon: "home", status: "active" }],
  },
  {
    label: "Centre",
    items: [
      { href: "/children", label: "Children", icon: "children", status: "active" },
      { href: "/staff", label: "Staff", icon: "staff", status: "active" },
      { href: "/roster", label: "Roster", icon: "rooms", status: "active" },
      {
        href: "/children/hours",
        label: "Attendance",
        icon: "attendance",
        status: "active",
        alsoActiveFor: ["/roster/attendance-roll"],
      },
      // Ongoing curriculum and professional practice, so it has its own place
      // here rather than sitting under ERO & Compliance (p205).
      { href: "/internal-evaluation", label: "Internal evaluation", icon: "evaluation", status: "active" },
    ],
  },
  {
    label: "Engage",
    items: [
      { href: "/photos", label: "Photos", icon: "photos", status: "active", requires: "photos" },
      // One Email item (Email redesign): Business Inbox is its first tab. The
      // badge is the live unread count for logins with inbox access; for
      // anyone else it's this week's email reminders, labelled as such.
      { href: "/email", label: "Email", icon: "email", status: "active", badgeKey: "email" },
      { href: "/marketing", label: "Marketing", icon: "marketing", status: "active" },
      { href: "/calendar", label: "Calendar", icon: "calendar", status: "active" },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/tasks", label: "Tasks", icon: "actions", status: "active" },
      // Fees keeps its pages' original /finances/... addresses (so old links
      // and bookmarks still work); it just has its own place in the sidebar.
      {
        href: "/finances/fees",
        label: "Fees",
        icon: "fees",
        status: "active",
        alsoActiveFor: ["/finances/clients", "/finances/invoices", "/finances/statements", "/finances/familyboost", "/finances/payments", "/finances/transition", "/fees"],
      },
      { href: "/finances", label: "Finance", icon: "finances", status: "active" },
      // Not in the brief's list, but a real, already-built feature that
      // needs a home somewhere so it isn't dropped from the nav entirely --
      // flagged in DESIGN_SYSTEM.md, easy to move once you tell me where.
      { href: "/stock-orders", label: "Stock Orders", icon: "stock", status: "active" },
    ],
  },
  {
    label: "Compliance",
    items: [
      {
        href: "/checklist",
        label: "ERO & Compliance",
        icon: "checklist",
        status: "active",
        children: [
          { href: "/checklist", label: "ERO Checklist" },
          { href: "/evidence", label: "Evidence Library" },
          { href: "/audit-pack", label: "Audit Pack" },
        ],
      },
      { href: "/policies", label: "Policies", icon: "policies", status: "active" },
      { href: "/records", label: "Health & Safety", icon: "records", status: "active", alsoActiveFor: ["/emergency-drills"] },
    ],
  },
];

// Rendered as their own unlabelled group at the very bottom of the sidebar,
// above the account footer.
export const NAV_BOTTOM_ITEMS: ShellNavItem[] = [
  { href: "/settings", label: "Settings", icon: "settings", status: "active" },
];

type PageTitleEntry = { href: string; label: string };

const PAGE_TITLE_ENTRIES: PageTitleEntry[] = (() => {
  const entries: PageTitleEntry[] = [];
  NAV_GROUPS.forEach((group) => {
    group.items.forEach((item) => {
      if (item.href) entries.push({ href: item.href, label: item.label });
      item.children?.forEach((child) => entries.push({ href: child.href, label: child.label }));
    });
  });
  NAV_BOTTOM_ITEMS.forEach((item) => {
    if (item.href) entries.push({ href: item.href, label: item.label });
  });
  // Emergency drills live at their own path but belong to Health & Safety.
  entries.push({ href: "/emergency-drills", label: "Health & Safety" });
  return entries;
})();

/** Derives the persistent top header's page title (Phase 3) from the
 * current route, by matching it against the same NAV_GROUPS/NAV_BOTTOM_ITEMS
 * data the sidebar already renders — so every page gets a consistent header
 * title without each one having to declare it separately. A route nested
 * under a nav item (e.g. "/children/123", "/roster/ratios") falls back to
 * that item's label; among several matches, the longest (most specific)
 * href wins. */
export function getPageTitle(pathname: string): string {
  const matches = PAGE_TITLE_ENTRIES.filter(
    (entry) => pathname === entry.href || pathname.startsWith(`${entry.href}/`)
  );
  if (matches.length === 0) return "Beach Kids";
  return matches.reduce((best, entry) => (entry.href.length > best.href.length ? entry : best)).label;
}

// A plain Mon-Fri weekday list with no "server-only" import attached, so it
// can be used from client components too (e.g. StaffAvailabilityForm) —
// lib/data/attendance-roll.ts re-exports this as ATTENDANCE_WEEKDAYS for its
// existing server-side callers, rather than every caller needing its own
// copy of the same 5 rows.
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri";

export const WEEKDAYS: Array<{ key: Weekday; label: string }> = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
];

export const STAFF_LEAVE_TYPES: StaffLeaveType[] = [
  "annual",
  "other",
  "sick",
  "unpaid",
  "unavailable",
  "day_off",
  "stat_taken",
  "alt_taken",
  "ph_worked",
];

export const STAFF_LEAVE_TYPE_LABEL: Record<StaffLeaveType, string> = {
  annual: "Annual",
  sick: "Sick",
  unpaid: "Unpaid",
  other: "Leave",
  unavailable: "Unavailable",
  day_off: "Day off",
  // 0116 — the names Smartly uses.
  stat_taken: "Statutory Holiday Taken",
  alt_taken: "Alternative Holiday Taken",
  ph_worked: "Public Holiday Worked",
};

/** In a sentence or title: "Annual leave", and plain "Leave" when no kind was chosen. */
export const leaveInWords = (t: string): string => {
  const label = STAFF_LEAVE_TYPE_LABEL[t as StaffLeaveType];
  return t === "other" || !label ? STAFF_LEAVE_TYPE_LABEL.other : `${label} leave`;
};

export const STAFF_LEAVE_STATUSES: StaffLeaveStatus[] = ["requested", "approved", "declined", "cancelled"];

export const STAFF_LEAVE_STATUS_LABEL: Record<StaffLeaveStatus, string> = {
  requested: "Requested",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
};

export const STOCK_SUPPLIERS: StockSupplier[] = ["gilmours", "qizzle", "clean_boss"];

export const STOCK_SUPPLIER_LABEL: Record<StockSupplier, string> = {
  gilmours: "Gilmours",
  qizzle: "Qizzle",
  clean_boss: "Clean Boss",
};

// ---------------------------------------------------------------------------
// Email feature labels/tones (see src/lib/data/email.ts, src/app/(portal)/email)
// ---------------------------------------------------------------------------

export const EMAIL_TEMPLATE_CATEGORIES: EmailTemplateCategory[] = ["enrolment", "everyday", "fees", "events"];

export const EMAIL_TEMPLATE_CATEGORY_LABEL: Record<EmailTemplateCategory, string> = {
  enrolment: "Enquiries & Enrolment",
  everyday: "Everyday & Updates",
  fees: "Fees & Admin",
  events: "Events & Farewells",
};

export const EMAIL_REMINDER_KIND_LABEL: Record<EmailReminderKind, string> = {
  birthday: "Birthday",
  welcome: "Welcome",
  farewell: "Farewell",
};

/** Which seeded template a reminder's "Prepare email" button starts from —
 * see migration 0050's seed data for these three keys. */
export const EMAIL_REMINDER_TEMPLATE_KEY: Record<EmailReminderKind, string> = {
  birthday: "birthday_wishes",
  welcome: "welcome",
  farewell: "farewell",
};

export const EMAIL_MESSAGE_STATUS_LABEL: Record<EmailMessageStatus, string> = {
  draft: "Draft",
  sending: "Sending",
  sent: "Sent",
  failed: "Failed",
};

export function emailMessageStatusTone(status: EmailMessageStatus): StatusTone {
  switch (status) {
    case "sent":
      return "ready";
    case "draft":
      return "neutral";
    case "sending":
      return "attention";
    case "failed":
      return "action";
  }
}

/** Tone for a reminder's handled-state chip on the Email page's two "coming
 * up" panels — `null` (nothing drafted yet) is the one that should actually
 * catch the eye, since it's the one still needing action. */
export function emailReminderTone(alreadyHandled: "draft" | "scheduled" | "sent" | null): StatusTone {
  if (alreadyHandled === "sent" || alreadyHandled === "scheduled") return "ready";
  if (alreadyHandled === "draft") return "neutral";
  return "attention";
}

// Suggestions only, offered via a datalist on the outgoing form — not an
// enforced enum, since real overhead categories vary business to business
// and shouldn't be limited to a fixed list.
export const FINANCE_OUTGOING_CATEGORY_SUGGESTIONS = [
  "Rent",
  "Power",
  "Water",
  "Insurance",
  "Wages & PAYE",
  "Cleaning & Supplies",
  "Food & Kitchen",
  "Educational Resources",
  "Repairs & Maintenance",
  "Telephone & Internet",
  "Accounting & Professional Fees",
  "Bank Fees",
  "Vehicle",
  "Other",
];

export const FINANCE_INCOME_SOURCE_LABEL: Record<FinanceIncomeSource, string> = {
  moe_funding: "MOE Funding",
  parent_invoice: "Parent Invoice",
  other: "Other Income",
};

export const CHILD_STATUSES: ChildStatus[] = ["active", "left"];

export const CHILD_STATUS_LABEL: Record<ChildStatus, string> = {
  active: "Active",
  left: "No longer attending",
};

export function childStatusTone(status: ChildStatus): StatusTone {
  return status === "active" ? "ready" : "neutral";
}

// 20 Hours ECE is a government subsidy every child qualifies for from this
// age — not a per-child judgement call, so eligibility is derived from age
// rather than set manually (see isEceEligible below).
export const ECE_ELIGIBLE_AGE_YEARS = 3;

export function isEceEligible(ageYears: number | null): boolean {
  return ageYears !== null && ageYears >= ECE_ELIGIBLE_AGE_YEARS;
}

/** "1y 7m" style label from a child's stored age snapshot, matching the
 * format the source fees report itself uses. */
export function formatChildAge(years: number | null, months: number | null): string {
  if (years === null && months === null) return "Age not set";
  return `${years ?? 0}y ${months ?? 0}m`;
}

// Aligned with the four official ERO sections, since that's how Beach
// Kids' own policy review calendar organises things — plus a catch-all.
export const POLICY_CATEGORIES = [
  "Curriculum",
  "Premises & Facilities",
  "Health & Safety",
  "Governance, Management & Administration",
  "Other",
];

export const REVIEW_CYCLE_LABEL: Record<PolicyReviewCycle, string> = {
  annual: "Annual",
  biannual: "Bi-annual",
  three_yearly: "3 yearly",
};

export const POLICY_STATUS_LABEL: Record<PolicyStatus, string> = {
  active: "Active",
  archived: "Archived",
};

export const POLICY_VERSION_STATUS_LABEL: Record<PolicyVersionStatus, string> = {
  draft: "Draft",
  approved: "Approved",
};

export function policyVersionTone(status: PolicyVersionStatus): StatusTone {
  return status === "approved" ? "ready" : "attention";
}

export const STAFF_STATUS_LABEL: Record<StaffStatus, string> = {
  active: "Active",
  former: "Former staff",
};

export const STAFF_CONTRACT_TYPES: StaffContractType[] = [
  "permanent",
  "fixed_term",
  "casual",
  "relief",
  "director",
];

export const STAFF_CONTRACT_TYPE_LABEL: Record<StaffContractType, string> = {
  permanent: "Permanent",
  fixed_term: "Fixed-term",
  casual: "Casual",
  relief: "Relief",
  director: "Director",
};

// A distinct colour per contract type so they're distinguishable at a
// glance on the staff list, not just by their text label.
export const STAFF_CONTRACT_TYPE_BADGE: Record<StaffContractType, string> = {
  permanent: "bg-kelp-50 text-kelp-600",
  fixed_term: "bg-orange-50 text-orange-600",
  casual: "bg-blue-50 text-blue-600",
  relief: "bg-yellow-50 text-yellow-600",
  director: "bg-purple-50 text-purple-600",
};

export const STAFF_QUALIFICATION_STATUSES: StaffQualificationStatus[] = ["not_qualified", "qualified", "studying"];

export const STAFF_QUALIFICATION_STATUS_LABEL: Record<StaffQualificationStatus, string> = {
  not_qualified: "Not qualified",
  qualified: "Qualified",
  studying: "Student (in training)",
};

export function staffQualificationTone(status: StaffQualificationStatus): StatusTone {
  switch (status) {
    case "qualified":
      return "ready";
    case "studying":
      return "attention";
    case "not_qualified":
    default:
      return "neutral";
  }
}

export const EMERGENCY_DRILL_TYPES: EmergencyDrillType[] = [
  "fire_evacuation",
  "earthquake",
  "tsunami",
  "lockdown",
  "other",
];

export const EMERGENCY_DRILL_TYPE_LABEL: Record<EmergencyDrillType, string> = {
  fire_evacuation: "Fire evacuation",
  earthquake: "Earthquake (drop, cover, hold)",
  tsunami: "Tsunami",
  lockdown: "Lockdown",
  other: "Other",
};

// The fixed set of documents every staff profile needs on file — this is
// what the Required Documents ring on each profile is built from. Order
// here is the display order on the profile.
// "induction" used to be in this list — it's now tracked by the dedicated
// Induction Pack section on the profile instead, so it's no longer counted
// as a required document for anyone (moved down to STAFF_DOCUMENT_CATEGORIES
// below, so any file already on file for it stays visible under "Other
// documents").
export const REQUIRED_STAFF_DOCUMENT_CATEGORIES: StaffDocumentCategory[] = [
  "contract",
  "police_vet",
  "safety_check",
  "staff_profile_form",
  "identification",
  "secondary_identification",
  "tax_kiwisaver",
  "cv_interview",
  "job_description",
];

// Two more required documents, only once someone is ticked "Qualified" in
// their Qualifications & pay parity section.
export const REQUIRED_QUALIFIED_DOCUMENT_CATEGORIES: StaffDocumentCategory[] = [
  "qualification",
  "pay_parity_agreement",
];

// Directors aren't kaiako on the floor day-to-day and run a much lighter
// paperwork trail than classroom staff — per Ethan (2026-10-15), a
// director's required documents are exactly these three, full stop. This
// is deliberately a short, fixed list rather than "everything minus a few
// exemptions": it doesn't grow if REQUIRED_STAFF_DOCUMENT_CATEGORIES gains
// a new category later, and it applies regardless of qualification status
// (a qualified director still only needs these three, not the
// qualification/pay-parity documents too).
export const DIRECTOR_REQUIRED_DOCUMENT_CATEGORIES: StaffDocumentCategory[] = [
  "safety_check",
  "identification",
  "secondary_identification",
];

export function getRequiredStaffDocumentCategories(
  qualificationStatus: StaffQualificationStatus,
  contractType?: StaffContractType | null
): StaffDocumentCategory[] {
  if (contractType === "director") {
    return DIRECTOR_REQUIRED_DOCUMENT_CATEGORIES;
  }

  let categories = REQUIRED_STAFF_DOCUMENT_CATEGORIES;

  if (qualificationStatus === "qualified") {
    // Qualified staff aren't required to have a Police Verification on
    // file here — swap in the 2 qualified-only documents instead.
    categories = [...categories.filter((c) => c !== "police_vet"), ...REQUIRED_QUALIFIED_DOCUMENT_CATEGORIES];
  }

  return categories;
}

// Everything else — optional extras, offered in the "Other documents"
// upload dropdown rather than counted toward the required-documents ring.
// cv_work_history/interview_recruitment are older enum values superseded
// by the combined "CV & Interview" required category above — deliberately
// left out of this list, same as before (see migration 0009).
export const STAFF_DOCUMENT_CATEGORIES: StaffDocumentCategory[] = [
  "induction",
  "first_aid",
  "visa_work_entitlement",
  "child_protection",
  "professional_growth_cycle",
  "other",
];

export const STAFF_DOCUMENT_CATEGORY_LABEL: Record<StaffDocumentCategory, string> = {
  contract: "Contract",
  identification: "Identification",
  police_vet: "Police Verification",
  safety_check: "Safety Checking",
  child_protection: "Child protection",
  first_aid: "First aid certificate",
  qualification: "Qualification & Teacher Registration",
  visa_work_entitlement: "Visa / work entitlement",
  professional_growth_cycle: "Professional Growth Cycle record",
  staff_profile_form: "Staff Profile Form",
  cv_work_history: "CV / work history",
  job_description: "Job Description",
  interview_recruitment: "Interview / recruitment evidence",
  induction: "Induction",
  tax_kiwisaver: "Tax & KiwiSaver",
  cv_interview: "CV & Interview",
  pay_parity_agreement: "Pay Parity Agreement",
  secondary_identification: "Identification (2nd form)",
  other: "Other",
};

// Which document categories belong on the Qualifications tab (teaching
// qualification/registration and first aid) vs the general Documents tab
// (contracts, certificates, safety checking, police verification and
// everything else) — per the brief's split between the two tabs. Safety
// checking moved to the Documents tab on 2026-10-15; Police Verification
// followed on the same day, per Ethan: for staff who aren't qualified, a
// police vet is a compliance/safety-check-style document, not a teaching
// qualification, so it belongs alongside Safety Checking on Documents
// rather than on Qualifications — this applies regardless of qualification
// status, since a qualified person never has this category required in the
// first place (see getRequiredStaffDocumentCategories above). Built from
// the existing category lists above rather than a fresh fixed list, so a
// category never silently goes missing from both tabs if the categories
// list itself changes later.
export const STAFF_QUALIFICATION_TAB_DOCUMENT_CATEGORIES: StaffDocumentCategory[] = [
  "qualification",
  "first_aid",
];

export function splitStaffDocumentCategoriesForTabs(categories: StaffDocumentCategory[]): {
  qualificationTab: StaffDocumentCategory[];
  documentsTab: StaffDocumentCategory[];
} {
  return {
    qualificationTab: categories.filter((c) => STAFF_QUALIFICATION_TAB_DOCUMENT_CATEGORIES.includes(c)),
    documentsTab: categories.filter((c) => !STAFF_QUALIFICATION_TAB_DOCUMENT_CATEGORIES.includes(c)),
  };
}

export const STAFF_GROWTH_CYCLE_STATUSES: StaffGrowthCycleStatus[] = ["open", "closed"];

export const STAFF_GROWTH_CYCLE_STATUS_LABEL: Record<StaffGrowthCycleStatus, string> = {
  open: "Open",
  closed: "Closed",
};

export function staffGrowthCycleTone(status: StaffGrowthCycleStatus): StatusTone {
  return status === "open" ? "attention" : "ready";
}

export const SECTION_META: Record<string, { short: string; blurb: string }> = {
  C: { short: "Curriculum", blurb: "Teaching, learning and Te Whāriki." },
  PF: { short: "Premises & Facilities", blurb: "The physical environment." },
  HS: { short: "Health & Safety", blurb: "Health, safety and wellbeing." },
  GMA: {
    short: "Governance, Management & Administration",
    blurb: "Governance, management and administration.",
  },
};

export const COMPLIANCE_LABEL: Record<ComplianceStatus, string> = {
  not_assessed: "Not Assessed",
  yes: "Yes",
  no: "No",
  unsure: "Unsure",
  na: "N/A",
};

export const EVIDENCE_STATUS_LABEL: Record<EvidenceStatusValue, string> = {
  missing: "Missing",
  partial: "Partial",
  ready: "Ready",
  not_required: "Not Required",
};

export const ACTION_PRIORITY_LABEL: Record<ActionPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const ACTION_STATUS_LABEL: Record<ActionStatusValue, string> = {
  open: "Open",
  in_progress: "In Progress",
  completed: "Completed",
};

// Status "tone" drives the shared green/amber/red/grey colour language used
// across the dashboard, checklist and audit pack.
export type StatusTone = "ready" | "attention" | "action" | "neutral";

export function complianceTone(status: ComplianceStatus): StatusTone {
  switch (status) {
    case "yes":
      return "ready";
    case "unsure":
      return "attention";
    case "no":
      return "action";
    case "na":
    case "not_assessed":
    default:
      return "neutral";
  }
}

export function evidenceTone(status: EvidenceStatusValue): StatusTone {
  switch (status) {
    case "ready":
      return "ready";
    case "partial":
      return "attention";
    case "missing":
      return "action";
    case "not_required":
    default:
      return "neutral";
  }
}

export const HAZARD_CATEGORY_LABEL: Record<HazardCheckCategory, string> = {
  indoor: "Indoor",
  outdoor: "Outdoor",
  allergy: "Allergy",
};

export const HAZARD_RISK_LABEL: Record<HazardRiskLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export function hazardRiskTone(risk: HazardRiskLevel): StatusTone {
  switch (risk) {
    case "high":
      return "action";
    case "medium":
      return "attention";
    case "low":
      return "neutral";
  }
}

export function priorityTone(priority: ActionPriority): StatusTone {
  switch (priority) {
    case "critical":
      return "action";
    case "high":
      return "attention";
    case "medium":
      return "neutral";
    case "low":
    default:
      return "neutral";
  }
}

// The roster's four rooms are seeded with a `color` value that's just the
// name of one of the Tailwind colour families already used across the app
// (see tailwind.config.ts) — this maps that name to the actual classes,
// so the roster reuses the app's existing palette instead of inventing one.
const ROOM_COLOR_CLASSES: Record<string, { bg: string; text: string; chip: string }> = {
  kelp: { bg: "bg-kelp-100", text: "text-kelp-600", chip: "bg-kelp-500" },
  blue: { bg: "bg-blue-100", text: "text-blue-600", chip: "bg-blue-500" },
  pink: { bg: "bg-pink-100", text: "text-pink-600", chip: "bg-pink-500" },
  orange: { bg: "bg-orange-100", text: "text-orange-600", chip: "bg-orange-500" },
};

const DEFAULT_ROOM_COLOR_CLASSES = { bg: "bg-sand-200", text: "text-charcoal/60", chip: "bg-charcoal/30" };

export function getRoomColorClasses(color: string | null | undefined) {
  if (!color) return DEFAULT_ROOM_COLOR_CLASSES;
  return ROOM_COLOR_CLASSES[color] ?? DEFAULT_ROOM_COLOR_CLASSES;
}

export const REVIEW_WINDOWS = [30, 60, 90] as const;

// The 11 Records & Compliance modules, as specified. Three (Emergency
// Drills, Staff Compliance Records, Policy & Procedure Reviews) already
// have substantial real functionality elsewhere in the app — their cards
// link straight there instead of duplicating it. The rest are awaiting the
// detailed field-level spec before they're built for real, so their cards
// say so honestly rather than pretending to be finished.
export type RecordsModuleStatus = "linked" | "coming_soon";

export type RecordsModule = {
  key: string;
  label: string;
  description: string;
  status: RecordsModuleStatus;
  href?: string;
  linkedNote?: string;
};

export const RECORDS_MODULES: RecordsModule[] = [
  {
    key: "daily_hazard_checks",
    label: "Daily Hazard Checks",
    description: "Structured daily walk-through checks of each area of the centre.",
    status: "linked",
    href: "/records/hazards",
    linkedNote: "Built from Beach Kids' real Daily Hazard Checklist — indoor, outdoor and allergy items match the paper original for each room.",
  },
  {
    key: "hazard_register",
    label: "Hazard Register",
    description: "A running log of identified hazards, their risk level, and how they were resolved.",
    status: "linked",
    href: "/records/hazards/register",
    linkedNote: "The Hazard & Location log from every Daily Hazard Checklist, in one filterable list.",
  },
  {
    key: "accidents_incidents_illness",
    label: "Accidents / Incidents & Illness",
    description: "Records of accidents, incidents and illness involving children or staff.",
    status: "linked",
    href: "/records/accidents-illness",
    linkedNote: "Built from Beach Kids' real Accident & Illness Form — every field matches the paper original.",
  },
  {
    key: "serious_incident_records",
    label: "Serious Incident Records",
    description: "Records requiring management review and, where relevant, notification.",
    status: "coming_soon",
  },
  {
    key: "medication_records",
    label: "Medication Records",
    description: "Medication authorised, administered and signed for.",
    status: "coming_soon",
  },
  {
    key: "sleep_records",
    label: "Sleep Records",
    description: "Sleep checks and monitoring records.",
    status: "coming_soon",
  },
  {
    key: "emergency_drills",
    label: "Emergency Drills",
    description: "Fire, earthquake, tsunami and lockdown drills, and how each one was evaluated.",
    status: "linked",
    href: "/emergency-drills",
    linkedNote: "Already built — this links to the existing Emergency Drills register.",
  },
  {
    key: "excursions_rams",
    label: "Excursions & RAMS",
    description: "Excursion plans and their Risk Assessment & Management Systems paperwork.",
    status: "coming_soon",
  },
  {
    key: "food_records",
    label: "Food Records",
    description: "Menus, food safety checks and allergen records.",
    status: "coming_soon",
  },
  {
    key: "staff_compliance_records",
    label: "Staff Compliance Records",
    description: "First aid, police vets, practising certificates and other renewal-tracked documents.",
    status: "linked",
    href: "/staff",
    linkedNote: "Already built — this links to the existing Staff documents, which already track expiry.",
  },
  {
    key: "policy_procedure_reviews",
    label: "Policy & Procedure Reviews",
    description: "Policy versions, review cycles and approval history.",
    status: "linked",
    href: "/policies",
    linkedNote: "Already built — this links to the existing Policies register.",
  },
];

// ---------------------------------------------------------------------------
// Learning Stories
// ---------------------------------------------------------------------------

export const LEARNING_STORY_STATUSES: LearningStoryStatus[] = [
  "draft",
  "awaiting_approval",
  "returned_for_editing",
  "published",
  "archived",
];

export const LEARNING_STORY_STATUS_LABEL: Record<LearningStoryStatus, string> = {
  draft: "Draft",
  awaiting_approval: "Awaiting Approval",
  returned_for_editing: "Returned for Editing",
  published: "Published",
  archived: "Archived",
};

export function learningStoryStatusTone(status: LearningStoryStatus): StatusTone {
  switch (status) {
    case "published":
      return "ready";
    case "awaiting_approval":
    case "returned_for_editing":
      return "attention";
    case "draft":
      return "neutral";
    case "archived":
    default:
      return "neutral";
  }
}

/** Tracker-specific tone: a child with no story yet is a RED flag here,
 * distinct from the softer grey a plain draft badge normally gets — the
 * whole point of the tracker is to make "nobody's started" stand out. */
export function trackerCellTone(status: LearningStoryStatus | "none"): StatusTone {
  if (status === "none") return "action";
  if (status === "published") return "ready";
  return "attention";
}

export const LEARNING_STORY_WRITING_PROMPTS = [
  "What happened?",
  "What learning did you notice?",
  "What strengths or interests did you notice?",
  "How could this learning be extended?",
];

export const EVIDENCE_CATEGORIES = [
  "Policy",
  "Procedure",
  "First Aid",
  "Police Vet / Safety Check",
  "Practising Certificate",
  "Fire & Emergency",
  "Building / WOF",
  "Enrolment",
  "Attendance",
  "Curriculum",
  "HR / Staff File",
  "Visa / Work Entitlement",
  "Governance",
  "Photo Evidence",
  "Other",
];
