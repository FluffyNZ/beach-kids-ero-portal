// Planned time away for children (0114). Pure and client-safe: which
// children are away on a date, and the checks for adding time away.
// Bookings are never changed: time away only means "not expected".

export type AwayReason = "holiday" | "family" | "medical" | "other";

export const AWAY_REASON_LABEL: Record<AwayReason, string> = {
  holiday: "Holiday",
  family: "Family reasons",
  medical: "Medical",
  other: "Other",
};

export type AwayRange = { id: string; childId: string; start: string; end: string };

const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri"] as const;
export type AwayWeekday = (typeof WEEKDAY_KEYS)[number];

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const isAwayOn = (r: Pick<AwayRange, "start" | "end">, date: string) => r.start <= date && date <= r.end;

/** Children away on a date. */
export function awayOn(ranges: AwayRange[], date: string): Set<string> {
  return new Set(ranges.filter((r) => isAwayOn(r, date)).map((r) => r.childId));
}

/** The weekdays of the week starting `weekStart` (a Monday) a child is away. */
export function awayWeekdays(ranges: AwayRange[], childId: string, weekStart: string): AwayWeekday[] {
  const mine = ranges.filter((r) => r.childId === childId);
  return WEEKDAY_KEYS.filter((_, i) => mine.some((r) => isAwayOn(r, addDays(weekStart, i))));
}

/** Weekdays (Mon–Fri) in a range, for "3 weeks (15 weekdays)". */
export function weekdaysBetween(start: string, end: string): number {
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) n++;
    if (n > 400) break;
  }
  return n;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const real = (s: string) => ISO.test(s) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;

/** Problems with new time away, in plain words (empty = fine). */
export function awayProblems(input: { start: string; end: string }, today: string, existing: Array<Pick<AwayRange, "start" | "end">>): string[] {
  const out: string[] = [];
  if (!real(input.start) || !real(input.end)) return ["Choose the first and last day they'll be away."];
  if (input.end < input.start) out.push("The last day is before the first day.");
  if (input.end < today) out.push("Those dates have passed. For days that have already happened, record them in Attendance.");
  if (input.end > addDays(input.start, 366)) out.push("Time away can be up to a year. For longer, change their bookings or leaving date.");
  if (weekdaysBetween(input.start, input.end) === 0 && !out.length) out.push("Those dates are a weekend, when the centre is closed.");
  const clash = existing.find((r) => r.start <= input.end && input.start <= r.end);
  if (clash) out.push(`That overlaps time away already planned (${clash.start} to ${clash.end}).`);
  return out;
}

/** "Mon 12 Jan – Fri 23 Jan 2027" or "Mon 12 Jan 2027". */
export function awayDatesLabel(start: string, end: string): string {
  const f = (d: string, y: boolean) => new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)).replace(",", "");
  return start === end ? f(start, true) : `${f(start, start.slice(0, 4) !== end.slice(0, 4))} – ${f(end, true)}`;
}
