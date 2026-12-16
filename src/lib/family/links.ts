// Family access, stage B: words and small rules shared by the admin page
// (Settings → Families), the family's own pages and the invitation page.
// Pure and client-safe. The decisions themselves are made by the database
// (family_link_problem in 0132); this file only explains them.

export type LinkState = "invited" | "active" | "paused" | "ended";
export type Relationship = "guardian" | "caregiver";
export type VerifiedHow = "enrolment_form" | "guardianship_evidence" | "court_document" | "other";

export const VERIFIED_HOW: Array<{ key: VerifiedHow; label: string; hint: string }> = [
  { key: "enrolment_form", label: "Enrolment form", hint: "Named as a parent or guardian on the signed enrolment form." },
  { key: "guardianship_evidence", label: "Guardianship evidence sighted", hint: "For example a birth certificate or a parenting order." },
  { key: "court_document", label: "Court document sighted", hint: "A court order naming them, read for what it allows." },
  { key: "other", label: "Other (say how)", hint: "Write how it was checked." },
];

export const verifiedLabel = (k: string) => VERIFIED_HOW.find((v) => v.key === k)?.label ?? k;

/** Why a link can't be used, in plain words. null/undefined = it works. */
export const PROBLEM_LABEL: Record<string, string> = {
  invited: "Invited, not accepted yet",
  paused: "Paused",
  ended: "Ended",
  child_archived: "Child's profile archived",
  contact_removed: "Contact no longer on the child's record",
  email_changed: "Contact's email has changed: check it and link again",
  not_guardian: "No longer ticked parent/guardian",
  no_access: "Contact marked no access",
  restricted: "A restriction covers information about the child",
  restriction_unanswered: "A restriction hasn't been answered: does it cover information?",
  no_account: "No login yet",
  not_family_login: "That email belongs to a staff login",
  account_off: "Login paused",
  missing: "Not found",
};

export function problemLabel(code: string | null | undefined): string {
  if (!code) return "Working";
  return PROBLEM_LABEL[code] ?? code;
}

/** Problems an admin can't simply resume past: the record itself has to change. */
export function needsRecordChange(code: string | null | undefined): boolean {
  return !!code && ["email_changed", "not_guardian", "no_access", "restricted", "restriction_unanswered", "contact_removed", "child_archived"].includes(code);
}

export const INVITATION_STATE_LABEL: Record<string, string> = {
  ok: "Ready",
  unknown: "This invitation link isn't valid. Check you copied all of it, or ask the centre for a new one.",
  used: "This invitation has already been used. Sign in with your email and password.",
  replaced: "A newer invitation has been sent. Use the most recent one, or ask the centre for a new one.",
  expired: "This invitation has expired (they last 7 days). Ask the centre for a new one.",
  app_off: "The family app isn't open at the moment. Please try again later.",
  link_stopped: "This invitation can't be used. Please contact the centre.",
};

/** The address only partly shown on the invitation page (it's the one the
 * centre has on file; the family needs to recognise it, not read it out). */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const keep = user.length <= 2 ? user.slice(0, 1) : user.slice(0, 2);
  return `${keep}${"•".repeat(Math.max(1, Math.min(6, user.length - keep.length)))}@${domain}`;
}

/** A first name for the family's pages: preferred name, else the first word. */
export function firstNameOf(fullName: string, preferred: string | null | undefined): string {
  const p = String(preferred ?? "").trim();
  return p || String(fullName ?? "").trim().split(/\s+/)[0] || "Your child";
}

/** Mirrors family_link_problem() (0132), for the test copy and for checks
 * in tests. The database's own function is what's used for real. */
export function linkProblem(args: {
  link: { state: LinkState; relationship: Relationship; contact_email: string; child_id: string; contact_id: string; profile_id: string | null };
  child: { archived_at: string | null } | null;
  contact: { child_id: string; full_name: string; email: string | null; person_id: string | null; is_parent_guardian: boolean; forbidden_access: boolean } | null;
  restrictions: Array<{ child_id: string; kind: string; covers_information: boolean | null; contact_id: string | null; person_id: string | null; person_name: string; archived_at: string | null; starts_on: string | null; ends_on: string | null }>;
  profile: { role: string; active: boolean } | null;
  today: string;
}): string | null {
  const { link, child, contact } = args;
  if (link.state === "ended") return "ended";
  if (child?.archived_at) return "child_archived";
  if (!contact || contact.child_id !== link.child_id) return "contact_removed";
  if (String(contact.email ?? "").trim().toLowerCase() !== link.contact_email) return "email_changed";
  if (link.relationship === "guardian" && !contact.is_parent_guardian) return "not_guardian";
  if (contact.forbidden_access) return "no_access";
  const norm = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  for (const r of args.restrictions) {
    if (r.child_id !== link.child_id || r.archived_at) continue;
    if (r.starts_on && r.starts_on > args.today) continue;
    if (r.ends_on && r.ends_on < args.today) continue;
    const match = r.contact_id === link.contact_id || (r.person_id !== null && r.person_id === contact.person_id) || norm(r.person_name) === norm(contact.full_name);
    if (!match) continue;
    if (r.kind === "information_only" || r.covers_information === true) return "restricted";
    if (r.covers_information === null) return "restriction_unanswered";
  }
  if (link.state === "paused") return "paused";
  if (link.state === "invited") return "invited";
  if (!args.profile) return "no_account";
  if (args.profile.role !== "whanau") return "not_family_login";
  if (!args.profile.active) return "account_off";
  return null;
}
