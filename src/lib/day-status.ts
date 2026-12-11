// How the centre is operating on a date, in the words the Roster shows:
// Open as usual, Reduced hours, Statutory holiday or Centre closed.
//
// Nothing is stored here. The answer comes from the same records the
// Calendar, Settings and expected fees already use (see lib/centre-days.ts):
//   - NZ public holidays (calculated) → Statutory holiday. Always closed.
//   - Calendar → Centre closure (all day) → Centre closed, or Statutory
//     holiday when the title says so ("Waitangi Day — statutory holiday").
//   - Calendar → Reduced hours, or a closure with times → Reduced hours.
//   - Settings → Christmas break → Centre closed · Christmas break.
// Changing a day from the Roster changes that same Calendar record
// (lib/actions/day-status.ts), so nothing is entered twice.

import { buildCentreDays, clock, type CentreClosureRecord, type CentreDay } from "@/lib/centre-days";
import { centreHoursOn, type CentreHours } from "@/lib/staff-availability";
import { addDays } from "@/lib/utils";

export type DayStatusKind = "open" | "reduced" | "holiday" | "closed";

export const DAY_STATUS_OPTIONS: { value: DayStatusKind; label: string }[] = [
  { value: "open", label: "Open as usual" },
  { value: "reduced", label: "Reduced hours" },
  { value: "holiday", label: "Statutory holiday" },
  { value: "closed", label: "Centre closed" },
];

export const DAY_STATUS_LABEL: Record<DayStatusKind, string> = {
  open: "Open as usual",
  reduced: "Reduced hours",
  holiday: "Statutory holiday",
  closed: "Centre closed",
};

/** A Calendar record that covers a date (centre_events, closures and reduced hours). */
export type DayRecord = CentreClosureRecord & { id: string; category: string };

export type DayStatus = {
  date: string;
  kind: DayStatusKind;
  /** "Christmas Eve", "Christmas Day" … or null when there's nothing to add. */
  reason: string | null;
  /** "Centre closed · Christmas Eve", "Reduced hours · 8:30am–2:30pm" — null on a normal day. */
  label: string | null;
  /** The opening hours on a reduced day ("HH:MM"), when known. */
  opens: string | null;
  closes: string | null;
  /** Why this day can't be changed from the Roster, if it can't. */
  locked: { kind: "public_holiday"; name: string } | { kind: "christmas_break" } | { kind: "calendar"; message: string } | null;
  /** The Calendar records covering this date (what a change from the Roster updates). */
  records: DayRecord[];
};

const HOLIDAY_WORDS = /\b(statutory|public)\s+holiday\b/i;

/** True for a closure record that's been marked as a statutory holiday. */
export function isHolidayTitle(title: string): boolean {
  return HOLIDAY_WORDS.test(title);
}

/** The reason part of a record title: "Christmas Eve — centre closed" →
 * "Christmas Eve"; "Centre closed" or "Reduced hours" alone → null. */
export function reasonFromTitle(title: string): string | null {
  let t = title.trim();
  // "X — centre closed" → "X" (a trailing note in brackets is kept: "X (staff only)").
  const m = t.match(/^(.*?)\s*[—–-]\s*(centre closed|closed|statutory holiday|public holiday|reduced hours)\s*(\([^)]*\))?\s*$/i);
  if (m) t = m[3] ? `${m[1]} ${m[3]}` : m[1];
  t = t.replace(/^(centre closed|statutory holiday|public holiday|reduced hours)\s*[—–:-]\s*/i, "");
  t = t.trim();
  if (!t || /^(centre closed|closed|statutory holiday|public holiday|reduced hours)$/i.test(t)) return null;
  return t;
}

/** The title saved on the Calendar for a status and reason. */
export function titleFor(kind: Exclude<DayStatusKind, "open">, reason: string | null): string {
  const r = reason?.trim() || null;
  if (kind === "closed") return r ? `${r} — centre closed` : "Centre closed";
  if (kind === "holiday") return r ? `${r} — statutory holiday` : "Statutory holiday";
  return r ?? "Reduced hours";
}

export function statusLabel(kind: DayStatusKind, reason: string | null, opens: string | null, closes: string | null): string | null {
  if (kind === "open") return null;
  const parts: string[] = [DAY_STATUS_LABEL[kind]];
  if (kind === "reduced" && opens && closes) parts.push(`${clock(opens)}–${clock(closes)}`);
  if (reason) parts.push(reason);
  return parts.join(" · ");
}

const unique = (xs: Array<string | null>) => Array.from(new Set(xs.filter((x): x is string => Boolean(x))));

/** Day status for every date from `start` to `endInclusive`. */
export function buildDayStatuses(input: {
  start: string;
  endInclusive: string;
  publicHolidays: Array<{ date: string; name: string }>;
  christmas: { lastDayOpen: string | null; reopening: string | null };
  records: DayRecord[];
  usualHours: CentreHours;
}): { statuses: Record<string, DayStatus>; centreDays: Record<string, CentreDay> } {
  const records = input.records.filter((r) => r.category === "closure" || r.category === "reduced_hours");
  const centreDays = buildCentreDays({
    start: input.start,
    endInclusive: input.endInclusive,
    publicHolidays: input.publicHolidays,
    christmas: input.christmas,
    closures: records,
  });
  const holidayOn = new Map(input.publicHolidays.map((h) => [h.date, h.name]));
  const statuses: Record<string, DayStatus> = {};

  // Is the Settings Christmas break in effect (no Calendar closure overlapping it)?
  const { lastDayOpen, reopening } = input.christmas;
  const breakFrom = lastDayOpen && reopening ? addDays(lastDayOpen, 1) : null;
  const breakTo = lastDayOpen && reopening ? addDays(reopening, -1) : null;
  const breakInEffect =
    breakFrom && breakTo ? !records.some((c) => c.category !== "reduced_hours" && c.start_date <= breakTo && c.end_date >= breakFrom) : false;

  for (let date = input.start; date <= input.endInclusive; date = addDays(date, 1)) {
    const day = centreDays[date];
    const covering = records.filter((r) => r.start_date <= date && r.end_date >= date);
    const holiday = holidayOn.get(date) ?? null;
    const multiDayTimed = covering.find((r) => r.category === "closure" && !r.all_day && r.start_time && r.start_date !== r.end_date);
    const calendarLock = multiDayTimed
      ? { kind: "calendar" as const, message: `This date is part of "${multiDayTimed.title}", which has different times on different days. Change it on the Calendar.` }
      : null;

    let s: DayStatus;
    if (holiday) {
      s = { date, kind: "holiday", reason: holiday, label: null, opens: null, closes: null, locked: { kind: "public_holiday", name: holiday }, records: covering };
    } else if (day?.state === "closed") {
      const allDay = covering.filter((r) => r.category !== "reduced_hours" && (r.all_day || !r.start_time));
      const fromSetting = allDay.length === 0 && Boolean(breakInEffect && breakFrom && breakTo && date >= breakFrom && date <= breakTo);
      const kind: DayStatusKind = allDay.some((r) => isHolidayTitle(r.title)) ? "holiday" : "closed";
      const reason = fromSetting ? "Christmas break" : unique(allDay.map((r) => reasonFromTitle(r.title))).join("; ") || (allDay.length ? null : reasonFromTitle(day.reason));
      s = {
        date,
        kind,
        reason: reason || null,
        label: null,
        opens: null,
        closes: null,
        locked: fromSetting ? { kind: "christmas_break" } : calendarLock,
        records: covering,
      };
    } else if (day?.state === "reduced") {
      const hours = centreHoursOn(day, input.usualHours, date);
      const reason = unique(covering.map((r) => reasonFromTitle(r.title))).join("; ") || null;
      s = { date, kind: "reduced", reason, label: null, opens: hours.opens, closes: hours.closes, locked: calendarLock, records: covering };
    } else {
      s = { date, kind: "open", reason: null, label: null, opens: null, closes: null, locked: null, records: covering };
    }
    s.label = statusLabel(s.kind, s.reason, s.opens, s.closes);
    statuses[date] = s;
  }
  return { statuses, centreDays };
}

/** True when nobody is expected: a statutory holiday or a closed centre. */
export function isClosedKind(kind: DayStatusKind): boolean {
  return kind === "holiday" || kind === "closed";
}

// ---------------------------------------------------------------------------
// Changing a day from the Roster. Worked out here (pure, tested) and carried
// out by lib/actions/day-status.ts. Only Calendar closure / reduced-hours
// records for this one date change: a single-day record is updated in place
// (or removed when the day goes back to open); a record covering several
// days is split so the other days keep exactly what they had.
// ---------------------------------------------------------------------------

export type DayRow = { title: string; category: "closure" | "reduced_hours"; all_day: boolean; start_time: string | null; end_time: string | null };

export type DayChangeOp =
  | { op: "update"; id: string; fields: Partial<DayRow & { start_date: string; end_date: string }> }
  | { op: "insert"; row: DayRow & { start_date: string; end_date: string } }
  /** A copy of record `fromId` (keeping its location and notes) for other dates. */
  | { op: "copy"; fromId: string; start_date: string; end_date: string }
  | { op: "delete"; id: string; title: string };

export function rowFor(kind: Exclude<DayStatusKind, "open">, reason: string | null, opens: string | null, closes: string | null): DayRow {
  if (kind === "reduced") return { title: titleFor("reduced", reason), category: "reduced_hours", all_day: false, start_time: opens, end_time: closes };
  return { title: titleFor(kind, reason), category: "closure", all_day: true, start_time: null, end_time: null };
}

export function planDayChange(date: string, covering: DayRecord[], next: DayRow | null): DayChangeOp[] {
  const ops: DayChangeOp[] = [];
  let placed = false;
  for (const r of covering) {
    if (r.start_date === date && r.end_date === date) {
      if (next && !placed) {
        ops.push({ op: "update", id: r.id, fields: next });
        placed = true;
      } else ops.push({ op: "delete", id: r.id, title: r.title });
      continue;
    }
    // Several days: take this date out, leave the rest as it was.
    if (r.start_date === date) ops.push({ op: "update", id: r.id, fields: { start_date: addDays(date, 1) } });
    else if (r.end_date === date) ops.push({ op: "update", id: r.id, fields: { end_date: addDays(date, -1) } });
    else {
      ops.push({ op: "update", id: r.id, fields: { end_date: addDays(date, -1) } });
      ops.push({ op: "copy", fromId: r.id, start_date: addDays(date, 1), end_date: r.end_date });
    }
  }
  if (next && !placed) ops.push({ op: "insert", row: { ...next, start_date: date, end_date: date } });
  return ops;
}
