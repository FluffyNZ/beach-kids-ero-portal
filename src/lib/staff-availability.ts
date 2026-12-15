// A person's regular availability, worked out for a particular date — the
// one set of rules the Roster, Arrange cover, Leave & availability and the
// staff profile all use. Pure functions only (safe in client components).
//
// Availability is never a shift: nothing here creates or changes roster
// shifts. It's what the manager sees, and what flags a shift for review.
//
// Order of priority on any date:
//   1. Approved leave (any type, including Unavailable and Day off) — a
//      date-specific exception always wins over the regular pattern.
//   2. The centre being closed that day (Calendar closures, Christmas
//      closure, public holidays — see lib/centre-days.ts).
//   3. The regular pattern: the same every week, or "Repeats every 2 weeks"
//      counted in whole weeks from a fixed Week 1 Monday, so closures and
//      the new year never reset it.

import { addDays, mondayOfDateString } from "@/lib/utils";
import { openIntervals, type CentreDay } from "@/lib/centre-days";
import type { StaffAvailability, StaffLeave } from "@/lib/types";

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri";
export type WeekNo = 1 | 2;

export const AVAILABILITY_WEEKDAYS: { key: Weekday; label: string; short: string }[] = [
  { key: "mon", label: "Monday", short: "Mon" },
  { key: "tue", label: "Tuesday", short: "Tue" },
  { key: "wed", label: "Wednesday", short: "Wed" },
  { key: "thu", label: "Thursday", short: "Thu" },
  { key: "fri", label: "Friday", short: "Fri" },
];
const DAY_LABEL = Object.fromEntries(AVAILABILITY_WEEKDAYS.map((d) => [d.key, d.label])) as Record<Weekday, string>;

/** "08:30" → "8:30am", "15:00" → "3:00pm". */
export function clockTime(t: string | null | undefined): string {
  if (!t) return "";
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  const suffix = h >= 12 && h < 24 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

export function weekdayKey(date: string): Weekday | null {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (["mon", "tue", "wed", "thu", "fri"] as const)[dow - 1] ?? null;
}

export function isFortnightly(a: StaffAvailability | null | undefined): boolean {
  return Boolean(a && a.repeat_weeks === 2 && a.week1_starts);
}

/** Week 1 or 2 of a fortnightly pattern on this date; null for weekly. */
export function patternWeekFor(a: StaffAvailability | null | undefined, date: string): WeekNo | null {
  if (!a || !isFortnightly(a)) return null;
  const anchor = mondayOfDateString(a.week1_starts!);
  const monday = mondayOfDateString(date);
  const days = Math.round((Date.parse(`${monday}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 86400000);
  const weeks = Math.floor(days / 7);
  return ((weeks % 2) + 2) % 2 === 0 ? 1 : 2;
}

export type DayPattern =
  | { mode: "not_recorded" }
  | { mode: "times"; start: string; end: string }
  | { mode: "open_close" }
  | { mode: "unavailable" };

function col(a: StaffAvailability, week: WeekNo, wd: Weekday, edge: "start" | "end"): string | null {
  const key = (week === 2 ? `w2_${wd}_${edge}` : `${wd}_${edge}`) as keyof StaffAvailability;
  return hhmm(a[key] as string | null | undefined);
}

/** What the regular pattern says for one weekday of one week. */
export function patternDay(a: StaffAvailability | null | undefined, week: WeekNo, wd: Weekday): DayPattern {
  if (!a) return { mode: "not_recorded" };
  const w: WeekNo = isFortnightly(a) ? week : 1;
  if ((a.open_close_days ?? []).includes(`w${w}_${wd}`)) return { mode: "open_close" };
  const start = col(a, w, wd, "start");
  const end = col(a, w, wd, "end");
  if (start && end) return { mode: "times", start, end };
  if (!start && !end) return { mode: "unavailable" };
  return { mode: "not_recorded" };
}

export function patternLabel(p: DayPattern): string {
  if (p.mode === "times") return `${clockTime(p.start)}–${clockTime(p.end)}`;
  if (p.mode === "open_close") return "Can open or close";
  if (p.mode === "unavailable") return "Not available";
  return "Not recorded";
}

export type DayHours = { opens: string; closes: string };
export type CentreHours = {
  opens: string | null;
  closes: string | null;
  /** Weekdays that differ from the usual hours (e.g. an earlier Friday close). */
  byDay?: Partial<Record<Weekday, DayHours>>;
};

/** The usual hours for a date's weekday: that day's own hours if it has
 * them, otherwise the centre's usual hours. */
export function usualHoursFor(usual: CentreHours, date?: string | null): { opens: string | null; closes: string | null } {
  const wd = date ? weekdayKey(date) : null;
  const own = wd ? usual.byDay?.[wd] : undefined;
  return own ? { opens: own.opens, closes: own.closes } : { opens: usual.opens, closes: usual.closes };
}

/** The centre's opening and closing time on a date: the usual hours from
 * Settings (that weekday's own, if different), narrowed by any Calendar
 * reduced hours or part-day closure. */
export function centreHoursOn(day: CentreDay | undefined, usualAll: CentreHours, date?: string | null): { opens: string | null; closes: string | null; closed: string | null } {
  const usual = usualHoursFor(usualAll, date);
  if (day?.state === "closed") return { opens: null, closes: null, closed: day.reason };
  const open = openIntervals(day);
  if (!open.length) return { opens: null, closes: null, closed: day?.reason ?? "Closed" };
  const first = open[0].from;
  const last = open[open.length - 1].to;
  const u = { opens: hhmm(usual.opens), closes: hhmm(usual.closes) };
  const opens = first === "00:00" ? u.opens : u.opens && u.opens > first ? u.opens : first;
  const closes = last === "24:00" ? u.closes : u.closes && u.closes < last ? u.closes : last;
  return { opens, closes, closed: null };
}

export type LeaveLike = Pick<StaffLeave, "id" | "staff_id" | "leave_type" | "status" | "start_date" | "end_date" | "start_time" | "end_time">;

export type DayAvailability = {
  date: string;
  weekday: Weekday | null;
  /** 1 or 2 for a fortnightly pattern, null when it's the same every week. */
  week: WeekNo | null;
  pattern: DayPattern;
  opens: string | null;
  closes: string | null;
  /** Why the centre is closed this date, if it is. */
  closed: string | null;
  /** Approved leave this date (takes priority over the pattern). */
  leave: { id: string; type: StaffLeave["leave_type"]; start: string | null; end: string | null } | null;
  /** Leave requested but not decided yet — shown, never treated as approved. */
  requested: { id: string; type: StaffLeave["leave_type"] } | null;
};

export function availabilityOn({
  availability,
  staffId,
  date,
  leave,
  centreDay,
  usualHours,
}: {
  availability: StaffAvailability | null | undefined;
  staffId: string;
  date: string;
  leave: LeaveLike[];
  centreDay?: CentreDay;
  usualHours: CentreHours;
}): DayAvailability {
  const weekday = weekdayKey(date);
  const week = patternWeekFor(availability, date);
  const pattern = weekday ? patternDay(availability, week ?? 1, weekday) : ({ mode: "not_recorded" } as DayPattern);
  const hours = centreHoursOn(centreDay, usualHours, date);
  // Public Holiday Worked (0116) is time at work, not leave.
  const mine = leave.filter((l) => l.staff_id === staffId && date >= l.start_date && date <= l.end_date && l.leave_type !== "ph_worked");
  const approved = mine.find((l) => l.status === "approved") ?? null;
  const requested = mine.find((l) => l.status === "requested") ?? null;
  return {
    date,
    weekday,
    week,
    pattern,
    opens: hours.opens,
    closes: hours.closes,
    closed: hours.closed,
    leave: approved ? { id: approved.id, type: approved.leave_type, start: hhmm(approved.start_time), end: hhmm(approved.end_time) } : null,
    requested: requested && !approved ? { id: requested.id, type: requested.leave_type } : null,
  };
}

function leavePhrase(type: StaffLeave["leave_type"]): string {
  switch (type) {
    case "annual":
      return "is on approved annual leave";
    case "sick":
      return "is on sick leave";
    case "unpaid":
      return "is on approved unpaid leave";
    case "unavailable":
      return "has approved time off (marked unavailable)";
    case "day_off":
      return "has an approved day off";
    case "stat_taken":
      return "has the statutory holiday off (paid)";
    case "alt_taken":
      return "is taking an alternative holiday (paid)";
    default:
      return "has approved leave";
  }
}

const dayName = (d: DayAvailability) => (d.weekday ? DAY_LABEL[d.weekday] : "day");
const weekSuffix = (d: DayAvailability) => (d.week ? ` in week ${d.week}` : "");

/** One plain sentence about this person on this date. */
export function describeAvailability(d: DayAvailability, name: string): string {
  const day = dayName(d);
  if (d.leave && !(d.leave.start && d.leave.end)) return `${name} ${leavePhrase(d.leave.type)} this ${day}.`;
  if (d.closed) return `The centre is closed this ${day} (${d.closed}).`;
  let text: string;
  const p = d.pattern;
  if (p.mode === "times") text = `${name} is available ${clockTime(p.start)}–${clockTime(p.end)} this ${day}.`;
  else if (p.mode === "open_close")
    text =
      d.opens && d.closes
        ? `${name} can open (from ${clockTime(d.opens)}) or close (until ${clockTime(d.closes)}) this ${day}.`
        : `${name} can open or close this ${day}.`;
  else if (p.mode === "unavailable") text = `${name} isn't available on ${day}s${weekSuffix(d)}.`;
  else text = `${name}'s availability for ${day}s isn't recorded.`;
  if (d.leave) text += ` ${name} ${leavePhrase(d.leave.type)} ${clockTime(d.leave.start)}–${clockTime(d.leave.end)}.`;
  if (d.requested) text += " Leave has been requested for this day but isn't approved yet.";
  return text;
}

export type ShiftCheck = { level: "ok" | "check" | "conflict"; message: string | null; duty?: "opening" | "closing" };

const overlaps = (aS: string, aE: string, bS: string, bE: string) => aS < bE && aE > bS;

/** Whether a shift fits this person's availability on this date. Never
 * blocks anything by itself — "conflict" and "check" are for the manager
 * to review. Times are "HH:MM". */
export function checkShift(d: DayAvailability, start: string, end: string, name: string): ShiftCheck {
  const s = start.slice(0, 5);
  const e = end.slice(0, 5);
  const day = dayName(d);
  if (d.leave) {
    if (!(d.leave.start && d.leave.end)) return { level: "conflict", message: `${name} ${leavePhrase(d.leave.type)} this ${day}.` };
    if (overlaps(s, e, d.leave.start, d.leave.end))
      return { level: "conflict", message: `${name} ${leavePhrase(d.leave.type)} ${clockTime(d.leave.start)}–${clockTime(d.leave.end)} this ${day}.` };
  }
  if (d.closed) return { level: "check", message: `The centre is closed this ${day} (${d.closed}).` };

  const p = d.pattern;
  let result: ShiftCheck = { level: "ok", message: null };
  if (p.mode === "unavailable") result = { level: "conflict", message: describeAvailability({ ...d, leave: null, requested: null }, name) };
  else if (p.mode === "times") {
    result =
      s >= p.start && e <= p.end
        ? { level: "ok", message: `Within ${name}'s availability (${clockTime(p.start)}–${clockTime(p.end)}).` }
        : { level: "conflict", message: `${name} is available ${clockTime(p.start)}–${clockTime(p.end)} this ${day}.` };
  } else if (p.mode === "open_close") {
    if (!d.opens || !d.closes) {
      result = {
        level: "check",
        message: `${name} can open or close this ${day}. Add the centre's usual opening hours in Settings to check this shift.`,
      };
    } else {
      const opening = s <= d.opens;
      const closing = e >= d.closes;
      if (opening && closing)
        result = { level: "check", message: `${name} can open or close this ${day}, not necessarily both. This shift covers opening and closing.` };
      else if (opening) result = { level: "ok", message: `Opening duty (from ${clockTime(d.opens)}), which fits ${name}'s availability.`, duty: "opening" };
      else if (closing) result = { level: "ok", message: `Closing duty (until ${clockTime(d.closes)}), which fits ${name}'s availability.`, duty: "closing" };
      else
        result = {
          level: "conflict",
          message: `${name} can open (from ${clockTime(d.opens)}) or close (until ${clockTime(d.closes)}) this ${day}. This shift does neither.`,
        };
    }
  }
  if (d.requested && result.level === "ok") return { level: "check", message: `${result.message ? `${result.message} ` : ""}Leave has been requested for this day (not approved yet).` };
  return result;
}

// ---------------------------------------------------------------------------
// Editing: the form's shape, and turning it back into saved fields.
// ---------------------------------------------------------------------------

export type DayMode = "unavailable" | "times" | "open_close";
export type DayEntry = { mode: DayMode; start: string; end: string };
export type AvailabilityDraft = {
  repeatWeeks: 1 | 2;
  week1Starts: string;
  weeks: Record<WeekNo, Record<Weekday, DayEntry>>;
  notes: string;
};

export function draftFromAvailability(a: StaffAvailability | null | undefined): AvailabilityDraft {
  const week = (w: WeekNo) =>
    Object.fromEntries(
      AVAILABILITY_WEEKDAYS.map(({ key }) => {
        if (!a) return [key, { mode: "unavailable", start: "", end: "" }];
        if ((a.open_close_days ?? []).includes(`w${w}_${key}`)) return [key, { mode: "open_close", start: "", end: "" }];
        const start = col(a, w, key, "start") ?? "";
        const end = col(a, w, key, "end") ?? "";
        return [key, { mode: start || end ? "times" : "unavailable", start, end }];
      })
    ) as Record<Weekday, DayEntry>;
  return {
    repeatWeeks: isFortnightly(a) ? 2 : 1,
    week1Starts: a?.week1_starts ?? "",
    weeks: { 1: week(1), 2: week(2) },
    notes: a?.notes ?? "",
  };
}

export type AvailabilityFields = Record<string, string | number | string[] | null>;

/** Saved fields for a draft, or the first problem to fix. */
export function fieldsFromDraft(d: AvailabilityDraft): { fields: AvailabilityFields } | { error: string } {
  const fortnightly = d.repeatWeeks === 2;
  if (fortnightly) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.week1Starts)) return { error: "Choose the Monday that Week 1 starts." };
    if (weekdayKey(d.week1Starts) !== "mon") return { error: "Week 1 has to start on a Monday." };
  }
  const fields: AvailabilityFields = {};
  const openClose: string[] = [];
  for (const w of [1, 2] as WeekNo[]) {
    for (const { key, label } of AVAILABILITY_WEEKDAYS) {
      const prefix = w === 2 ? `w2_${key}` : key;
      const entry = d.weeks[w][key];
      const used = w === 1 || fortnightly;
      let start: string | null = null;
      let end: string | null = null;
      if (used && entry.mode === "times") {
        if (!entry.start || !entry.end) return { error: `Add both times for ${label}${fortnightly ? ` in week ${w}` : ""}, or choose another option.` };
        if (entry.end <= entry.start) return { error: `${label}${fortnightly ? ` (week ${w})` : ""}: the finish time must be after the start time.` };
        start = entry.start;
        end = entry.end;
      }
      if (used && entry.mode === "open_close") openClose.push(`w${w}_${key}`);
      fields[`${prefix}_start`] = start;
      fields[`${prefix}_end`] = end;
    }
  }
  fields.repeat_weeks = fortnightly ? 2 : 1;
  fields.week1_starts = fortnightly ? d.week1Starts : null;
  fields.open_close_days = openClose;
  fields.notes = d.notes.trim() || null;
  return { fields };
}

/** The Monday of the week containing a date (for the Week 1 picker). */
export function mondayOf(date: string): string {
  return mondayOfDateString(date);
}

/** The date range covered by a two-week view starting at this Monday. */
export function fortnightDates(monday: string): string[] {
  return Array.from({ length: 12 }, (_, i) => addDays(monday, i)).filter((d) => weekdayKey(d) !== null);
}

const LEAVE_SHORT: Record<StaffLeave["leave_type"], string> = {
  annual: "Annual leave",
  sick: "Sick leave",
  unpaid: "Unpaid leave",
  other: "Leave",
  unavailable: "Time off (unavailable)",
  day_off: "Day off",
  stat_taken: "Statutory holiday (paid)",
  alt_taken: "Alternative holiday (paid)",
  ph_worked: "Public holiday worked",
};

/** A short label for one person's day, for a grid cell. */
export function dayShortLabel(d: DayAvailability): { text: string; tone: "ready" | "lilac" | "neutral" | "action" | "muted" } {
  if (d.leave && !(d.leave.start && d.leave.end)) return { text: LEAVE_SHORT[d.leave.type], tone: "action" };
  if (d.closed) return { text: "Centre closed", tone: "muted" };
  const p = d.pattern;
  const partial = d.leave ? ` · ${LEAVE_SHORT[d.leave.type].toLowerCase()} ${clockTime(d.leave.start)}–${clockTime(d.leave.end)}` : "";
  if (p.mode === "times") return { text: `${clockTime(p.start)}–${clockTime(p.end)}${partial}`, tone: "ready" };
  if (p.mode === "open_close")
    return { text: `Open or close${d.opens && d.closes ? ` (${clockTime(d.opens)} / ${clockTime(d.closes)})` : ""}${partial}`, tone: "lilac" };
  if (p.mode === "unavailable") return { text: "Not available", tone: "neutral" };
  return { text: "Not recorded", tone: "muted" };
}
