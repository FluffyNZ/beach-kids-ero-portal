import { addDays, addMonths, mondayOfDateString } from "@/lib/utils";

// Date helpers for the Calendar. Every date here is a New Zealand calendar
// date ("YYYY-MM-DD"); "today" always comes from Pacific/Auckland (see
// todayIso in lib/marketing/timezone.ts), never from the server's clock.

const LONG = new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const PARTS = new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
const MONTH = new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", month: "long", year: "numeric" });

const at = (d: string) => new Date(`${d}T12:00:00Z`);

function parts(d: string) {
  const m: Record<string, string> = {};
  for (const p of PARTS.formatToParts(at(d))) m[p.type] = p.value;
  return m;
}

/** "Tuesday 8 December 2026" */
export function longDate(d: string): string {
  return LONG.format(at(d)).replace(",", "");
}

/** "Tue 8 Dec" — adds the year when it isn't `currentYear`. */
export function shortDate(d: string, currentYear?: string): string {
  const m = parts(d);
  const base = `${m.weekday} ${m.day} ${m.month}`;
  return currentYear && m.year === currentYear ? base : `${base} ${m.year}`;
}

/** "December 2026" */
export function monthTitle(monthKey: string): string {
  return MONTH.format(at(`${monthKey}-01`));
}

/** "9:30am" from "09:30" or "09:30:00" */
export function timeLabel(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

/** "8 – 21 Dec 2026", "28 Dec 2026 – 3 Jan 2027" */
export function rangeTitle(start: string, endInclusive: string): string {
  const a = parts(start);
  const b = parts(endInclusive);
  if (a.year !== b.year) return `${a.day} ${a.month} ${a.year} – ${b.day} ${b.month} ${b.year}`;
  if (a.month !== b.month) return `${a.day} ${a.month} – ${b.day} ${b.month} ${b.year}`;
  return `${a.day} – ${b.day} ${b.month} ${b.year}`;
}

/** The Monday–Sunday grid for a month: first Monday on/before the 1st to
 * the Sunday on/after the last day. `end` is exclusive. */
export function monthGrid(monthKey: string): { start: string; end: string; monthStart: string; monthEnd: string } {
  const monthStart = `${monthKey}-01`;
  const monthEnd = addMonths(monthStart, 1);
  const start = mondayOfDateString(monthStart);
  const lastMonday = mondayOfDateString(addDays(monthEnd, -1));
  return { start, end: addDays(lastMonday, 7), monthStart, monthEnd };
}

export const AGENDA_DAYS = 28;

export function isValidDate(d: string | undefined | null): d is string {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

/** Birthdays and work anniversaries use the exact month and day in
 * [start, endExclusive). A 29 February date appears only in leap years. */
export function anniversariesIn(date: string, start: string, endExclusive: string): string[] {
  if (!isValidDate(date)) return [];
  const out: string[] = [];
  const md = date.slice(5);
  for (let y = Number(start.slice(0, 4)); y <= Number(endExclusive.slice(0, 4)); y++) {
    const d = `${y}-${md}`;
    if (d >= start && d < endExclusive && isValidDate(d)) out.push(d);
  }
  return out;
}

/** Every date from start to end, inclusive. */
export function eachDay(start: string, endInclusive: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= endInclusive; d = addDays(d, 1)) out.push(d);
  return out;
}
