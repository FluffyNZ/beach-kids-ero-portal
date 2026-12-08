// Client-safe date and status helpers for Health & Safety. All "today"
// values use the centre's own date (Pacific/Auckland), not the server's.

export const NZ_TZ = "Pacific/Auckland";

/** Today's date at the centre, as YYYY-MM-DD. */
export function nzToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: NZ_TZ }).format(now);
}

/** The current time at the centre, as HH:MM (24-hour). */
export function nzNowTime(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: NZ_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const h = parts.find((p) => p.type === "hour")?.value ?? "00";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${h}:${m}`;
}

/** The centre's date for a stored timestamp. */
export function nzDateOf(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: NZ_TZ }).format(new Date(iso));
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function utc(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function shiftDate(date: string, days: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const day = utc(date).getUTCDay();
  return day === 0 ? 7 : day;
}

export function isWeekday(date: string): boolean {
  return isoWeekday(date) <= 5;
}

/** The Monday of the week a date falls in — the week a room's chart covers. */
export function weekStartOf(date: string): string {
  return shiftDate(date, 1 - isoWeekday(date));
}

export function fridayOf(weekStart: string): string {
  return shiftDate(weekStart, 4);
}

export function weekDates(weekStart: string): string[] {
  return [0, 1, 2, 3, 4].map((d) => shiftDate(weekStart, d));
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", ...opts });

/** "Tuesday 8 December" (year added when it isn't this year). */
export function longDay(date: string, today?: string): string {
  const sameYear = today ? today.slice(0, 4) === date.slice(0, 4) : true;
  return fmt({ weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) }).format(utc(date)).replace(",", "");
}

/** "8 Dec" (year added when it isn't this year). */
export function shortDay(date: string, today?: string): string {
  const sameYear = today ? today.slice(0, 4) === date.slice(0, 4) : true;
  return fmt({ day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(utc(date));
}

/** "Tue 8 Dec". */
export function weekdayShort(date: string): string {
  return fmt({ weekday: "short", day: "numeric", month: "short" }).format(utc(date)).replace(",", "");
}

export function weekdayName(date: string): string {
  return fmt({ weekday: "long" }).format(utc(date));
}

/** "9:05 am" from "09:05" or "09:05:00". */
export function timeLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const suffix = h >= 12 ? "pm" : "am";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** "8 Dec, 9:05 am" in the centre's time zone, from a stored timestamp. */
export function nzStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-NZ", { timeZone: NZ_TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    .format(new Date(iso))
    .replace(",", ",");
}

// ---------------------------------------------------------------------------
// Daily check status — a room's record for one day.
// ---------------------------------------------------------------------------

export type DayState = "not_recorded" | "saved" | "signed_off" | "closed" | "not_due";

export const DAY_STATE_LABEL: Record<DayState, string> = {
  not_recorded: "Not recorded",
  saved: "Saved · not signed off",
  signed_off: "Signed off",
  closed: "Centre closed",
  not_due: "Not due yet",
};

export const DAY_STATE_ACTION: Record<DayState, "Start" | "Continue" | "View" | null> = {
  not_recorded: "Start",
  saved: "Continue",
  signed_off: "View",
  closed: null,
  not_due: null,
};

/** Works out a day's state from its sign-off row (null = no row/chart yet). */
export function dayStateOf(
  row: { signed_off: boolean; staff_id: string | null; completed_time: string | null; saved_at?: string | null; items_checked?: string[] | null; notes?: string | null } | null,
  date: string,
  today: string
): DayState {
  if (!isWeekday(date)) return "closed";
  if (row?.signed_off) return "signed_off";
  const saved = Boolean(row && (row.saved_at || row.staff_id || row.completed_time || row.items_checked || row.notes));
  if (saved) return "saved";
  if (date > today) return "not_due";
  return "not_recorded";
}

export type RiskLevel = "low" | "medium" | "high";
export const RISK_LABEL: Record<RiskLevel, string> = { low: "Low risk", medium: "Medium risk", high: "High risk" };
export const RISK_ORDER: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 };

export type ItemCategory = "indoor" | "outdoor" | "allergy";
export const CATEGORY_ORDER: ItemCategory[] = ["indoor", "outdoor", "allergy"];
export const CATEGORY_LABEL: Record<ItemCategory, string> = { indoor: "Indoor", outdoor: "Outdoor", allergy: "Allergy" };

/** Stable key for a checklist item that works before a week's chart exists
 * (template rows) and after (the chart's own copied rows). */
export function itemKey(item: { category: string; sort_order: number; item_text: string }): string {
  return `${item.category}|${item.sort_order}|${item.item_text}`;
}
