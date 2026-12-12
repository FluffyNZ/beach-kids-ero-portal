// New Zealand local time <-> UTC, for things that happen at a set time
// (scheduled invoice emails). Uses the Pacific/Auckland rules built into
// Intl, so daylight saving (NZDT +13, NZST +12) is handled for any date.

const NZ = "Pacific/Auckland";

const partsFmt = new Intl.DateTimeFormat("en-NZ", {
  timeZone: NZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** The NZ wall-clock date ("YYYY-MM-DD") and time ("HH:MM") of an instant. */
export function nzParts(at: Date | string): { date: string; time: string } {
  const d = typeof at === "string" ? new Date(at) : at;
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/**
 * The UTC instant for a NZ local date and time, or null when that time
 * doesn't exist (the hour skipped when daylight saving starts) or the
 * input isn't a real date/time. In the repeated hour when daylight saving
 * ends, the first (daylight) one is used.
 */
export function nzLocalToUtc(date: string, time: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!dm || !tm) return null;
  const [y, mo, d, h, mi] = [Number(dm[1]), Number(dm[2]), Number(dm[3]), Number(tm[1]), Number(tm[2])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const want = `${date}|${String(h).padStart(2, "0")}:${tm[2]}`;
  // NZDT first, so the repeated hour resolves to its first occurrence.
  for (const offsetHours of [13, 12]) {
    const at = new Date(wall - offsetHours * 3600_000);
    const p = nzParts(at);
    if (`${p.date}|${p.time}` === want) return at;
  }
  return null;
}

const showFmt = new Intl.DateTimeFormat("en-NZ", {
  timeZone: NZ,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "Mon 15 Dec, 7:00am" in NZ time. */
export function formatNzDateTime(at: Date | string): string {
  const d = typeof at === "string" ? new Date(at) : at;
  const p = Object.fromEntries(showFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}${String(p.dayPeriod ?? "").toLowerCase().replace(/\./g, "")}`;
}

/** Earliest and latest times a send can be scheduled for. */
export const SCHEDULE_MIN_LEAD_MINUTES = 2;
export const SCHEDULE_MAX_DAYS_AHEAD = 60;

/** Checks a NZ date/time chosen for a scheduled send. */
export function checkScheduleTime(date: string, time: string, now: Date = new Date()): { ok: true; at: Date } | { ok: false; reason: string } {
  const at = nzLocalToUtc(date, time);
  if (!at) return { ok: false, reason: "That date and time doesn't exist in New Zealand (it may be the hour skipped when daylight saving starts). Choose another time." };
  if (at.getTime() < now.getTime() + SCHEDULE_MIN_LEAD_MINUTES * 60_000) return { ok: false, reason: "Choose a time at least a few minutes from now, or use Send now." };
  if (at.getTime() > now.getTime() + SCHEDULE_MAX_DAYS_AHEAD * 86_400_000) return { ok: false, reason: `Choose a time within the next ${SCHEDULE_MAX_DAYS_AHEAD} days.` };
  return { ok: true, at };
}
