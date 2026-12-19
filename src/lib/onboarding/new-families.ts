// Which families need a welcome email, and what to do next for each.
// Pure rules, shared by Home's "New families", the Welcome email chooser,
// Coming up, and the + Create menu, so every way in tells the same story.
//
// A child "needs a welcome" by the same rule the preparation screen uses to
// pre-tick them: a current enrolment that starts in the future or started in
// the last 14 days, and isn't already in a welcome (draft, part-sent or
// sent). That is worked out per CHILD, so a sibling welcomed last year never
// stops a newly enrolled child getting theirs. Nothing here sends anything.

import { NEW_ENROLMENT_DAYS, addDays, listNames } from "@/lib/onboarding/welcome";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "12 January", with the year only when it helps. */
export function dayMonth(iso: string, withYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}${withYear ? ` ${m[1]}` : ""}` : iso;
}

export type WelcomeWorkStatus = "pending" | "draft" | "missing" | "partly_sent" | "sent";

export const WELCOME_WORK_LABEL: Record<WelcomeWorkStatus, string> = {
  pending: "Welcome pending",
  draft: "Draft saved",
  missing: "Missing information",
  partly_sent: "Partly sent",
  sent: "Sent",
};
export const WELCOME_WORK_ACTION: Record<WelcomeWorkStatus, string> = {
  pending: "Prepare welcome email",
  draft: "Continue draft",
  missing: "Review details",
  partly_sent: "Review delivery",
  sent: "View email",
};

export type NewFamilyChild = { id: string; name: string; status: string; startDate: string | null; roomName: string | null; familyId: string | null };
export type NewFamilyWelcome = { id: string; familyId: string; status: string; childIds: string[]; sentAt: string | null; updatedAt: string | null };
export type NewFamilyInput = {
  today: string;
  children: NewFamilyChild[];
  /** Welcome emails that aren't cancelled. */
  welcomes: NewFamilyWelcome[];
  families: Record<string, { name: string }>;
  /** Per child: parents and guardians on file, and how many have an email address and no access restriction. */
  guardians: Record<string, { names: string[]; reachable: number }>;
};

export type NewFamilyRow = {
  key: string;
  familyId: string | null;
  /** The welcome email this row is about, when there is one. */
  emailId: string | null;
  childIds: string[];
  /** "Malakai & Xaviier" */
  title: string;
  /** "Damion Test · 2 children" or "Tainui · Starts 12 January" */
  detail: string;
  /** Exactly what's missing, when status is "missing". */
  missing: string | null;
  status: WelcomeWorkStatus;
  statusLabel: string;
  actionLabel: string;
  href: string;
  /** Earliest start date of the children, for ordering. */
  sortDate: string;
};

/** How long a sent welcome stays under "View all". */
export const RECENT_WELCOME_DAYS = 30;

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const namesOf = (kids: NewFamilyChild[]) => (kids.length === 2 ? `${first(kids[0].name)} & ${first(kids[1].name)}` : listNames(kids.map((k) => first(k.name))));

function detailFor(kids: NewFamilyChild[], familyName: string | null, today: string): string {
  if (kids.length === 1) {
    const k = kids[0];
    const when = k.startDate ? `${k.startDate > today ? "Starts" : "Started"} ${dayMonth(k.startDate)}` : "No start date";
    return [k.roomName, when].filter(Boolean).join(" · ");
  }
  const starts = Array.from(new Set(kids.map((k) => k.startDate).filter((d): d is string => Boolean(d)))).sort();
  const when = starts.length === 1 ? `${starts[0] > today ? "Start" : "Started"} ${dayMonth(starts[0])}` : starts.length > 1 ? `First start ${dayMonth(starts[0])}` : null;
  return [familyName, `${kids.length} children`, when].filter(Boolean).join(" · ");
}

/** True when this child would be pre-ticked for a new welcome. */
export function needsWelcome(c: { status: string; startDate: string | null }, today: string, covered: boolean): boolean {
  return c.status === "active" && Boolean(c.startDate && c.startDate >= addDays(today, -NEW_ENROLMENT_DAYS)) && !covered;
}

export function newFamilyRows(input: NewFamilyInput): { attention: NewFamilyRow[]; recent: NewFamilyRow[] } {
  const { today } = input;
  const byId = new Map(input.children.map((c) => [c.id, c]));
  const covered = new Set(input.welcomes.flatMap((w) => w.childIds));
  const attention: NewFamilyRow[] = [];
  const recent: NewFamilyRow[] = [];

  const row = (key: string, familyId: string | null, emailId: string | null, kids: NewFamilyChild[], status: WelcomeWorkStatus, href: string, missing: string | null = null): NewFamilyRow => ({
    key, familyId, emailId, childIds: kids.map((k) => k.id), title: namesOf(kids) || (familyId ? input.families[familyId]?.name ?? "Family" : "Family"),
    detail: detailFor(kids, familyId ? input.families[familyId]?.name ?? null : null, today), missing,
    status, statusLabel: WELCOME_WORK_LABEL[status], actionLabel: WELCOME_WORK_ACTION[status], href,
    sortDate: kids.map((k) => k.startDate).filter((d): d is string => Boolean(d)).sort()[0] ?? "9999-12-31",
  });

  // Welcomes already begun: a draft or a part-sent one stays in view until it's finished.
  for (const w of input.welcomes) {
    const kids = w.childIds.map((id) => byId.get(id)).filter((k): k is NewFamilyChild => Boolean(k));
    const href = `/children/welcome?email=${w.id}`;
    if (w.status === "draft") attention.push(row(`email-${w.id}`, w.familyId, w.id, kids, "draft", href));
    else if (w.status === "approved") attention.push(row(`email-${w.id}`, w.familyId, w.id, kids, "partly_sent", href));
    else if (w.status === "sent" && w.sentAt && w.sentAt.slice(0, 10) >= addDays(today, -RECENT_WELCOME_DAYS)) recent.push(row(`email-${w.id}`, w.familyId, w.id, kids, "sent", href));
  }

  // New children with no welcome yet, one row per family account.
  const waiting = input.children.filter((c) => needsWelcome(c, today, covered.has(c.id)));
  const groups = new Map<string, NewFamilyChild[]>();
  for (const c of waiting) {
    if (!c.familyId) {
      attention.push(row(`child-${c.id}`, null, null, [c], "missing", `/children/${c.id}`, "Not linked to a family account yet"));
      continue;
    }
    groups.set(c.familyId, [...(groups.get(c.familyId) ?? []), c]);
  }
  for (const [familyId, kids] of Array.from(groups.entries())) {
    kids.sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? "") || a.name.localeCompare(b.name));
    const reachable = kids.some((k) => (input.guardians[k.id]?.reachable ?? 0) > 0);
    const anyGuardian = kids.some((k) => (input.guardians[k.id]?.names.length ?? 0) > 0);
    const href = `/children/welcome?family=${familyId}`;
    if (!reachable) {
      attention.push(row(`family-${familyId}`, familyId, null, kids, "missing", anyGuardian ? `/children/${kids[0].id}?tab=contacts` : "/children/contacts/parents", anyGuardian ? "No parent or guardian has an email address" : "No parent or guardian is ticked yet"));
    } else attention.push(row(`family-${familyId}`, familyId, null, kids, "pending", href));
  }

  const order: Record<WelcomeWorkStatus, number> = { partly_sent: 0, missing: 1, pending: 2, draft: 3, sent: 4 };
  attention.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || order[a.status] - order[b.status] || a.title.localeCompare(b.title));
  recent.sort((a, b) => b.sortDate.localeCompare(a.sortDate));
  return { attention, recent };
}

/** What a welcome link for ONE child should say and open (Coming up, a child's profile). */
export function welcomeEntryForChild(childId: string, welcome: { id: string; status: string } | null): { label: string; href: string } | null {
  if (!welcome) return { label: WELCOME_WORK_ACTION.pending, href: `/children/welcome?child=${childId}` };
  if (welcome.status === "draft") return { label: WELCOME_WORK_ACTION.draft, href: `/children/welcome?email=${welcome.id}` };
  if (welcome.status === "approved") return { label: WELCOME_WORK_ACTION.partly_sent, href: `/children/welcome?email=${welcome.id}` };
  return null; // sent: nothing left to do
}

// ---------------------------------------------------------------------------
// The chooser: find a family by a parent, caregiver or child's name.
// ---------------------------------------------------------------------------

export type WelcomeChoice = {
  familyId: string;
  familyName: string;
  children: Array<{ id: string; name: string; roomName: string | null; startDate: string | null; current: boolean }>;
  /** Parents, guardians and the account holder, for searching. */
  people: string[];
  status: WelcomeWorkStatus | null;
  statusLabel: string | null;
  actionLabel: string;
  href: string;
};

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Every word typed must appear in a child's, parent's or the account's name. */
export function searchWelcomeChoices(choices: WelcomeChoice[], query: string): WelcomeChoice[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return choices;
  return choices.filter((c) => {
    const hay = fold([c.familyName, ...c.children.map((k) => k.name), ...c.people].join(" · "));
    return words.every((w) => hay.includes(w));
  });
}
