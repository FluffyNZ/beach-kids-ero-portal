// The rules behind Home (the management "working desk"), kept free of any
// database access so each one can be tested on its own. Home only reads:
// nothing here changes a record.

import { addDays, mondayOfDateString } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Staffing by time of day, across the whole centre
// ---------------------------------------------------------------------------
//
// Rooms share staff at the start and end of the day (one or two children in
// a room at 8am or 3pm with nobody rostered to that room at that minute), so
// a room-by-room check at a given minute would raise an alarm almost every
// day. Whether there are enough adults at a given time is therefore judged
// for the centre as a whole. Each room's own check — enough different people
// rostered for its busiest time — is the existing rule and is unchanged.

/** Children expected across the centre at one of the roster's check times. */
export type TimeNeed = { time: string; under2: number; over2: number; unknown: number };
export type TimedShift = { staffId: string; role: string | null; start: string; end: string };
export type TimeCover = { time: string; required: number; present: number; short: number };

/** Schedule 2 minimums: 1 adult to 5 under-twos, 1 to 10 over-twos. */
export function minStaffFor(under2: number, over2: number): number {
  return Math.ceil(under2 / 5) + Math.ceil(over2 / 10);
}

const hhmm = (t: string) => t.slice(0, 5);

/** For each check time: how many adults are needed and how many different
 * people are on a shift then. Admin and event shifts aren't with children;
 * someone away for the whole day isn't counted even if a shift is saved.
 * Children with no date of birth are counted as over two. */
export function centreCoverByTime(needs: TimeNeed[], shifts: TimedShift[], awayAllDay: Set<string>): TimeCover[] {
  return needs.map((n) => {
    const people = new Set<string>();
    for (const s of shifts) {
      if (s.role === "admin" || s.role === "event") continue;
      if (awayAllDay.has(s.staffId)) continue;
      if (hhmm(s.start) <= n.time && n.time < hhmm(s.end)) people.add(s.staffId);
    }
    const required = minStaffFor(n.under2, n.over2 + n.unknown);
    return { time: n.time, required, present: people.size, short: Math.max(0, required - people.size) };
  });
}

/** The times the centre is short, with the numbers from the worst of them; null when covered. */
export function shortSummary(cover: TimeCover[]): { times: string[]; needed: number; rostered: number; short: number } | null {
  const shortTimes = cover.filter((c) => c.short > 0);
  if (shortTimes.length === 0) return null;
  const worst = shortTimes.reduce((a, b) => (b.short > a.short ? b : a));
  return { times: shortTimes.map((c) => c.time), needed: worst.required, rostered: worst.present, short: worst.short };
}

// ---------------------------------------------------------------------------
// Age milestones
// ---------------------------------------------------------------------------

export type Milestone = { childId: string; name: string; roomId: string | null; date: string; age: 2 | 3 | 5; note: string };

const MILESTONE_NOTE: Record<2 | 3 | 5, string> = {
  2: "Counts in the over-2 ratio from this date",
  3: "20 Hours ECE can start from this date",
  5: "Turns five",
};

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The birthday in `year`; 29 February becomes 1 March in a year without one. */
function birthdayIn(dob: string, year: number): string | null {
  const m = ISO.exec(dob);
  if (!m) return null;
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** Children turning 2, 3 or 5 from `from` to `toInclusive`, earliest first. */
export function ageMilestones(children: Array<{ id: string; name: string; roomId: string | null; dateOfBirth: string | null }>, from: string, toInclusive: string): Milestone[] {
  const out: Milestone[] = [];
  const years = Array.from(new Set([Number(from.slice(0, 4)), Number(toInclusive.slice(0, 4))]));
  for (const c of children) {
    const dob = c.dateOfBirth?.slice(0, 10);
    if (!dob || !ISO.test(dob)) continue;
    const born = Number(dob.slice(0, 4));
    for (const year of years) {
      const age = year - born;
      if (age !== 2 && age !== 3 && age !== 5) continue;
      const date = birthdayIn(dob, year);
      if (!date || date < from || date > toInclusive) continue;
      out.push({ childId: c.id, name: c.name, roomId: c.roomId, date, age, note: MILESTONE_NOTE[age] });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Gaps in children's records
// ---------------------------------------------------------------------------

export type ChildGapInput = {
  id: string;
  name: string;
  startDate: string | null;
  hasFamilyAccount: boolean;
  allergyStatus: string | null;
  /** How many of their contacts may collect them today. */
  clearedToCollect: number;
};

export type ChildGaps = {
  /** Starting within the window, with something missing. */
  starting: Array<{ id: string; name: string; startDate: string; gaps: string[] }>;
  allergiesUnconfirmed: Array<{ id: string; name: string }>;
  nobodyToCollect: Array<{ id: string; name: string }>;
};

/** What's missing from enrolled children's records. A child about to start
 * gets one line naming every gap (including no family account, which only
 * matters once they're being billed); they aren't repeated in the other lists. */
export function childGaps(children: ChildGapInput[], today: string, soonDays = 14): ChildGaps {
  const soonEnd = addDays(today, soonDays);
  const out: ChildGaps = { starting: [], allergiesUnconfirmed: [], nobodyToCollect: [] };
  for (const c of children) {
    const unconfirmed = !c.allergyStatus || c.allergyStatus === "not_confirmed";
    const start = c.startDate?.slice(0, 10) ?? null;
    if (start && start >= today && start <= soonEnd) {
      const gaps = [!c.hasFamilyAccount ? "no family account" : null, unconfirmed ? "allergies not confirmed" : null, c.clearedToCollect === 0 ? "nobody cleared to collect" : null].filter((g): g is string => Boolean(g));
      if (gaps.length > 0) out.starting.push({ id: c.id, name: c.name, startDate: start, gaps });
      continue;
    }
    // Not started yet and not starting soon: their record can still be completed.
    if (start && start > soonEnd) continue;
    if (unconfirmed) out.allergiesUnconfirmed.push({ id: c.id, name: c.name });
    if (c.clearedToCollect === 0) out.nobodyToCollect.push({ id: c.id, name: c.name });
  }
  out.starting.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
  return out;
}

// ---------------------------------------------------------------------------
// "Everything else is up to date"
// ---------------------------------------------------------------------------

export type AreaState = { area: string; state: "clear" | "found" | "failed" };

/** Which areas were checked and found fine, and which couldn't be checked.
 * An area is only ever named as fine when its check ran and found nothing. */
export function upToDate(areas: AreaState[]): { clear: string[]; failed: string[] } {
  return { clear: areas.filter((a) => a.state === "clear").map((a) => a.area), failed: areas.filter((a) => a.state === "failed").map((a) => a.area) };
}

// ---------------------------------------------------------------------------
// This week's jobs
// ---------------------------------------------------------------------------

/** The Monday of the week the Roster job is about: this week until it's
 * approved, then next week; from Friday on, always the coming week. */
export function rosterJobWeek(today: string, thisWeekApproved: boolean): string {
  const monday = mondayOfDateString(today);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 Sun … 6 Sat
  const lateInWeek = weekday === 5 || weekday === 6 || weekday === 0;
  return thisWeekApproved || lateInWeek ? addDays(monday, 7) : monday;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/** What to search for, made safe to put in a "contains" filter: null when
 * there's too little to search. `digits` is set when the text looks like a
 * phone number. */
export function searchTerm(raw: string): { text: string; digits: string } | null {
  const cleaned = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (cleaned.length < 2) return null;
  const digits = cleaned.replace(/\D/g, "");
  // The filter characters (, ( ) and quotes) would break the query's own
  // syntax, and * is read as "anything" by the database's web layer with no
  // way to escape it, so those are dropped; % _ and \ are wildcards and are
  // matched literally instead.
  const text = cleaned
    .replace(/[,()"'*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\%_]/g, (ch) => `\\${ch}`);
  if (text.length < 2) return null;
  return { text, digits: digits.length >= 4 ? digits : "" };
}

/** The part of a typed phone number that's the same however it was saved:
 * a full number loses its leading 0 or 64, so "021 555 0103" and
 * "+64 21 555 0103" find each other. A short run of digits is left alone. */
function phoneCore(digits: string): string {
  const stripped = digits.replace(/^(?:64|0)/, "");
  return digits.length >= 7 && stripped.length >= 6 ? stripped : digits;
}

/** A "contains" pattern that finds a phone number however it was typed in
 * (spaces, dashes, +64): the digits in order with anything between. It
 * over-matches on purpose; `phoneMatches` then decides. */
export function phonePattern(digits: string): string {
  return `%${phoneCore(digits).split("").join("%")}%`;
}

/** True when the saved number, with everything but digits removed, contains the digits typed. */
export function phoneMatches(saved: string | null | undefined, digits: string): boolean {
  if (!saved || !digits) return false;
  return saved.replace(/\D/g, "").includes(phoneCore(digits));
}

// ---------------------------------------------------------------------------
// Roster gaps over a week
// ---------------------------------------------------------------------------

/** The same rule Roster → Coverage uses: a room-day is short when fewer
 * different people are rostered IN that room than its busiest time needs.
 * Float, admin and event shifts never count towards a room; someone on
 * leave for the whole day isn't counted. */
export function roomDayGaps(
  requirements: Array<{ roomId: string; date: string; required: number }>,
  shifts: Array<{ staffId: string; roomId: string | null; date: string; kind: "room" | "float" | "admin" | "event" }>,
  awayAllDay: (staffId: string, date: string) => boolean
): Array<{ roomId: string; date: string; required: number; rostered: number; short: number }> {
  const out: Array<{ roomId: string; date: string; required: number; rostered: number; short: number }> = [];
  for (const r of requirements) {
    if (r.required <= 0) continue;
    const people = new Set(shifts.filter((s) => s.kind === "room" && s.roomId === r.roomId && s.date === r.date && !awayAllDay(s.staffId, s.date)).map((s) => s.staffId));
    if (people.size < r.required) out.push({ roomId: r.roomId, date: r.date, required: r.required, rostered: people.size, short: r.required - people.size });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tasks on Home
// ---------------------------------------------------------------------------

/** Open tasks in the order Home lists them: overdue and due today first
 * (oldest due date first), then the rest by due date, then tasks with no
 * date, newest first. */
export function homeTaskOrder<T extends { due: string | null; createdAt: string }>(tasks: T[], today: string): T[] {
  const rank = (t: T) => (t.due === null ? 2 : t.due <= today ? 0 : 1);
  return tasks.slice().sort((a, b) => rank(a) - rank(b) || (a.due && b.due ? a.due.localeCompare(b.due) : 0) || b.createdAt.localeCompare(a.createdAt));
}
