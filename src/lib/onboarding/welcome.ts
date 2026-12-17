// Family onboarding emails (0141): the "Welcome to Beach Kids" email for a
// newly confirmed enrolment. One email per family account; each recipient gets
// their own copy showing only their children, with fees only for billing
// recipients. Pure and client-safe: the prepare screen, its preview and the
// server all use these, so what's previewed is what's saved.
import type { Block, Design, WelcomeCard, WelcomeFeeChild, WelcomeFill, WelcomeTeacherGroup } from "@/lib/email-design/model";

export type OnboardingStep = "after_first_visit" | "enrolment_confirmed" | "two_days_before" | "end_first_week" | "four_week_review";
export const STEP_LABEL: Record<OnboardingStep, string> = {
  after_first_visit: "After the first visit",
  enrolment_confirmed: "Welcome (enrolment confirmed)",
  two_days_before: "Two days before starting",
  end_first_week: "End of the first week",
  four_week_review: "Four-week settling-in review",
};
/** Only the welcome email is built so far. */
export const BUILT_STEPS: OnboardingStep[] = ["enrolment_confirmed"];
/** A child starting this many days ago or later counts as a new enrolment (decided 17 Dec 2026). */
export const NEW_ENROLMENT_DAYS = 14;

/** "Olivia", "Olivia and Archie", "Olivia, Archie and Sophie". */
export function listNames(names: string[]): string {
  const n = names.map((x) => x.trim()).filter(Boolean);
  if (n.length <= 1) return n.join("");
  return `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}
export function firstName(fullName: string, preferred?: string | null): string {
  const p = (preferred ?? "").trim();
  if (p) return p;
  return fullName.replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/)[0] ?? "";
}

const DAY = 86400000;
export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return addDays(iso, -back);
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function longDate(iso: string, withYear = true): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${withYear ? ` ${d.getUTCFullYear()}` : ""}`;
}
export function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
/** "8:30am", "3pm". */
export function clock(t: string | null): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  const mins = m[2];
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${mins === "00" ? "" : `:${mins}`}${suffix}`;
}
export const money = (n: number) => `$${n.toFixed(2)}`;
const hours = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")} ${n === 1 ? "hour" : "hours"}`;

// ---------------------------------------------------------------------------
// Children
// ---------------------------------------------------------------------------

export type FamilyChild = {
  id: string;
  fullName: string;
  preferredName: string | null;
  status: "active" | "left" | string;
  startDate: string | null;
  roomId: string | null;
  /** An active (not cancelled) welcome email this child is already in. */
  welcome: { id: string; status: string } | null;
};

/** Ticked when preparing: current, starting from 14 days ago onwards, with no welcome email yet. */
export function preselected(c: FamilyChild, today: string): boolean {
  return c.status === "active" && Boolean(c.startDate && c.startDate >= addDays(today, -NEW_ENROLMENT_DAYS)) && !c.welcome;
}
export function childNote(c: FamilyChild, today: string): string | null {
  if (c.welcome) return `Already in a welcome email (${c.welcome.status})`;
  if (c.status !== "active") return "Former enrolment";
  if (!c.startDate) return "No start date recorded";
  if (c.startDate < addDays(today, -NEW_ENROLMENT_DAYS)) return `Started ${shortDate(c.startDate)}`;
  return null;
}

// ---------------------------------------------------------------------------
// Recipients
// ---------------------------------------------------------------------------

export type ContactIn = {
  childId: string;
  fullName: string;
  email: string | null;
  isParentGuardian: boolean;
  forbiddenAccess: boolean;
  /** An access restriction on file for this person that covers information about the child. */
  restricted: boolean;
};
export type Recipient = {
  key: string;
  name: string;
  email: string;
  /** Selected children this person may receive information about. */
  childIds: string[];
  billing: boolean;
  /** Ticked when preparing. */
  suggested: boolean;
  /** Why this person can't receive the email (then they're not offered). */
  blocked: string | null;
};

const emailOk = (e: string | null | undefined) => Boolean(e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()));

/**
 * Everyone who could receive the email, once each (by email address):
 * parents and guardians of the selected children, and the bill payer.
 * Someone not allowed access, or with a restriction covering information,
 * gets nothing about that child; with no children left they're blocked.
 */
export function recipientOptions(input: { selected: string[]; contacts: ContactIn[]; billPayer: { name: string; email: string | null } | null }): Recipient[] {
  const sel = new Set(input.selected);
  const by = new Map<string, Recipient & { refused: Set<string> }>();
  const get = (name: string, email: string) => {
    const key = email.trim().toLowerCase();
    let r = by.get(key);
    if (!r) { r = { key, name: name.trim(), email: email.trim(), childIds: [], billing: false, suggested: false, blocked: null, refused: new Set() }; by.set(key, r); }
    return r;
  };
  for (const c of input.contacts) {
    if (!sel.has(c.childId) || !emailOk(c.email)) continue;
    const r = get(c.fullName, c.email!);
    if (c.forbiddenAccess || c.restricted) { r.refused.add(c.childId); continue; }
    if (c.isParentGuardian) { if (!r.childIds.includes(c.childId)) r.childIds.push(c.childId); r.suggested = true; }
  }
  if (input.billPayer && emailOk(input.billPayer.email)) {
    const r = get(input.billPayer.name, input.billPayer.email!);
    r.billing = true;
    r.suggested = true;
    for (const id of input.selected) if (!r.childIds.includes(id) && !r.refused.has(id)) r.childIds.push(id);
  }
  const out: Recipient[] = [];
  for (const r of Array.from(by.values())) {
    r.childIds = r.childIds.filter((id) => !r.refused.has(id));
    const blocked = r.childIds.length === 0 ? (r.refused.size ? "Access restriction on file" : "Not a parent or guardian of the children chosen") : null;
    out.push({ key: r.key, name: r.name, email: r.email, childIds: input.selected.filter((id) => r.childIds.includes(id)), billing: r.billing, suggested: r.suggested && !blocked, blocked });
  }
  return out.sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)) || Number(b.billing) - Number(a.billing) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Cards, teachers and fees
// ---------------------------------------------------------------------------

export const ROOM_HEX: Record<string, { color: string; tint: string }> = {
  kelp: { color: "#3f8f5c", tint: "#dfeee3" },
  green: { color: "#3f8f5c", tint: "#dfeee3" },
  blue: { color: "#3e7bc4", tint: "#d2e3f6" },
  pink: { color: "#d71950", tint: "#fbd6e0" },
  orange: { color: "#f39a32", tint: "#fce3c4" },
};
const NO_ROOM = { color: "#62527e", tint: "#f3f0f8" };
export const roomHex = (color: string | null | undefined) => ROOM_HEX[color ?? ""] ?? NO_ROOM;

export type Room = { id: string; name: string; color: string | null };
export type Teacher = { roomId: string; name: string; role: string; photo: string | null };
export type Booking = { times: Record<"mon" | "tue" | "wed" | "thu" | "fri", { start: string | null; end: string | null }>; tbc: boolean } | null;

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri"] as const;
const DAY_NAMES: Record<(typeof DAY_KEYS)[number], string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday" };

export function bookedDays(b: Booking): Array<{ day: string; times: string }> {
  if (!b) return [];
  const out: Array<{ day: string; times: string }> = [];
  for (const k of DAY_KEYS) {
    const s = clock(b.times[k].start);
    const e = clock(b.times[k].end);
    if (s && e) out.push({ day: DAY_NAMES[k], times: `${s} to ${e}` });
  }
  return out;
}

export type ChildDetails = {
  id: string;
  name: string;
  startDate: string | null;
  room: Room | null;
  /** Booking in effect on the start date. */
  booking: Booking;
  /** A link the email can show, only when "Images shared with our whānau" is granted. */
  photo: string | null;
  fee: ChildFee;
};

export function cardFor(c: ChildDetails, settling: string[]): WelcomeCard {
  const hex = roomHex(c.room?.color);
  return { name: c.name, photo: c.photo, room: c.room?.name ?? null, color: hex.color, tint: hex.tint, start: c.startDate ? longDate(c.startDate) : "To be confirmed", days: bookedDays(c.booking), settling: settling.map((s) => s.trim()).filter(Boolean) };
}

/** One group per room; siblings in the same room share it. */
export function teacherGroups(children: ChildDetails[], teachers: Teacher[]): WelcomeTeacherGroup[] {
  const order: string[] = [];
  const kids = new Map<string, string[]>();
  for (const c of children) {
    if (!c.room) continue;
    if (!kids.has(c.room.id)) { kids.set(c.room.id, []); order.push(c.room.id); }
    kids.get(c.room.id)!.push(c.name);
  }
  return order.map((roomId) => {
    const room = children.find((c) => c.room?.id === roomId)!.room!;
    const hex = roomHex(room.color);
    return { room: room.name, color: hex.color, tint: hex.tint, children: listNames(kids.get(roomId)!), teachers: teachers.filter((t) => t.roomId === roomId).map((t) => ({ name: t.name, role: t.role, photo: t.photo })) };
  });
}

/** What the fee calculation said for one child's usual week from their start date. */
export type ChildFee = {
  /** Why the figures can't be shown (fixed before approving, or fees switched off). */
  problems: string[];
  bookedHours: number;
  eceHours: number;
  eceApplies: boolean;
  chargeableHours: number;
  discount: number;
  discountLabel: string | null;
  winz: number;
  weekly: number | null;
  /** Weeks with the whole fee waived from the start (free settling), and the first chargeable Monday. */
  freeWeeks: string[];
  firstChargeable: string | null;
};

export function feeRows(f: ChildFee): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [{ label: "Booked hours a week", value: hours(f.bookedHours) }];
  // Never a figure that might be wrong: only the booked hours until the fee information is complete.
  if (f.problems.length || f.weekly === null) return [...rows, { label: "Weekly fee", value: "To be confirmed" }];
  if (f.eceApplies && f.eceHours > 0) rows.push({ label: "20 Hours ECE", value: hours(f.eceHours) });
  rows.push({ label: "Chargeable hours", value: hours(f.chargeableHours) });
  if (f.discount > 0) rows.push({ label: f.discountLabel ?? "Discount", value: `−${money(f.discount)}` });
  if (f.winz > 0) rows.push({ label: "Work and Income subsidy", value: `−${money(f.winz)}` });
  if (f.freeWeeks.length) rows.push({ label: f.freeWeeks.length === 1 ? "Free settling week" : "Free settling weeks", value: f.freeWeeks.map((w) => `week of ${shortDate(w)}`).join(", ") });
  if (f.firstChargeable) rows.push({ label: "First chargeable week", value: `from ${longDate(f.firstChargeable, false)}` });
  rows.push({ label: "Weekly fee", value: f.weekly === null ? "—" : money(f.weekly) });
  return rows;
}

/** Combined family amount: one line per date the total changes, the last one ongoing. */
export function familyTotals(children: Array<{ name: string; fee: ChildFee; startDate: string | null }>): Array<{ label: string; value: string }> {
  // A total that leaves someone out would be wrong, so none until every child's fee is known.
  if (children.some((c) => c.fee.weekly === null || c.fee.problems.length)) return [];
  const starts = children.map((c) => ({ ...c, from: c.fee.firstChargeable ?? c.startDate })).filter((c) => c.from);
  const dates = Array.from(new Set(starts.map((c) => c.from!))).sort();
  if (!dates.length) return [];
  if (dates.length === 1) {
    const total = starts.reduce((t, c) => t + (c.fee.weekly ?? 0), 0);
    return [{ label: children.length > 1 ? "Family total each week" : "Each week", value: `${money(total)} a week` }];
  }
  return dates.map((d, i) => {
    const total = starts.filter((c) => c.from! <= d).reduce((t, c) => t + (c.fee.weekly ?? 0), 0);
    const next = dates[i + 1];
    return { label: next ? `${shortDate(d)} to ${shortDate(addDays(next, -1))}` : `From ${shortDate(d)} (ongoing)`, value: `${money(total)} a week` };
  });
}

export function feesFill(children: ChildDetails[], family: { reference: string | null; arrangement: string | null }): NonNullable<WelcomeFill["fees"]> {
  const kids: WelcomeFeeChild[] = children.map((c) => ({ name: c.name, rows: feeRows(c.fee) }));
  const totals = familyTotals(children);
  if (family.reference) totals.push({ label: "Payment reference", value: family.reference });
  if (family.arrangement) totals.push({ label: "Payment arrangement", value: family.arrangement });
  return { children: kids, totals, note: "Weekly fees are for a usual week from each start date, from your fee agreement. Closures and public holidays can change a week’s amount; your weekly invoice always shows the exact figure." };
}

// ---------------------------------------------------------------------------
// Sections and the finished design
// ---------------------------------------------------------------------------

export type Section = { id: string; label: string; blockIds: string[]; hasFees: boolean };

const plain = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();

/** Each heading after the greeting starts a section that runs to the next heading. */
export function sectionsOf(design: Design): Section[] {
  const headings = design.blocks.map((b, i) => ({ b, i })).filter(({ b }) => b.type === "heading");
  const out: Section[] = [];
  headings.slice(1).forEach(({ b, i }, n) => {
    const end = headings[n + 2]?.i ?? design.blocks.length;
    const blocks = design.blocks.slice(i, end);
    // The closing paragraph (last text with no heading of its own) stays.
    const ids = blocks.map((x) => x.id);
    out.push({ id: b.id, label: plain((b as Extract<Block, { type: "heading" }>).html) || "Section", blockIds: ids, hasFees: blocks.some((x) => x.type === "welcome" && x.part === "fees") });
  });
  return out;
}

export type WelcomeChoice = {
  children: ChildDetails[];
  recipient: Recipient;
  settling: Record<string, string[]>;
  sectionsOff: string[];
  includeFees: boolean;
  teachers: Teacher[];
  family: { reference: string | null; arrangement: string | null };
};

/** Tokens for one recipient's copy. */
export function welcomeValues(names: string[], greeting: string[], firstStart: string | null, centreName: string): Record<string, string> {
  const many = names.length > 1;
  return {
    welcome_names: listNames(names),
    greeting_names: listNames(greeting),
    your_child: many ? "your children" : "your child",
    child_children: many ? "children" : "child",
    is_are: many ? "are" : "is",
    starts_start: many ? "start" : "starts",
    first_start_date: firstStart ? longDate(firstStart, false) : "",
    centre_name: centreName,
  };
}

/**
 * One recipient's copy: only their children; fees only for a billing
 * recipient when fees are included; switched-off sections left out.
 */
export function welcomeDesignFor(template: Design, choice: WelcomeChoice): Design {
  const mine = choice.children.filter((c) => choice.recipient.childIds.includes(c.id));
  const showFees = choice.includeFees && choice.recipient.billing;
  const sections = sectionsOf(template);
  const off = new Set(choice.sectionsOff);
  const drop = new Set<string>();
  for (const s of sections) if (off.has(s.id)) s.blockIds.forEach((id) => drop.add(id));
  const blocks: Block[] = [];
  for (const b of template.blocks) {
    if (drop.has(b.id)) continue;
    if (b.type !== "welcome") { blocks.push(b); continue; }
    if (b.part === "cards") blocks.push({ ...b, fill: { cards: mine.map((c) => cardFor(c, choice.settling[c.id] ?? [])) } });
    else if (b.part === "teachers") blocks.push({ ...b, fill: { groups: teacherGroups(mine, choice.teachers) } });
    else if (showFees) blocks.push({ ...b, fill: { fees: feesFill(mine, choice.family) } });
  }
  return { ...template, blocks };
}

/** What stops the email being approved (listed on the prepare screen). */
export function welcomeProblems(input: { children: ChildDetails[]; recipients: Recipient[]; includeFees: boolean }): string[] {
  const out: string[] = [];
  if (!input.children.length) out.push("Choose at least one child.");
  if (!input.recipients.length) out.push("Choose at least one recipient with an email address.");
  for (const c of input.children) {
    if (!c.startDate) out.push(`${c.name}: no start date recorded.`);
    if (!c.room) out.push(`${c.name}: no room assigned.`);
    if (!c.booking) out.push(`${c.name}: no booking on the start date.`);
    else if (c.booking.tbc) out.push(`${c.name}: the booking is marked to be confirmed.`);
  }
  const billing = input.recipients.some((r) => r.billing);
  if (input.includeFees && billing) for (const c of input.children) for (const p of c.fee.problems) out.push(`${c.name} (fees): ${p}`);
  if (input.includeFees && !billing) out.push("Fees only go to the bill payer, who isn't chosen. Choose them, or switch fees off.");
  return Array.from(new Set(out));
}

/** A child's fee summary from the shared fee calculation (never a separate sum). */
export function childFeeFrom(input: {
  calc: {
    status: string; problems: string[]; eceApplies: boolean; eceStatus: string; bookedHours: number; fundedHours: number; chargedHours: number;
    siblingDiscount: number; agreementDiscount: number; winz: number; parentPays: number | null;
  } | null;
  agreementRecorded: boolean;
  startDate: string | null;
  /** Weeks (Mondays) with the whole fee waived. */
  fullWaiverWeeks: string[];
}): ChildFee {
  const c = input.calc;
  const problems: string[] = [];
  if (!input.agreementRecorded) problems.push("No fee agreement is recorded.");
  if (!c) problems.push("The fee can't be worked out without a booking.");
  else {
    if (c.status === "needs_checking") problems.push(...(c.problems.length ? c.problems : ["The fee needs checking."]));
    if (c.eceApplies && c.eceStatus === "not_verified") problems.push("20 Hours ECE isn't confirmed yet.");
    if (c.parentPays === null) problems.push("The weekly fee can't be worked out.");
  }
  const free: string[] = [];
  let first: string | null = null;
  if (input.startDate) {
    const waived = new Set(input.fullWaiverWeeks);
    let w = mondayOf(input.startDate);
    for (let i = 0; i < 12 && waived.has(w); i++) { free.push(w); w = addDays(w, 7); }
    if (free.length) first = w;
  }
  const discount = c ? Math.round((c.siblingDiscount + c.agreementDiscount) * 100) / 100 : 0;
  return {
    problems: Array.from(new Set(problems)),
    bookedHours: c?.bookedHours ?? 0,
    eceHours: c?.fundedHours ?? 0,
    eceApplies: Boolean(c?.eceApplies && c.eceStatus === "confirmed_allocation"),
    chargeableHours: c?.chargedHours ?? 0,
    discount,
    discountLabel: c ? (c.siblingDiscount > 0 && c.agreementDiscount > 0 ? "Discounts" : c.siblingDiscount > 0 ? "Sibling discount" : c.agreementDiscount > 0 ? "Discount" : null) : null,
    winz: c?.winz ?? 0,
    weekly: problems.length ? null : c?.parentPays ?? null,
    freeWeeks: free,
    firstChargeable: first,
  };
}
