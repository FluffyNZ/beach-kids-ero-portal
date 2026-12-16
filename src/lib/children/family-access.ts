// Family access check (stage A of the whānau access plan): for each
// enrolled child, is the record ready for parents to be invited one day?
// Read-only and pure — no database access here. Nothing in this file
// gives anyone access to anything; it only reports what's missing.

import {
  FAMILY_APP_PURPOSES,
  currentPermissions,
  informationAnswer,
  limitsCollection,
  normName,
  restrictionActive,
  type PermissionEvent,
  type PermissionState,
  type RestrictionRow,
} from "@/lib/children/records";

export type FamilyCheckChild = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  room_id: string | null;
  bill_payer_id: string | null;
  primary_contact_email: string | null;
};

export type FamilyCheckContact = {
  id: string;
  child_id: string;
  full_name: string;
  relationship: string | null;
  email: string | null;
  person_id: string | null;
  is_parent_guardian: boolean;
  forbidden_access: boolean;
};

export type FamilyCheckInput = {
  children: FamilyCheckChild[];
  contacts: FamilyCheckContact[];
  /** Non-archived restrictions for these children. */
  restrictions: RestrictionRow[];
  /** Permission events for the family app purposes. */
  events: PermissionEvent[];
  /** Email lists: bill payers' own emails and their family contacts. */
  billPayerEmails: Array<{ bill_payer_id: string; email: string | null }>;
  /** Shared whānau person records (for restrictions linked to a person). */
  people: Array<{ id: string; email: string | null }>;
  rooms: Array<{ id: string; name: string }>;
  today: string;
};

export type FamilyCheckIssue =
  | { kind: "no_guardian" }
  | { kind: "guardian_no_email"; names: string[] }
  | { kind: "information_unanswered"; names: string[] }
  | { kind: "legacy_no_access"; names: string[] }
  | { kind: "restricted_on_email_list"; names: string[] };

export type FamilyCheckRow = {
  id: string;
  name: string;
  room: string | null;
  guardians: Array<{ name: string; relationship: string | null; hasEmail: boolean }>;
  permissions: Record<(typeof FAMILY_APP_PURPOSES)[number], PermissionState>;
  issues: FamilyCheckIssue[];
};

export type FamilyCheckSummary = {
  total: number;
  ready: number;
  noGuardian: number;
  guardianNoEmail: number;
  informationToAnswer: number;
  onEmailList: number;
  /** How many children have each family app permission answered (yes or no). */
  answered: Record<(typeof FAMILY_APP_PURPOSES)[number], number>;
};

/** Exact match only: trimmed, lower case. Never a partial or "close" match. */
export function emailKey(email: string | null | undefined): string | null {
  const e = String(email ?? "").trim().toLowerCase();
  return e.includes("@") ? e : null;
}

function nameOf(c: FamilyCheckChild): string {
  return c.preferred_name?.trim() ? `${c.full_name} (${c.preferred_name.trim()})` : c.full_name;
}

/** The same matching rule as pickup: linked contact, same shared person, or the same name. */
function restrictionMatchesContact(r: RestrictionRow, c: FamilyCheckContact): boolean {
  return r.child_id === c.child_id && (r.contact_id === c.id || (r.person_id !== null && r.person_id === c.person_id) || (normName(r.person_name) !== "" && normName(r.person_name) === normName(c.full_name)));
}

export function familyAccessCheck(input: FamilyCheckInput): { rows: FamilyCheckRow[]; summary: FamilyCheckSummary } {
  const roomName = new Map(input.rooms.map((r) => [r.id, r.name]));
  const personEmail = new Map(input.people.map((p) => [p.id, emailKey(p.email)]));
  const listByPayer = new Map<string, Set<string>>();
  for (const b of input.billPayerEmails) {
    const k = emailKey(b.email);
    if (!k) continue;
    const set = listByPayer.get(b.bill_payer_id) ?? new Set<string>();
    set.add(k);
    listByPayer.set(b.bill_payer_id, set);
  }
  const current = currentPermissions(input.events);

  const rows: FamilyCheckRow[] = input.children.map((child) => {
    const contacts = input.contacts.filter((c) => c.child_id === child.id);
    const restrictions = input.restrictions.filter((r) => r.child_id === child.id && !r.archived_at);
    const live = restrictions.filter((r) => restrictionActive(r, input.today));
    const issues: FamilyCheckIssue[] = [];

    // Guardians: marked parent/guardian, not marked "no access", and not
    // covered by a current restriction on information (or one not answered yet).
    const guardians = contacts.filter((c) => c.is_parent_guardian && !c.forbidden_access && !live.some((r) => informationAnswer(r) !== "no" && restrictionMatchesContact(r, c)));
    if (guardians.length === 0) issues.push({ kind: "no_guardian" });
    const noEmail = guardians.filter((g) => !emailKey(g.email)).map((g) => g.full_name);
    if (noEmail.length) issues.push({ kind: "guardian_no_email", names: noEmail });

    // Restrictions still waiting on the information question.
    const unanswered = restrictions.filter((r) => r.covers_information !== undefined && informationAnswer(r) === "unanswered").map((r) => r.person_name);
    if (unanswered.length) issues.push({ kind: "information_unanswered", names: unanswered });

    // Old "no access" ticks with no restriction record behind them.
    const legacy = contacts.filter((c) => c.forbidden_access && !restrictions.some((r) => limitsCollection(r.kind) && restrictionMatchesContact(r, c)));
    if (legacy.length) issues.push({ kind: "legacy_no_access", names: legacy.map((c) => c.full_name) });

    // A restricted person whose email is exactly one on this family's email
    // list. Covers: information restrictions (yes or not answered) and old
    // "no access" ticks. A "no" answer means collection only.
    const familyList = new Set<string>();
    if (child.bill_payer_id) listByPayer.get(child.bill_payer_id)?.forEach((e) => familyList.add(e));
    const own = emailKey(child.primary_contact_email);
    if (own) familyList.add(own);
    const flagged = new Set<string>();
    if (familyList.size) {
      for (const r of restrictions.filter((x) => informationAnswer(x) !== "no")) {
        const emails = new Set<string>();
        const linked = contacts.filter((c) => restrictionMatchesContact(r, c));
        linked.forEach((c) => {
          const k = emailKey(c.email);
          if (k) emails.add(k);
        });
        if (r.person_id) {
          const k = personEmail.get(r.person_id);
          if (k) emails.add(k);
        }
        if (Array.from(emails).some((e) => familyList.has(e))) flagged.add(r.person_name);
      }
      for (const c of legacy) {
        const k = emailKey(c.email);
        if (k && familyList.has(k)) flagged.add(c.full_name);
      }
    }
    if (flagged.size) issues.push({ kind: "restricted_on_email_list", names: Array.from(flagged) });

    const permissions = Object.fromEntries(FAMILY_APP_PURPOSES.map((p) => [p, current.get(`${child.id}|${p}`)?.decision ?? "not_recorded"])) as FamilyCheckRow["permissions"];
    return {
      id: child.id,
      name: nameOf(child),
      room: child.room_id ? roomName.get(child.room_id) ?? null : null,
      guardians: guardians.map((g) => ({ name: g.full_name, relationship: g.relationship, hasEmail: Boolean(emailKey(g.email)) })),
      permissions,
      issues,
    };
  });

  // Needing attention first, then by name.
  rows.sort((a, b) => Number(b.issues.length > 0) - Number(a.issues.length > 0) || a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" }));

  const has = (r: FamilyCheckRow, k: FamilyCheckIssue["kind"]) => r.issues.some((i) => i.kind === k);
  const summary: FamilyCheckSummary = {
    total: rows.length,
    ready: rows.filter((r) => r.issues.length === 0).length,
    noGuardian: rows.filter((r) => has(r, "no_guardian")).length,
    guardianNoEmail: rows.filter((r) => has(r, "guardian_no_email")).length,
    informationToAnswer: rows.filter((r) => has(r, "information_unanswered") || has(r, "legacy_no_access")).length,
    onEmailList: rows.filter((r) => has(r, "restricted_on_email_list")).length,
    answered: Object.fromEntries(FAMILY_APP_PURPOSES.map((p) => [p, rows.filter((r) => r.permissions[p] !== "not_recorded").length])) as FamilyCheckSummary["answered"],
  };
  return { rows, summary };
}

/** Plain words for one issue, and where on the record to fix it. */
export function issueText(i: FamilyCheckIssue): { text: string; section: "contacts" | "restrictions" } {
  const list = (names: string[]) => names.join(", ");
  switch (i.kind) {
    case "no_guardian":
      return { text: "No parent or guardian marked", section: "contacts" };
    case "guardian_no_email":
      return { text: `No email for ${list(i.names)}`, section: "contacts" };
    case "information_unanswered":
      return { text: `Restriction for ${list(i.names)}: does it cover information and photos?`, section: "restrictions" };
    case "legacy_no_access":
      return { text: `${list(i.names)} marked “no access” with no restriction recorded`, section: "restrictions" };
    case "restricted_on_email_list":
      return { text: `${list(i.names)} is restricted but their email is on this family's email list`, section: "restrictions" };
  }
}
