// Family onboarding emails (0141, 0142): the "Welcome to Beach Kids" email
// sent after a first visit once enrolment is confirmed. One email per family
// account; each recipient gets their own private copy showing only their
// children, with fees only for the bill payer and a sign-in code only in the
// copy of the one adult it belongs to. Pure and client-safe: the prepare
// screen, its preview and the server all build a copy with buildWelcomeCopy,
// so what's previewed is what's saved (and, later, what's sent).
import { contentFingerprint, type Block, type Design, type WelcomeCard, type WelcomeFeeChild, type WelcomeFill, type WelcomeTeacherGroup, type When } from "@/lib/email-design/model";
import { fillDesign } from "@/lib/email-design/render";
import { WELCOME_FOLDED } from "@/lib/email-design/presets";

export type OnboardingStep = "after_first_visit" | "enrolment_confirmed" | "two_days_before" | "end_first_week" | "four_week_review" | "settling_update";
export const STEP_LABEL: Record<OnboardingStep, string> = {
  after_first_visit: "After the first visit",
  enrolment_confirmed: "Welcome (enrolment confirmed)",
  two_days_before: "Two days before starting",
  end_first_week: "End of the first week",
  four_week_review: "Four-week settling-in review",
  settling_update: "Updated settling visits",
};
/** Only the welcome email is built so far. */
export const BUILT_STEPS: OnboardingStep[] = ["enrolment_confirmed", "settling_update"];
/** What an updated settling visits email shows on each card: the visits only (0147). */
export const UPDATE_CARD: CardShow = { visits: true, regular: false };
/** A child starting this many days ago or later counts as a new enrolment (decided 17 Dec 2026). */
export const NEW_ENROLMENT_DAYS = 14;

/** "Olivia", "Olivia and Archie", "Olivia, Archie and Sophie" (or "… or …"). */
export function listNames(names: string[], joiner: "and" | "or" = "and"): string {
  const n = names.map((x) => x.trim()).filter(Boolean);
  if (n.length <= 1) return n.join("");
  return `${n.slice(0, -1).join(", ")} ${joiner} ${n[n.length - 1]}`;
}
export function firstName(fullName: string, preferred?: string | null): string {
  const p = (preferred ?? "").trim();
  if (p) return p;
  return fullName.replace(/\s*\(.*?\)\s*/g, " ").trim().split(/\s+/)[0] ?? "";
}
/** "Olivia’s", "James’s", "Olivia and Archie’s". */
export const possessive = (names: string[]) => (names.length ? `${listNames(names)}’s` : "");

const DAY = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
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
/** "Thu 7 January 2027", as on the child cards. */
export function cardDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export const weekdayName = (iso: string) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
/** "8:30am", "3pm". */
export function clock(t: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  if (h > 23 || Number(m[2]) > 59) return null;
  const mins = m[2];
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${mins === "00" ? "" : `:${mins}`}${suffix}`;
}
/** "9:30am to 11am", or nothing unless both ends are known. */
export function timeRange(start: string | null | undefined, end: string | null | undefined): string {
  const s = clock(start);
  const e = clock(end);
  return s && e ? `${s} to ${e}` : "";
}
export const money = (n: number) => `$${n.toFixed(2)}`;
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));
const hours = (n: number) => `${num(n)} ${n === 1 ? "hour" : "hours"}`;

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

/** The one person a recipient address belongs to for these children, or null when it's shared, unlinked or ambiguous. */
export function codePersonFor(email: string, childIds: string[], contacts: ContactIn[]): string | null {
  const mine = contacts.filter((c) => childIds.includes(c.childId) && (c.email ?? "").trim().toLowerCase() === email.trim().toLowerCase());
  const people = new Set(mine.map((c) => c.personId ?? ""));
  if (!mine.length || people.size !== 1 || people.has("")) return null;
  if (mine.some((c) => c.forbiddenAccess || c.restricted)) return null;
  return mine[0].personId!;
}

export type ContactIn = {
  childId: string;
  /** The person behind this contact (whānau people), when linked: how a stored sign-in code is found (0145). */
  personId?: string | null;
  fullName: string;
  email: string | null;
  isParentGuardian: boolean;
  forbiddenAccess: boolean;
  /** An access restriction on file for this person that covers information about the child. */
  restricted: boolean;
  /** On this child's pick-up list. */
  canPickUp?: boolean;
  /** Pick-up or access has conditions noted on file. */
  conditionalAccess?: boolean;
  primaryCaregiver?: boolean;
};
export type Recipient = {
  key: string;
  name: string;
  email: string;
  /** Selected children this person may receive information about. */
  childIds: string[];
  billing: boolean;
  /** The one person ticked when preparing (one welcome per family by default). */
  suggested: boolean;
  /** Why this person can't receive the email (then they're not offered). */
  blocked: string | null;
  /** Listed as a parent or guardian of at least one chosen child. */
  guardian: boolean;
  /** Chosen children they're on the pick-up list for (matched by email address only). */
  collect: string[];
  /** Why a personal sign-in code can't go in this person's copy (null = it can). */
  pinBlocked: string | null;
};

const emailOk = (e: string | null | undefined) => Boolean(e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()));
const nameKey = (n: string) => n.replace(/\s*\(.*?\)\s*/g, " ").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Everyone who could receive the email, once each (by email address):
 * parents and guardians of the selected children, and the bill payer.
 * Someone not allowed access, or with a restriction covering information,
 * gets nothing about that child; with no children left they're blocked.
 * Only one person is ticked to begin with: the bill payer when they have an
 * email address, otherwise the main parent or guardian. Being the bill payer
 * or an emergency contact never makes someone a guardian or a collector:
 * the pick-up list (matched by email address) decides that.
 */
export function recipientOptions(input: { selected: string[]; contacts: ContactIn[]; billPayer: { name: string; email: string | null } | null }): Recipient[] {
  const sel = new Set(input.selected);
  type Acc = Recipient & { refused: Set<string>; names: Map<string, string>; conditional: boolean; primaryCaregiver: boolean };
  const by = new Map<string, Acc>();
  const get = (name: string, email: string) => {
    const key = email.trim().toLowerCase();
    let r = by.get(key);
    if (!r) {
      r = { key, name: name.trim(), email: email.trim(), childIds: [], billing: false, suggested: false, blocked: null, guardian: false, collect: [], pinBlocked: null, refused: new Set(), names: new Map(), conditional: false, primaryCaregiver: false };
      by.set(key, r);
    }
    if (!r.names.has(nameKey(name))) r.names.set(nameKey(name), name.replace(/\s*\(.*?\)\s*/g, " ").trim());
    return r;
  };
  for (const c of input.contacts) {
    if (!sel.has(c.childId) || !emailOk(c.email)) continue;
    const r = get(c.fullName, c.email!);
    if (c.forbiddenAccess || c.restricted) { r.refused.add(c.childId); continue; }
    if (c.conditionalAccess) r.conditional = true;
    if (c.canPickUp && !r.collect.includes(c.childId)) r.collect.push(c.childId);
    if (c.isParentGuardian) {
      if (!r.childIds.includes(c.childId)) r.childIds.push(c.childId);
      r.guardian = true;
      if (c.primaryCaregiver) r.primaryCaregiver = true;
    }
  }
  if (input.billPayer && emailOk(input.billPayer.email)) {
    // The name on their contact record (a person) is kept over the account's name when both exist.
    const r = get(input.billPayer.name, input.billPayer.email!);
    r.billing = true;
    for (const id of input.selected) if (!r.childIds.includes(id) && !r.refused.has(id)) r.childIds.push(id);
  }
  const out: Array<Recipient & { primaryCaregiver: boolean }> = [];
  for (const r of Array.from(by.values())) {
    r.childIds = r.childIds.filter((id) => !r.refused.has(id));
    r.collect = r.collect.filter((id) => !r.refused.has(id) && r.childIds.includes(id));
    const blocked = r.childIds.length === 0 ? (r.refused.size ? "Access restriction on file" : "Not a parent or guardian of the children chosen") : null;
    const pinBlocked = blocked
      ? blocked
      : r.refused.size
        ? "An access restriction is on file for this person."
        : r.names.size > 1
          ? `This email address is on file under more than one name (${listNames(Array.from(r.names.values()))}), so it isn't private to one adult.`
          : r.conditional
            ? "Conditions are noted against this person's pick-up or access."
            : r.collect.length === 0
              ? "They aren't on the pick-up list for these children (matched by email address)."
              : null;
    out.push({
      key: r.key, name: r.name, email: r.email, childIds: input.selected.filter((id) => r.childIds.includes(id)), billing: r.billing, suggested: false, blocked,
      guardian: r.guardian, collect: input.selected.filter((id) => r.collect.includes(id)), pinBlocked, primaryCaregiver: r.primaryCaregiver,
    });
  }
  out.sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)) || Number(b.billing) - Number(a.billing) || Number(b.primaryCaregiver) - Number(a.primaryCaregiver) || a.name.localeCompare(b.name));
  const open = out.filter((r) => !r.blocked);
  const primary = open.find((r) => r.billing) ?? open.find((r) => r.guardian) ?? null;
  return out.map(({ primaryCaregiver: _pc, ...r }) => ({ ...r, suggested: r.key === primary?.key }));
}

/** "1 email" or "3 separate private copies": said before anything is approved. */
export function copiesLabel(n: number): string {
  return n <= 1 ? "One email, to one person." : `${n} separate private copies, one each. Nobody is copied in on anyone else's.`;
}

// ---------------------------------------------------------------------------
// Visits and the first day
// ---------------------------------------------------------------------------

/** A settling visit typed in when preparing (none are stored anywhere else yet). */
export type Visit = { date: string; start: string | null; end: string | null; /** A line typed before visits had dates of their own. */ text?: string; /** A note for the family (Settling-in Plan, 0146). */ note?: string };
/** What each child's card shows (each can be switched off on its own). */
export type CardShow = { visits: boolean; regular: boolean };
export const SHOW_ALL: CardShow = { visits: true, regular: true };
/** A child's visits from their Settling-in Plan (0146), and whether they're free. */
export type ChildSettling = { free: boolean; visits: Visit[]; fromPlan: boolean };
/** The first day at the centre, confirmed by a manager when the start date isn't a booked day. */
export type FirstDay = { date: string; start: string | null; end: string | null; /** The start date it was confirmed against (a changed start date asks again). */ forStart: string | null };
export type DraftOptions = { layout?: number; bottles?: boolean; /** false: leave out the "Come back for a play" line (both wordings). */ play?: boolean; first?: Record<string, FirstDay>; cards?: Record<string, CardShow> };

const hm = (v: unknown) => (typeof v === "string" && clock(v) ? v.slice(0, 5).padStart(5, "0") : null);
export function normVisit(v: unknown): Visit | null {
  if (typeof v === "string") return v.trim() ? { date: "", start: null, end: null, text: v.trim().slice(0, 120) } : null;
  const o = v as any;
  if (!o || typeof o !== "object") return null;
  if (typeof o.date === "string" && ISO.test(o.date)) return { date: o.date, start: hm(o.start), end: hm(o.end), ...(typeof o.note === "string" && o.note.trim() ? { note: o.note.trim().slice(0, 300) } : {}) };
  if (typeof o.text === "string" && o.text.trim()) return { date: "", start: null, end: null, text: o.text.trim().slice(0, 120) };
  return null;
}
export function normVisits(v: unknown): Visit[] {
  // Up to a whole term of visits: never quietly cut short (the plan itself allows 150).
  return (Array.isArray(v) ? v : []).map(normVisit).filter((x): x is Visit => Boolean(x)).slice(0, 150);
}
export function normFirst(v: unknown): FirstDay | null {
  const o = v as any;
  if (!o || typeof o !== "object" || typeof o.date !== "string" || !ISO.test(o.date)) return null;
  return { date: o.date, start: hm(o.start), end: hm(o.end), forStart: typeof o.forStart === "string" && ISO.test(o.forStart) ? o.forStart : null };
}
export function normOptions(v: unknown): DraftOptions {
  const o = (v && typeof v === "object" ? v : {}) as any;
  const first: Record<string, FirstDay> = {};
  if (o.first && typeof o.first === "object") for (const [k, x] of Object.entries(o.first)) { const f = normFirst(x); if (f) first[k] = f; }
  const cards: Record<string, CardShow> = {};
  if (o.cards && typeof o.cards === "object") for (const [k, x] of Object.entries(o.cards as Record<string, any>)) if (x && typeof x === "object") cards[k] = { visits: x.visits !== false, regular: x.regular !== false };
  return { ...(typeof o.layout === "number" ? { layout: o.layout } : {}), ...(typeof o.bottles === "boolean" ? { bottles: o.bottles } : {}), ...(o.play === false ? { play: false } : {}), ...(Object.keys(first).length ? { first } : {}), ...(Object.keys(cards).length ? { cards } : {}) };
}

/** Visits still to come (NZ date), soonest first; undated older lines stay as typed. */
export function upcomingVisits(visits: Visit[], today: string): Visit[] {
  return visits.filter((v) => v.text || v.date >= today).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || (a.start ?? "").localeCompare(b.start ?? ""));
}
export const pastVisits = (visits: Visit[], today: string) => visits.filter((v) => !v.text && v.date < today);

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
/** An active staff member with a room. Only those ticked "show in family emails" can appear. */
export type Teacher = { id: string; roomId: string; name: string; photo: string | null; hasPhoto: boolean; shown: boolean };
/** The people chosen for each room, in order, by staff id (0142). A room with none chosen shows everyone ticked, by name. */
export type RoomTeam = Record<string, string[]>;
export type Booking = { times: Record<"mon" | "tue" | "wed" | "thu" | "fri", { start: string | null; end: string | null }>; tbc: boolean } | null;

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri"] as const;
type DayKey = (typeof DAY_KEYS)[number];
const DAY_NAMES: Record<DayKey, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday" };
const dayKey = (iso: string): DayKey | null => DAY_KEYS[new Date(`${iso}T00:00:00Z`).getUTCDay() - 1] ?? null;

export function bookedDays(b: Booking): Array<{ day: string; times: string; key: DayKey }> {
  if (!b) return [];
  const out: Array<{ day: string; times: string; key: DayKey }> = [];
  for (const k of DAY_KEYS) {
    const t = timeRange(b.times[k].start, b.times[k].end);
    if (t) out.push({ day: DAY_NAMES[k], times: t, key: k });
  }
  return out;
}

export type ChildDetails = {
  id: string;
  name: string;
  startDate: string | null;
  room: Room | null;
  /** Booking in effect on the start date (not today's). */
  booking: Booking;
  /** A link the email can show, only when "Images shared with our whānau" is granted. */
  photo: string | null;
  fee: ChildFee;
};

export type FirstDayInfo = {
  /** What the card shows. */
  first: { date: string; times: string } | null;
  iso: string | null;
  /** The start date isn't one of the booked days and nobody has confirmed the first day yet. */
  mismatch: boolean;
  /** The next booked day on or after the start date (offered, never assumed). */
  suggestion: { date: string; start: string | null; end: string | null } | null;
  confirmed: boolean;
};

/**
 * A child's first day at the centre. Normally the start date with that
 * day's booked hours. When the start date isn't a booked day (starts Tuesday,
 * booked Monday and Thursday) nothing is invented: it's flagged until a
 * manager confirms the first attendance or a one-off session.
 */
export function firstDayFor(c: ChildDetails, confirmed?: FirstDay | null): FirstDayInfo {
  if (!c.startDate) return { first: null, iso: null, mismatch: false, suggestion: null, confirmed: false };
  if (confirmed && confirmed.forStart === c.startDate && ISO.test(confirmed.date))
    return { first: { date: cardDate(confirmed.date), times: timeRange(confirmed.start, confirmed.end) }, iso: confirmed.date, mismatch: false, suggestion: null, confirmed: true };
  const days = bookedDays(c.booking);
  const key = dayKey(c.startDate);
  const on = key ? days.find((d) => d.key === key) : undefined;
  if (on) return { first: { date: cardDate(c.startDate), times: on.times }, iso: c.startDate, mismatch: false, suggestion: null, confirmed: false };
  // No booking at all is reported on its own; there's nothing to compare the start date with.
  if (!days.length) return { first: { date: cardDate(c.startDate), times: "" }, iso: c.startDate, mismatch: false, suggestion: null, confirmed: false };
  let suggestion: FirstDayInfo["suggestion"] = null;
  for (let i = 1; i <= 7 && !suggestion; i++) {
    const d = addDays(c.startDate, i);
    const k = dayKey(d);
    if (k && days.some((x) => x.key === k)) suggestion = { date: d, start: c.booking!.times[k].start, end: c.booking!.times[k].end };
  }
  return { first: { date: cardDate(c.startDate), times: "" }, iso: c.startDate, mismatch: true, suggestion, confirmed: false };
}

export function cardFor(c: ChildDetails, visits: Visit[], first: FirstDay | null | undefined, today: string, show: CardShow = SHOW_ALL, free = true): WelcomeCard {
  const hex = roomHex(c.room?.color);
  const f = firstDayFor(c, first);
  const coming = show.visits ? upcomingVisits(visits, today) : [];
  // Grouped by week; a single week needs no heading. Lines typed before visits had dates stay as they were.
  const mondays = Array.from(new Set(coming.filter((v) => !v.text).map((v) => mondayOf(v.date)))).sort();
  const visitWeeks = [
    ...mondays.map((m, i) => ({
      label: mondays.length > 1 ? `Week ${i + 1} · from ${longDate(m, false)}` : "",
      visits: coming.filter((v) => !v.text && mondayOf(v.date) === m).map((v) => ({ date: cardDate(v.date), times: timeRange(v.start, v.end), ...(v.note ? { note: v.note } : {}) })),
    })),
    ...(coming.some((v) => v.text) ? [{ label: "", visits: coming.filter((v) => v.text).map((v) => ({ date: v.text!, times: "" })) }] : []),
  ];
  return {
    name: c.name, photo: c.photo, room: c.room?.name ?? null, color: hex.color, tint: hex.tint,
    start: show.regular ? (c.startDate ? longDate(c.startDate) : "To be confirmed") : "",
    days: show.regular ? bookedDays(c.booking).map((d) => ({ day: d.day, times: d.times })) : [],
    settling: [],
    visits: coming.map((v) => (v.text ? { date: v.text, times: "" } : { date: cardDate(v.date), times: timeRange(v.start, v.end) })),
    visitWeeks,
    // Unticked "free" changes wording only: nothing says they're free, and no charge is described or worked out here.
    ...(coming.length && free ? { visitsNote: "Settling visits are free of charge." } : {}),
    // Written the way a saved design keeps it (regular only when off, no first day then), so a rebuilt copy matches the one sent.
    ...(show.regular ? { first: f.first } : { regular: false as const }),
  };
}

/** Who's shown for a room, in order, and anyone chosen who can't be shown any more. */
export function teamFor(roomId: string, teachers: Teacher[], team: RoomTeam): { shown: Teacher[]; dropped: Array<{ id: string; name: string | null; reason: string }> } {
  const inRoom = teachers.filter((t) => t.roomId === roomId);
  const chosen = team[roomId];
  if (!chosen?.length) return { shown: inRoom.filter((t) => t.shown).sort((a, b) => a.name.localeCompare(b.name)), dropped: [] };
  const shown: Teacher[] = [];
  const dropped: Array<{ id: string; name: string | null; reason: string }> = [];
  for (const id of chosen) {
    const t = inRoom.find((x) => x.id === id);
    if (t?.shown) shown.push(t);
    else if (t) dropped.push({ id, name: t.name, reason: "isn't ticked to appear in family emails" });
    else dropped.push({ id, name: teachers.find((x) => x.id === id)?.name ?? null, reason: "is no longer active in this room" });
  }
  return { shown, dropped };
}

/** One group per room, in the children's order; siblings in the same room share it. */
export function teacherGroups(children: ChildDetails[], teachers: Teacher[], team: RoomTeam = {}): WelcomeTeacherGroup[] {
  const order: string[] = [];
  const kids = new Map<string, string[]>();
  for (const c of children) {
    if (!c.room) continue;
    if (!kids.has(c.room.id)) { kids.set(c.room.id, []); order.push(c.room.id); }
    kids.get(c.room.id)!.push(c.name);
  }
  return order
    .map((roomId) => {
      const room = children.find((c) => c.room?.id === roomId)!.room!;
      const hex = roomHex(room.color);
      return { room: room.name, color: hex.color, tint: hex.tint, children: listNames(kids.get(roomId)!), teachers: teamFor(roomId, teachers, team).shown.map((t) => ({ name: firstName(t.name), role: "", photo: t.photo })) };
    })
    .filter((g) => g.teachers.length);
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

/** The earlier row-by-row summary (kept for copies made before 0142). */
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

/** A child's line in the fee card: the usual weekly amount and how it's made up. Every figure is the fee calculation's own. */
export function feeChild(name: string, f: ChildFee): WelcomeFeeChild {
  // Never a figure that might be wrong: only the booked hours until the fee information is complete.
  if (f.problems.length || f.weekly === null) return { name, rows: [], amount: "To be confirmed", detail: [`${hours(f.bookedHours)} booked`] };
  const parts: string[] = [];
  if (f.eceApplies && f.eceHours > 0) parts.push(`${hours(f.bookedHours)} booked`, `${num(f.eceHours)} covered by 20 Hours ECE`, `${num(f.chargeableHours)} charged`);
  else if (f.chargeableHours === f.bookedHours) parts.push(`${hours(f.bookedHours)} booked and charged`);
  else parts.push(`${hours(f.bookedHours)} booked`, `${num(f.chargeableHours)} charged`);
  if (f.discount > 0) parts.push(`${money(f.discount)} ${f.discountLabel === "Sibling discount" ? "sibling discount" : f.discountLabel === "Discounts" ? "in discounts" : "discount"} included`);
  if (f.winz > 0) parts.push(`${money(f.winz)} Work and Income subsidy taken off`);
  const detail = [parts.join(" · ")];
  if (f.freeWeeks.length && f.firstChargeable)
    detail.push(`No charge for the ${f.freeWeeks.length === 1 ? `week of ${shortDate(f.freeWeeks[0])}` : `weeks of ${listNames(f.freeWeeks.map(shortDate))}`}. The first charged week starts ${longDate(f.firstChargeable, false)}.`);
  return { name, rows: [], amount: money(f.weekly), detail };
}

/** Combined family amount: one line for each date the usual weekly total changes. */
export function familyTotals(children: Array<{ name: string; fee: ChildFee; startDate: string | null }>): Array<{ label: string; value: string }> {
  // A total that leaves someone out would be wrong, so none until every child's fee is known.
  if (children.some((c) => c.fee.weekly === null || c.fee.problems.length)) return [];
  const starts = children.map((c) => ({ ...c, from: c.fee.firstChargeable ?? c.startDate })).filter((c) => c.from);
  if (starts.length !== children.length) return [];
  const dates = Array.from(new Set(starts.map((c) => c.from!))).sort();
  return dates.map((d) => ({ label: `From ${shortDate(d)}`, value: `${money(starts.filter((c) => c.from! <= d).reduce((t, c) => t + (c.fee.weekly ?? 0), 0))} a week` }));
}

/** True when booked days in the child's first week fall before their first day (a part first week). */
export function partFirstWeek(c: ChildDetails, firstIso: string | null): boolean {
  const from = firstIso ?? c.startDate;
  if (!from) return false;
  const k = dayKey(from);
  const at = k ? DAY_KEYS.indexOf(k) : 5;
  return bookedDays(c.booking).some((d) => DAY_KEYS.indexOf(d.key) < at);
}

export function feesFill(children: ChildDetails[], first: Record<string, FirstDay> = {}): NonNullable<WelcomeFill["fees"]> {
  const kids = children.map((c) => feeChild(c.name, c.fee));
  const totals = familyTotals(children);
  const known = children.every((c) => c.fee.weekly !== null && !c.fee.problems.length);
  const part = known ? children.filter((c) => !c.fee.freeWeeks.length && partFirstWeek(c, firstDayFor(c, first[c.id]).iso)) : [];
  // A usual full week is not the same as a first week that starts part-way through.
  const note = part.length
    ? `These are usual full weeks. ${possessive(part.map((c) => c.name))} ${part.length > 1 ? "first weeks start part-way through, so those first invoices" : "first week starts part-way through, so that first invoice"} will be for the days booked that week.`
    : "";
  return { children: kids, totals, note };
}

/** How the family pays, from their billing settings (never whether a payment has arrived). */
export type FamilyBilling = { reference: string | null; method: "bank_transfer" | "automatic_payment" | "card" | "other"; invoiceEmails: boolean; frequency: "weekly" | "fortnightly" | "monthly" | null };
export function billingWhen(b: FamilyBilling): When {
  if (b.invoiceEmails && b.method === "bank_transfer") return "bill_invoices";
  if (!b.invoiceEmails && b.method === "automatic_payment") return "bill_auto";
  return "bill_other";
}
/** "by card", "by automatic payment each fortnight": completes "You're set up to pay …". */
export function arrangementPhrase(b: FamilyBilling): string {
  const how = b.method === "card" ? "by card" : b.method === "automatic_payment" ? "by automatic payment" : b.method === "bank_transfer" ? "by bank transfer" : "as we’ve arranged with you";
  const often = b.frequency === "weekly" ? " each week" : b.frequency === "fortnightly" ? " each fortnight" : b.frequency === "monthly" ? " each month" : "";
  return b.method === "other" ? how : `${how}${often}`;
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

export type Section = {
  id: string;
  /** The heading, in each of its wordings (two sit together when it depends on the family). */
  labels: Array<{ when?: When; text: string }>;
  blockIds: string[];
  hasFees: boolean;
  hasSignIn: boolean;
  hasTeachers: boolean;
};

const plain = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();

/**
 * Each heading after the greeting starts a section that runs to the next
 * heading. Two headings in a row are two wordings of one section. A
 * paragraph or divider marked `keep` (the closing, the sign-off) ends the
 * section before it and is never part of one, so switching a section off
 * removes all of its contents and nothing else.
 */
export function sectionsOf(design: Design): Section[] {
  const out: Section[] = [];
  let current: Section | null = null;
  let seenHeading = false;
  let lastWasHeading = false;
  for (const b of design.blocks) {
    if (b.type === "heading") {
      if (!seenHeading) { seenHeading = true; lastWasHeading = false; continue; } // the greeting
      const label = { ...(b.when ? { when: b.when } : {}), text: plain(b.html) || "Section" };
      if (current && lastWasHeading) { current.labels.push(label); current.blockIds.push(b.id); }
      else { current = { id: b.id, labels: [label], blockIds: [b.id], hasFees: false, hasSignIn: false, hasTeachers: false }; out.push(current); }
      lastWasHeading = true;
      continue;
    }
    lastWasHeading = false;
    if ((b.type === "text" || b.type === "divider") && b.keep) { current = null; continue; }
    if (!current) continue;
    current.blockIds.push(b.id);
    if (b.type === "welcome" && b.part === "fees") current.hasFees = true;
    if (b.type === "welcome" && b.part === "teachers") current.hasTeachers = true;
    if (b.type === "text" && (b.when === "pin" || b.when === "no_pin")) current.hasSignIn = true;
  }
  return out;
}

/** A section's heading as this family would see it. */
export function sectionLabel(s: Section, conds: Set<When> | When[], values: Record<string, string> = {}): string {
  const set = conds instanceof Set ? conds : new Set(conds);
  const l = s.labels.find((x) => !x.when || set.has(x.when)) ?? s.labels[0];
  return l.text.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => values[k] ?? "").replace(/\s+/g, " ").trim() || "Section";
}

/**
 * Sections switched off, for the current template. A draft saved against
 * the first layout (before 0142) listed headings that have since been
 * folded together: a combined section stays off only if every part was.
 */
export function effectiveSectionsOff(off: string[], layout: number | undefined, sections: Section[]): string[] {
  const set = new Set(off);
  if ((layout ?? 1) >= 2) return sections.filter((s) => set.has(s.id)).map((s) => s.id);
  return sections.filter((s) => (WELCOME_FOLDED[s.id] ?? [s.id]).every((id) => set.has(id))).map((s) => s.id);
}

// ---------------------------------------------------------------------------
// One recipient's copy
// ---------------------------------------------------------------------------

/** A phone number families are given in the welcome, with who it reaches ("Amy", "Centre"). */
export type WelcomePhone = { label: string; number: string };
export type Centre = {
  name: string;
  /** The contact phone in Settings (also on invoices): used when no welcome numbers have been saved. */
  phone: string | null;
  email: string | null;
  address: string | null;
  /** Up to two numbers saved for welcome emails (0142), in order. */
  phones?: WelcomePhone[];
  /** The published whānau handbook's address; empty while none is published (the handbook section then shows its fallback). */
  handbookUrl?: string | null;
};
const PHONE = /^[0-9+() -]{6,20}$/;
/** Tidies the numbers typed for welcome emails: up to two, each a plain phone number with a short optional label. */
export function normWelcomePhones(list: unknown): WelcomePhone[] {
  return (Array.isArray(list) ? list : [])
    .map((p: any) => ({ label: String(p?.label ?? "").replace(/\s+/g, " ").trim().slice(0, 30), number: String(p?.number ?? "").replace(/\s+/g, " ").trim() }))
    .filter((p) => PHONE.test(p.number) && p.number.replace(/\D/g, "").length >= 6)
    .slice(0, 2);
}
/** The numbers a welcome shows: the saved ones, or the Settings contact phone on its own. */
export function welcomePhones(centre: Centre): WelcomePhone[] {
  const saved = normWelcomePhones(centre.phones ?? []);
  return saved.length ? saved : centre.phone ? [{ label: "", number: centre.phone }] : [];
}
export type WelcomeChoice = {
  today: string;
  /** The children chosen, in order. */
  children: ChildDetails[];
  recipient: Recipient;
  visits: Record<string, Visit[]>;
  first: Record<string, FirstDay>;
  /** Per child: show settling visits / regular days (both on unless switched off). */
  cardShow?: Record<string, CardShow>;
  /** Per child: settling visits are free (the default). */
  free?: Record<string, boolean>;
  sectionsOff: string[];
  includeFees: boolean;
  teachers: Teacher[];
  team: RoomTeam;
  billing: FamilyBilling;
  centre: Centre;
  /** An optional line typed by the manager. Never invented. */
  note: string;
  /** Include the bottles, milk and nappies line. */
  bottles: boolean;
  /** false: leave out the "Come back for a play" line, whichever wording would apply. */
  play?: boolean;
  /** Only for the one adult the code belongs to: `shown` is the four digits, or dots while it's hidden. Never stored. */
  pin: { shown: string } | null;
};

/** Rooms whose children usually bring bottles, milk or nappies: the line is ticked to begin with (it can be unticked). */
export const BOTTLES_ROOMS = ["tainui"];
export const bottlesSuggested = (children: ChildDetails[]) => children.some((c) => BOTTLES_ROOMS.includes((c.room?.name ?? "").trim().toLowerCase()));

export const PIN_HIDDEN = "••••";
export const pinOk = (code: string) => /^\d{4}$/.test(code);

/** Takes out whole sentences that rely on a detail that isn't on file (a payment reference), rather than leaving a gap. */
export function dropSentencesWith(html: string, token: string): string {
  const mark = `{{${token}}}`;
  if (!html.includes(mark)) return html;
  return html
    .replace(/<p>([\s\S]*?)<\/p>/g, (_m, inner: string) => {
      const kept = (inner.match(/[^.!?]+(?:[.!?]+(?:\s+|$)|$)/g) ?? [inner]).filter((s) => !s.includes(mark)).join("").trim();
      return kept ? `<p>${kept}</p>` : "";
    });
}

/** Takes out whole sentences matching a pattern (for example "free" when visits are charged). */
export function dropSentencesMatching(html: string, re: RegExp): string {
  return html.replace(/<p>([\s\S]*?)<\/p>/g, (_m, inner: string) => {
    const kept = (inner.match(/[^.!?]+(?:[.!?]+(?:\s+|$)|$)/g) ?? [inner]).filter((x) => !re.test(x.replace(/<[^>]+>/g, ""))).join("").trim();
    return kept ? `<p>${kept}</p>` : "";
  });
}

const phoneLink = (p: string) => p.replace(/[^\d+]/g, "");

/** In a line of details joined by middle dots ("Amy 021… · Centre 07…"), takes out the part that needs something not on file. */
export function dropDotPartsWith(html: string, token: string): string {
  const mark = `{{${token}}}`;
  if (!html.includes(mark)) return html;
  return html.replace(/<p>([\s\S]*?)<\/p>/g, (whole, inner: string) => {
    if (!inner.includes(mark)) return whole;
    const kept = inner.split(/(?:\s|&nbsp;|\u00a0)*·(?:\s|&nbsp;|\u00a0)*/).filter((part) => !part.includes(mark));
    return kept.join("").trim() ? `<p>${kept.join(" &nbsp;·&nbsp; ")}</p>` : "";
  });
}

export type WelcomeCopy = { design: Design; subject: string; previewText: string; values: Record<string, string>; conds: When[]; missing: string[]; sections: { off: string[]; auto: string[] } };

/**
 * One recipient's copy: only their children, greeting, room teams and (for
 * the bill payer, when fees are on) fee details. Sections that don't apply to
 * them are left out whole: fees for anyone else, "When you arrive" for
 * someone not on the pick-up list, teachers when nobody can be shown.
 */
export function buildWelcomeCopy(template: Design, subject: string, previewText: string, choice: WelcomeChoice): WelcomeCopy {
  const mine = choice.children.filter((c) => choice.recipient.childIds.includes(c.id));
  const names = mine.map((c) => c.name);
  const showOf = (id: string) => choice.cardShow?.[id] ?? SHOW_ALL;
  // Visits only count where they're shown; regular days (and so fees) only where those are shown.
  const visitsOf = (id: string) => (showOf(id).visits ? choice.visits[id] ?? [] : []);
  const regular = mine.filter((c) => showOf(c.id).regular);
  const showFees = choice.includeFees && choice.recipient.billing && regular.length > 0;
  const groups = teacherGroups(mine, choice.teachers, choice.team);
  const fees = showFees ? feesFill(regular, choice.first) : null;
  // A child whose visits are charged: the wording mustn't call them free.
  const paidVisits = mine.some((c) => choice.free?.[c.id] === false && upcomingVisits(visitsOf(c.id), choice.today).length > 0);
  const canCollect = choice.recipient.collect.some((id) => mine.some((c) => c.id === id));

  // The next visit to come, for the closing line.
  const coming = mine
    .flatMap((c) => upcomingVisits(visitsOf(c.id), choice.today).filter((v) => !v.text).map((v) => ({ v, name: c.name })))
    .sort((a, b) => a.v.date.localeCompare(b.v.date) || (a.v.start ?? "").localeCompare(b.v.start ?? ""));
  const anyVisit = mine.some((c) => upcomingVisits(visitsOf(c.id), choice.today).length > 0);
  const next = coming[0] ?? null;
  const nextNames = next ? coming.filter((x) => x.v.date === next.v.date).map((x) => x.name).filter((n, i, a) => a.indexOf(n) === i) : [];
  const soon = next ? next.v.date <= addDays(choice.today, 6) : false;

  const conds = new Set<When>();
  // The closing names a day, so it needs a dated visit; the invitation only needs any visit.
  const visitFor = (closing: boolean): When => ((closing ? next : anyVisit) ? "visit" : "no_visit");
  // A code only ever goes to someone on the pick-up list with nothing blocking it, whatever was asked for.
  const showPin = Boolean(choice.pin && canCollect && !choice.recipient.pinBlocked && !choice.recipient.blocked);
  conds.add(showPin ? "pin" : "no_pin");
  conds.add(groups.length > 1 ? "many_rooms" : "one_room");
  if (choice.bottles) conds.add("bottles");
  conds.add(fees && fees.totals.length > 1 ? "fees_steps" : "fees_one");
  conds.add(billingWhen(choice.billing));

  const sections = sectionsOf(template);
  const off = new Set(choice.sectionsOff);
  const auto: string[] = [];
  const drop = new Set<string>();
  for (const s of sections) {
    const gone = (s.hasFees && !showFees) || (s.hasSignIn && !canCollect) || (s.hasTeachers && !groups.length);
    if (gone) auto.push(s.id);
    if (gone || off.has(s.id)) s.blockIds.forEach((id) => drop.add(id));
  }

  const phones = welcomePhones(choice.centre);
  const phoneText = (p: WelcomePhone | undefined) => (p ? `${p.label ? `${p.label} ` : ""}${p.number}` : "");
  const blocks: Block[] = [];
  for (const b of template.blocks) {
    if (drop.has(b.id)) continue;
    // "Come back for a play" switched off for this family: neither wording.
    if (choice.play === false && (b.id === "wel-settling" || b.id === "wel-settling-none")) continue;
    if ("when" in b && b.when) {
      const closing = b.type === "text" && Boolean(b.keep);
      const ok = b.when === "visit" || b.when === "no_visit" ? b.when === visitFor(closing) : conds.has(b.when);
      if (!ok) continue;
    }
    // A chosen wording carries no condition any more: the copy is final.
    const { when: _w, ...rest } = b as Block & { when?: When };
    let nb = rest as Block;
    if (nb.type === "text" && !choice.billing.reference) nb = { ...nb, html: dropSentencesWith(nb.html, "payment_reference") };
    // Charged visits: the settling paragraphs lose any sentence saying the visits are free (each card says how they're charged).
    if (nb.type === "text" && paidVisits && (nb.id === "wel-settling" || nb.id === "wel-settling-none")) nb = { ...nb, html: dropSentencesMatching(nb.html, /\bfree\b/i) };
    if (nb.type === "text") for (const [i, token] of (["phone_1", "phone_2"] as const).entries()) if (!phones[i]) nb = { ...nb, html: dropDotPartsWith(nb.html, token) };
    if (nb.type === "text" && !nb.html.trim()) continue;
    if (nb.type === "welcome") {
      if (nb.part === "cards") nb = { ...nb, fill: { cards: mine.map((c) => cardFor(c, choice.visits[c.id] ?? [], choice.first[c.id], choice.today, showOf(c.id), choice.free?.[c.id] !== false)) } };
      else if (nb.part === "teachers") { if (!groups.length) continue; nb = { ...nb, fill: { groups } }; }
      else { if (!fees) continue; nb = { ...nb, fill: { fees } }; }
    }
    // Two dividers never sit together, and one never follows another section's removal straight into the next.
    if (nb.type === "divider" && blocks[blocks.length - 1]?.type === "divider") continue;
    blocks.push(nb);
  }
  conds.add(anyVisit ? "visit" : "no_visit");

  const many = names.length > 1;
  const starts = regular.map((c) => c.startDate).filter((d): d is string => Boolean(d)).sort();
  const values: Record<string, string> = {
    welcome_names: listNames(names),
    names_or: listNames(names, "or"),
    greeting_names: firstName(choice.recipient.name),
    your_child: many ? "your children" : "your child",
    child_children: many ? "children" : "child",
    is_are: many ? "are" : "is",
    starts_start: many ? "start" : "starts",
    first_start_date: starts[0] ? longDate(starts[0], false) : "",
    centre_name: choice.centre.name,
    // The first number also answers to the older names, so a template edited before two numbers existed still fills in.
    centre_phone: phones[0]?.number ?? "",
    centre_phone_link: phones[0] ? phoneLink(phones[0].number) : "",
    phone_1: phoneText(phones[0]),
    phone_1_link: phones[0] ? phoneLink(phones[0].number) : "",
    phone_2: phoneText(phones[1]),
    phone_2_link: phones[1] ? phoneLink(phones[1].number) : "",
    centre_email: choice.centre.email ?? "",
    centre_address: choice.centre.address ?? "",
    handbook_url: choice.centre.handbookUrl ?? "",
    personal_note: choice.note.replace(/\s+/g, " ").trim(),
    team_room: groups[0]?.room ?? "",
    pin_name: firstName(choice.recipient.name),
    pin_code: showPin ? choice.pin!.shown : "",
    payment_reference: choice.billing.reference ?? "",
    payment_arrangement: arrangementPhrase(choice.billing),
    next_visit_day: next ? (soon ? weekdayName(next.v.date) : longDate(next.v.date, false)) : "",
    next_visit_names: possessive(nextNames),
  };
  const filled = fillDesign({ ...template, blocks }, subject, previewText, values);
  return { design: filled.design, subject: filled.subject, previewText: filled.previewText, values, conds: Array.from(conds), missing: filled.missing, sections: { off: sections.filter((s) => off.has(s.id)).map((s) => s.id), auto } };
}

/** The copy without its photo links (a preview's are short-lived; a sent email's are its own copies). */
export function stripWelcomePhotos(design: Design): Design {
  return {
    ...design,
    blocks: design.blocks.map((b) => {
      if (b.type !== "welcome" || !b.fill) return b;
      return {
        ...b,
        fill: {
          ...b.fill,
          ...(b.fill.cards ? { cards: b.fill.cards.map((c) => ({ ...c, photo: null })) } : {}),
          ...(b.fill.groups ? { groups: b.fill.groups.map((g) => ({ ...g, teachers: g.teachers.map((t) => ({ ...t, photo: null })) })) } : {}),
        },
      };
    }),
  };
}

/**
 * A fingerprint of one person's copy: its words, figures and layout, without
 * photo links. The page sends the fingerprint of what was previewed (always
 * with any sign-in code hidden) and the server compares it with the copy it
 * rebuilds from the records, so what goes out is what was looked at.
 */
export function copyFingerprint(copy: Pick<WelcomeCopy, "design" | "subject" | "previewText">, email: string): string {
  return contentFingerprint({ subject: copy.subject, previewText: copy.previewText, design: stripWelcomePhotos(copy.design), recipients: [email] });
}

/** A saved welcome, as much of it as the wording needs. */
export type SavedWelcome = { sectionsOff: string[]; visits: Record<string, Visit[]>; includeFees: boolean; note: string; options: DraftOptions };
/** The template and centre details a copy is built from. */
export type WelcomeSource = { template: Design; subject: string; previewText: string; today: string; team: RoomTeam; billing: FamilyBilling; centre: Centre; /** Settling-in Plans (0146), by child (null before 0146). */ settling?: Record<string, ChildSettling> | null };

/** Each child's visits: their Settling-in Plan where they have one, otherwise what was typed into the draft before plans existed. */
export function visitsFor(childIds: string[], draft: Record<string, Visit[]>, settling: Record<string, ChildSettling> | null | undefined): Record<string, Visit[]> {
  const out: Record<string, Visit[]> = {};
  for (const id of childIds) {
    const plan = settling?.[id];
    const v = plan?.fromPlan ? plan.visits : draft[id] ?? [];
    if (v.length) out[id] = v;
  }
  return out;
}
export const freeFor = (settling: Record<string, ChildSettling> | null | undefined) => Object.fromEntries(Object.entries(settling ?? {}).map(([k, v]) => [k, v.free]));

/**
 * One person's copy of a SAVED welcome, from the records given. The send,
 * the test and the "try again" preview all build with this, so they read the
 * same. `shown` is the sign-in code as it should appear (dots, or the digits
 * for the one delivered email), or null for no code.
 */
export function savedWelcomeCopy(src: WelcomeSource, e: SavedWelcome, r: Recipient, children: ChildDetails[], teachers: Teacher[], shown: string | null): WelcomeCopy {
  return buildWelcomeCopy(src.template, src.subject, src.previewText, {
    today: src.today, children, recipient: r, visits: visitsFor(children.map((c) => c.id), e.visits, src.settling), first: e.options.first ?? {},
    cardShow: e.options.cards ?? {}, free: freeFor(src.settling),
    sectionsOff: effectiveSectionsOff(e.sectionsOff, e.options.layout, sectionsOf(src.template)), includeFees: e.includeFees,
    teachers, team: src.team, billing: src.billing, centre: src.centre, note: e.note, bottles: e.options.bottles ?? bottlesSuggested(children), play: e.options.play !== false,
    pin: shown ? { shown } : null,
  });
}

/** What a welcome's status means, in plain words. */
export const WELCOME_STATUS_LABEL: Record<string, string> = { draft: "Draft", approved: "Partly sent", scheduled: "Scheduled", sent: "Sent", cancelled: "Cancelled" };

// ---------------------------------------------------------------------------
// Check before sending
// ---------------------------------------------------------------------------

export type Check = { text: string; /** Stops approval until it's sorted. */ blocking: boolean; href?: string; link?: string };

const TOKEN_WORDS: Record<string, string> = { centre_phone: "the centre's phone number", centre_phone_link: "the centre's phone number", phone_1: "a phone number for families", phone_1_link: "a phone number for families", centre_email: "the centre's email address", centre_address: "the centre's address", payment_reference: "the family's payment reference" };

/** What needs attention before this can be approved (shown only when there's something). */
export function welcomeChecks(input: {
  today: string;
  children: ChildDetails[];
  recipients: Recipient[];
  includeFees: boolean;
  feesSectionOff: boolean;
  visits: Record<string, Visit[]>;
  first: Record<string, FirstDay>;
  teachers: Teacher[];
  team: RoomTeam;
  teachersSectionOff: boolean;
  signInSectionOff: boolean;
  billing: FamilyBilling;
  familyId: string;
  pin: { on: boolean; recipientKey: string | null; code: string; confirmed: boolean; /** The code on file is used (0145): nothing is typed here. */ stored?: boolean } | null;
  missing: string[];
  cardShow?: Record<string, CardShow>;
}): Check[] {
  const out: Check[] = [];
  const add = (text: string, blocking: boolean, href?: string, link?: string) => { if (!out.some((c) => c.text === text)) out.push({ text, blocking, ...(href ? { href, link: link ?? "Open" } : {}) }); };
  if (!input.children.length) add("Choose at least one child.", true);
  if (!input.recipients.length) add("Choose who it goes to (someone with an email address).", true);
  const showOf = (id: string) => input.cardShow?.[id] ?? SHOW_ALL;
  for (const c of input.children) {
    const profile = `/children/${c.id}`;
    const show = showOf(c.id);
    if (!c.room) add(`${c.name}: no room assigned.`, true, profile, "Child profile");
    if (!show.visits && !show.regular) add(`${c.name}: both their settling visits and regular days are switched off, so their card would be empty.`, true);
    if (show.visits && !(input.visits[c.id] ?? []).some((v) => v.text || v.date >= input.today) && !show.regular) add(`${c.name}: no settling visits to come, and regular days are switched off.`, true, `${profile}?tab=bookings#settling-plan`, "Settling-in plan");
    if (show.visits) {
      const gone = pastVisits(input.visits[c.id] ?? [], input.today);
      if (gone.length) add(`${c.name}: ${gone.length === 1 ? `the visit on ${shortDate(gone[0].date)} has` : `${gone.length} visits have`} passed, so ${gone.length === 1 ? "it's" : "they're"} left out.`, false);
    }
    // Regular days switched off (a visits-only welcome): nothing about bookings, the start date or fees is needed or shown.
    if (!show.regular) continue;
    if (!c.startDate) add(`${c.name}: no start date recorded. Switch off their regular days for a visits-only welcome.`, true, profile, "Child profile");
    if (!c.booking || !bookedDays(c.booking).length) add(`${c.name}: no booked days on the start date. Switch off their regular days for a visits-only welcome.`, true, `${profile}?tab=bookings`, "Bookings");
    else if (c.booking.tbc) add(`${c.name}: the booking is marked to be confirmed. Switch off their regular days for a visits-only welcome.`, true, `${profile}?tab=bookings`, "Bookings");
    const f = firstDayFor(c, input.first[c.id]);
    if (f.mismatch && c.startDate) add(`${c.name} starts on ${longDate(c.startDate, false)} but is booked ${listNames(bookedDays(c.booking).map((d) => d.day))}. Confirm the first day below.`, true);
  }
  const billing = input.recipients.some((r) => r.billing);
  const fees = input.includeFees && !input.feesSectionOff;
  if (fees && billing) {
    for (const c of input.children.filter((x) => showOf(x.id).regular)) for (const p of c.fee.problems) add(`${c.name} (fees): ${p}`, true, `/children/${c.id}?tab=invoices#fee-settings`, "Fee settings");
    if (!input.billing.reference) add("No payment reference is on file for this family, so the sentence about it is left out.", false, `/finances/clients/${input.familyId}`, "Family account");
  }
  if (fees && !billing && input.recipients.length) add("Fees only go to the bill payer, who isn't chosen. Choose them, or switch fees off.", true);
  if (!input.teachersSectionOff) {
    const rooms = new Map<string, Room>();
    for (const c of input.children) if (c.room) rooms.set(c.room.id, c.room);
    for (const room of Array.from(rooms.values())) {
      const t = teamFor(room.id, input.teachers, input.team);
      if (!t.shown.length) add(`Nobody from ${room.name} is ticked to appear in family emails, so that room's team is left out.`, false);
      for (const d of t.dropped) add(`${d.name ? firstName(d.name) : "Someone chosen"} ${d.reason}, so they're left out of the ${room.name} team.`, false, `/staff/${d.id}`, "Staff profile");
      for (const s of t.shown) if (!s.hasPhoto) add(`${firstName(s.name)} has no photo, so their initials are shown.`, false, `/staff/${s.id}`, "Staff profile");
    }
  }
  if (!input.signInSectionOff)
    for (const r of input.recipients)
      if (!r.collect.length) add(`${firstName(r.name)} isn't on the pick-up list for these children (matched by email address), so “When you arrive” is left out of their copy.`, false, input.children[0] ? `/children/${input.children[0].id}` : undefined, "Child profile");
  if (input.pin?.on) {
    const r = input.recipients.find((x) => x.key === input.pin!.recipientKey) ?? null;
    if (!r) add("Sign-in code: choose which adult the code belongs to, or switch it off.", true);
    else if (r.pinBlocked) add(`Sign-in code: it can't go to ${firstName(r.name)}. ${r.pinBlocked} The welcome can still go without it.`, true);
    else if (!input.pin.stored && !pinOk(input.pin.code)) add("Sign-in code: enter the 4 digits, or switch it off.", true);
    else if (!input.pin.confirmed) add(`Sign-in code: confirm the code and ${firstName(r.name)}'s address together.`, true);
    else if (input.signInSectionOff) add("Sign-in code: “When you arrive” is switched off, so the code wouldn't be shown.", true);
  }
  const words = Array.from(new Set(input.missing.map((m) => TOKEN_WORDS[m] ?? `“${m.replace(/_/g, " ")}”`)));
  if (words.length) add(`Not on file, so it can't be filled in: ${listNames(words)}.`, true, "/settings", "Settings");
  return out;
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
