// The rules behind Home (the management "working desk"), kept free of any
// database access so each one can be tested on its own. Home only reads:
// nothing here changes a record.

import { addDays, mondayOfDateString } from "@/lib/utils";
import { minAdults } from "@/lib/ratios";

// ---------------------------------------------------------------------------
// Staffing by time of day, across the whole centre
// ---------------------------------------------------------------------------
//
// Rooms share staff at the start and end of the day (one or two children in
// a room at 8am or 3pm with nobody rostered to that room at that minute), so
// a room-by-room check at a given minute would raise an alarm almost every
// day, and floats move to wherever they're needed. Whether there are enough
// adults is therefore judged for the centre as a whole, floats included.
// It goes by BOOKINGS: Earlydesk doesn't know who actually turns up, so this
// is a planning prompt, never a statement that the centre is in or out of
// ratio. Room-by-room figures stay on Roster → Coverage.

/** Children expected across the centre at one of the roster's check times. */
export type TimeNeed = { time: string; under2: number; over2: number; unknown: number };
export type TimedShift = { staffId: string; role: string | null; start: string; end: string };
export type TimeCover = {
  time: string;
  required: number;
  present: number;
  short: number;
  /** Enough adults if the children with no date of birth are over two, but
   * not if they're under two — so it can't be said either way. */
  uncertain: boolean;
};

/** Minimum adults for the children present — the one rule in lib/ratios.ts. */
export function minStaffFor(under2: number, over2: number): number {
  return minAdults(under2, over2);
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
    const short = Math.max(0, required - people.size);
    const uncertain = short === 0 && n.unknown > 0 && minStaffFor(n.under2 + n.unknown, n.over2) > people.size;
    return { time: n.time, required, present: people.size, short, uncertain };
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

// The search-text rules are shared with the contacts search; see lib/search-text.ts.
export { searchTerm, phonePattern, phoneMatches } from "@/lib/search-text";

// ---------------------------------------------------------------------------
// Staffing for each day of a week
// ---------------------------------------------------------------------------

export type DayStaffing = { date: string; needs: TimeNeed[]; shifts: TimedShift[]; awayAllDay: Set<string> };
export type ShortDay = { date: string; times: string[]; needed: number; rostered: number; short: number };

/** The days of a week on which, going by bookings, the centre as a whole
 * wouldn't have enough adults at one of the check times. Floats count
 * (they're in the building); rooms aren't judged one by one — that's on
 * Roster → Coverage. */
export function centreShortDays(days: DayStaffing[]): ShortDay[] {
  const out: ShortDay[] = [];
  for (const d of days) {
    const summary = shortSummary(centreCoverByTime(d.needs, d.shifts, d.awayAllDay));
    if (summary) out.push({ date: d.date, ...summary });
  }
  return out;
}

const WEEKDAY = new Intl.DateTimeFormat("en-NZ", { weekday: "long", timeZone: "UTC" });
function clock(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`;
}
function andList(parts: string[]): string {
  return parts.length <= 1 ? parts[0] ?? "" : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The short days in words, with the time and the numbers for each, e.g.
 * "On bookings, the centre is short on Monday at 8:00am (2 rostered, 3
 * needed) and Thursday at 8:00am (2 rostered, 3 needed)." */
export function shortDaysText(days: ShortDay[]): string {
  if (days.length === 0) return "";
  // Every one of the roster's four check times short: "all day".
  const one = (d: ShortDay) => `${WEEKDAY.format(new Date(`${d.date}T00:00:00Z`))} ${d.times.length >= 4 ? "all day" : `at ${andList(d.times.map(clock))}`}`;
  const numbers = (d: ShortDay) => `${d.rostered} rostered, ${d.needed} needed`;
  if (days.length === 1) return `On bookings, the centre is short on ${one(days[0])}: ${numbers(days[0])}.`;
  if (days.length > 3) return `On bookings, the centre is short on ${one(days[0])} (${numbers(days[0])}) and ${days.length - 1} other days — see the roster.`;
  return `On bookings, the centre is short on ${andList(days.map((d) => `${one(d)} (${numbers(d)})`))}.`;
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

// ---------------------------------------------------------------------------
// Draft invoices waiting for approval
// ---------------------------------------------------------------------------
//
// The weekly job drafts invoices on Tuesday morning; nothing reaches a family
// until someone approves them. A draft that has sat unapproved for a day is
// worth a reminder on Home (and in the morning email). Drafts held for a
// reason (20 Hours ECE to confirm, a fee to check) are counted separately:
// they can't be approved until that's sorted, so the reminder says so.

/** A draft is mentioned once it has waited this long. */
export const DRAFT_REMINDER_HOURS = 24;

export type DraftInvoiceRow = { id: string; week_start_date: string; created_at: string; approved_at: string | null; status: string; hold_reason: string | null };
export type DraftsWaiting = { count: number; held: number; oldestCreatedAt: string; weeks: string[]; days: number };

export function draftsWaiting(rows: DraftInvoiceRow[], now: Date, hours = DRAFT_REMINDER_HOURS): DraftsWaiting | null {
  const cutoff = now.getTime() - hours * 3_600_000;
  const waiting = rows.filter((r) => r.status === "draft" && !r.approved_at && new Date(r.created_at).getTime() <= cutoff);
  if (waiting.length === 0) return null;
  const oldest = waiting.map((r) => r.created_at).sort()[0];
  return {
    count: waiting.length,
    held: waiting.filter((r) => Boolean(r.hold_reason?.trim())).length,
    oldestCreatedAt: oldest,
    weeks: Array.from(new Set(waiting.map((r) => r.week_start_date))).sort(),
    days: Math.floor((now.getTime() - new Date(oldest).getTime()) / 86_400_000),
  };
}

// ---------------------------------------------------------------------------
// End of the day
// ---------------------------------------------------------------------------
//
// From 3pm on a day the centre is open, Home adds "Before you go": what's
// unfinished today and anything already wrong with tomorrow.

export const END_OF_DAY_FROM = "15:00";

/** The next weekday after `date` (Friday → Monday). Closures are checked separately. */
export function nextWeekday(date: string): string {
  let d = addDays(date, 1);
  for (let i = 0; i < 3; i++) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) return d;
    d = addDays(d, 1);
  }
  return d;
}

/** True from 3pm (NZ) on a weekday the centre is open. */
export function isEndOfDay(nz: { date: string; time: string }, closedToday: boolean): boolean {
  const wd = new Date(`${nz.date}T00:00:00Z`).getUTCDay();
  return !closedToday && wd >= 1 && wd <= 5 && nz.time >= END_OF_DAY_FROM;
}
