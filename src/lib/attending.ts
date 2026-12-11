// One rule for "is this child expected yet": a child with a start date
// isn't on the roll, in room counts or charged fees before that date.
// No start date recorded = counted as now (existing children are unaffected).
// Client-safe and pure.

import { addDays, formatShortDate } from "@/lib/utils";

/** True once the child has started by `date` ("YYYY-MM-DD"). */
export function hasStarted(startDate: string | null | undefined, date: string): boolean {
  return !startDate || startDate.slice(0, 10) <= date;
}

/** True if the child starts at some point up to the Friday of the week starting `weekStart`. */
export function startsByWeekEnd(startDate: string | null | undefined, weekStart: string): boolean {
  return hasStarted(startDate, addDays(weekStart, 4));
}

export function notStartedNote(startDate: string): string {
  return `Not started yet (starts ${formatShortDate(startDate.slice(0, 10))})`;
}

const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri"] as const;

/** Days of the week starting `weekStart` that fall before the child's start
 * date, as "closed" days for that child (so booked hours there count as 0). */
export function notStartedWeek(startDate: string | null | undefined, weekStart: string): Partial<Record<(typeof WEEKDAY_KEYS)[number], { state: "closed"; reason: string }>> {
  const out: Partial<Record<(typeof WEEKDAY_KEYS)[number], { state: "closed"; reason: string }>> = {};
  if (!startDate) return out;
  WEEKDAY_KEYS.forEach((k, i) => {
    if (!hasStarted(startDate, addDays(weekStart, i))) out[k] = { state: "closed", reason: notStartedNote(startDate) };
  });
  return out;
}
