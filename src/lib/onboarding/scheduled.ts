import "server-only";
// Scheduled family welcomes (0154): the copies a saved welcome makes for each
// adult on a given day, with every check a send now gets. Used to approve a
// schedule (on the delivery day), to change its time, and by the scheduler
// to check, at release, that each copy is still exactly what was approved.
// Never with a sign-in code: a code only goes in a welcome sent straight away.

import type { OnboardingEmailRow, WelcomePrepareData } from "@/lib/data/onboarding";
import { designProblems } from "@/lib/email-design/render";
import {
  copyFingerprint,
  effectiveSectionsOff,
  firstDayFor,
  firstName,
  listNames,
  recipientOptions,
  savedWelcomeCopy,
  sectionsOf,
  visitsFor,
  welcomeChecks,
  type ChildDetails,
  type Recipient,
  type WelcomeCopy,
} from "@/lib/onboarding/welcome";

type Ready = Extract<WelcomePrepareData, { state: "ready" }>;
export type BuiltCopy = { r: Recipient; copy: WelcomeCopy; fingerprint: string };
export type WelcomeBuild =
  | { ok: true; e: OnboardingEmailRow; chosen: ChildDetails[]; recipients: Recipient[]; copies: BuiltCopy[]; warnings: string[] }
  | { ok: false; reason: string };

/** Every adult's copy of the saved welcome, as it reads on `data.today`. */
export function buildWelcomeCopies(data: Ready, emailId: string, opts: { statuses?: string[] } = {}): WelcomeBuild {
  const e = data.emails.find((x) => x.id === emailId && x.step === "enrolment_confirmed");
  if (!e) return { ok: false, reason: "That welcome email couldn't be found." };
  if (!(opts.statuses ?? ["draft"]).includes(e.status)) return { ok: false, reason: "This welcome has already been sent or cancelled." };

  const chosen = e.childIds.map((id) => data.details[id]).filter(Boolean);
  const gone = e.childIds.filter((id) => data.children.find((c) => c.id === id)?.status !== "active");
  if (!chosen.length || chosen.length !== e.childIds.length || gone.length) return { ok: false, reason: "A child in this welcome is no longer a current enrolment on this family account." };

  const options = recipientOptions({ selected: e.childIds, contacts: data.contacts, billPayer: { name: data.family.name, email: data.family.email } });
  const recipients: Recipient[] = [];
  for (const saved of e.recipients) {
    const now = options.find((o) => o.key === saved.key && !o.blocked);
    if (!now) return { ok: false, reason: `${firstName(saved.name)} can no longer be sent this welcome (their contact details or access changed).` };
    // Which children an adult may hear about is decided now, from restrictions and access, not by who can collect.
    if ((saved.childIds ?? []).length && now.childIds.slice().sort().join() !== (saved.childIds ?? []).slice().sort().join()) {
      return { ok: false, reason: `Which children ${firstName(saved.name)} may hear about has changed.` };
    }
    recipients.push(now);
  }
  if (!recipients.length) return { ok: false, reason: "Nobody is chosen to receive this welcome." };
  // A welcome is for before the first day: arriving on or after it, its "before your first day" wording would be stale.
  const started = chosen.filter((c) => {
    const first = firstDayFor(c, (e.options.first ?? {})[c.id] ?? null);
    const day = first.iso ?? c.startDate;
    return Boolean(day && day <= data.today);
  });
  if (started.length) return { ok: false, reason: `${listNames(started.map((c) => firstName(c.name)))}'s first day is on or before ${data.today}, so this welcome would arrive too late. Choose an earlier time or update the wording.` };

  const sections = sectionsOf(data.template);
  const offSet = new Set(effectiveSectionsOff(e.sectionsOff, e.options.layout, sections));
  const copies = recipients.map((r) => {
    const copy = savedWelcomeCopy(data, e, r, chosen, data.teachers, null);
    return { r, copy, fingerprint: copyFingerprint(copy, r.email) };
  });
  const checks = welcomeChecks({
    today: data.today, children: chosen, recipients, includeFees: e.includeFees, visits: visitsFor(chosen.map((c) => c.id), e.visits, data.settling), first: e.options.first ?? {}, cardShow: e.options.cards ?? {},
    teachers: data.teachers, team: data.team, billing: data.billing, familyId: data.family.id,
    feesSectionOff: sections.some((s) => s.hasFees && offSet.has(s.id)), teachersSectionOff: sections.some((s) => s.hasTeachers && offSet.has(s.id)), signInSectionOff: sections.some((s) => s.hasSignIn && offSet.has(s.id)),
    pin: null,
    missing: Array.from(new Set(copies.flatMap((c) => c.copy.missing))),
  });
  const blocking = checks.filter((c) => c.blocking);
  if (blocking.length) return { ok: false, reason: blocking.slice(0, 3).map((c) => c.text).join(" ") };
  for (const c of copies) {
    const problems = designProblems(c.copy.design);
    if (problems.length) return { ok: false, reason: problems[0] };
  }
  return { ok: true, e, chosen, recipients, copies, warnings: checks.filter((c) => !c.blocking).map((c) => c.text) };
}

export const fingerprintsOf = (copies: BuiltCopy[]) => Object.fromEntries(copies.map((c) => [c.r.key.trim().toLowerCase(), c.fingerprint]));

/** Whose copy would read differently from what was approved: a plain reason, or null if every copy matches. */
export function changedSinceApproval(copies: BuiltCopy[], approved: Record<string, string>): string | null {
  const changed = copies.filter((c) => approved[c.r.key.trim().toLowerCase()] !== c.fingerprint).map((c) => firstName(c.r.name));
  const missing = Object.keys(approved).filter((k) => !copies.some((c) => c.r.key.trim().toLowerCase() === k)).length;
  if (!changed.length && !missing) return null;
  const who = changed.length ? `${listNames(changed)}'s ${changed.length === 1 ? "copy" : "copies"}` : "Who it goes to";
  return `${who} would now read differently from what was approved (a contact, booking, first day, visit, fee, room team or the handbook link changed). Review ${copies.length === 1 ? "the copy" : `the ${copies.length} copies`} and approve again.`;
}
