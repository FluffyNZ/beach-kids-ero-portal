// Date helpers for Tasks. Due and completion dates are plain NZ calendar
// dates ("YYYY-MM-DD"), so they're compared as strings and formatted in UTC
// to avoid any shift from the server's or browser's own timezone.

const MS_PER_DAY = 86_400_000;

function toUtc(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function isIsoDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = toUtc(value);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / MS_PER_DAY);
}

/** "Tue 8 Dec" — adds the year when it isn't the current one. */
export function taskDate(date: string, todayNz?: string): string {
  const sameYear = todayNz ? date.slice(0, 4) === todayNz.slice(0, 4) : false;
  return new Intl.DateTimeFormat("en-NZ", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  })
    .format(new Date(toUtc(date)))
    .replace(",", "");
}

/** "Tuesday 8 December 2026" */
export function taskLongDate(date: string): string {
  return new Intl.DateTimeFormat("en-NZ", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(new Date(toUtc(date)))
    .replace(",", "");
}

/** NZ calendar date of a timestamp, e.g. created_at → "2026-08-25". */
export function nzDateOf(timestamp: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date(timestamp));
}
