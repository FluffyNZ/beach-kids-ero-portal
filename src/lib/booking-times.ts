// Client-safe checks for a child's regular booked sessions
// (child_enrolled_schedule). One set of rules, used by the booking form,
// the save action and every page that counts booked children or hours.
//
// A session is only counted as booked when it has both times and finishes
// after it starts on the same day. Anything else is a "time to check": it
// isn't counted anywhere, and pages say so instead of quietly dropping it.

export const BOOKING_DAYS = [
  { key: "mon", short: "Mon", long: "Monday" },
  { key: "tue", short: "Tue", long: "Tuesday" },
  { key: "wed", short: "Wed", long: "Wednesday" },
  { key: "thu", short: "Thu", long: "Thursday" },
  { key: "fri", short: "Fri", long: "Friday" },
] as const;

export type BookingDay = (typeof BOOKING_DAYS)[number]["key"];

export type SessionProblem = "finish_not_after_start" | "missing_start" | "missing_finish" | "bad_time";

const TIME = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;

export function timeToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = TIME.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** null when the day is either empty or a proper same-day session. */
export function sessionProblem(start: string | null | undefined, end: string | null | undefined): SessionProblem | null {
  const s = start?.trim() || "";
  const e = end?.trim() || "";
  if (!s && !e) return null;
  if (!s) return "missing_start";
  if (!e) return "missing_finish";
  const sm = timeToMinutes(s);
  const em = timeToMinutes(e);
  if (sm === null || em === null) return "bad_time";
  if (em <= sm) return "finish_not_after_start";
  return null;
}

/** Hours for a proper session; 0 for an empty day or a time to check. */
export function sessionHours(start: string | null | undefined, end: string | null | undefined): number {
  if (sessionProblem(start, end)) return 0;
  const sm = timeToMinutes(start);
  const em = timeToMinutes(end);
  if (sm === null || em === null) return 0;
  return (em - sm) / 60;
}

export function isBookedSession(start: string | null | undefined, end: string | null | undefined): boolean {
  return sessionHours(start, end) > 0;
}

export function sessionProblemMessage(dayLong: string, problem: SessionProblem): string {
  switch (problem) {
    case "finish_not_after_start":
      return `${dayLong}: the finish time must be after the start time on the same day.`;
    case "missing_start":
      return `${dayLong}: add a start time, or clear the day.`;
    case "missing_finish":
      return `${dayLong}: add a finish time, or clear the day.`;
    default:
      return `${dayLong}: enter times as hours and minutes.`;
  }
}

/** First problem in a set of booking fields (only days present are checked). */
export function validateBookingFields(fields: Partial<Record<`${BookingDay}_${"start" | "end"}`, string | null | undefined>>): string | null {
  for (const d of BOOKING_DAYS) {
    const startKey = `${d.key}_start` as const;
    const endKey = `${d.key}_end` as const;
    if (!(startKey in fields) && !(endKey in fields)) continue;
    const problem = sessionProblem(fields[startKey], fields[endKey]);
    if (problem) return sessionProblemMessage(d.long, problem);
  }
  return null;
}

export type SessionToCheck = {
  day: BookingDay;
  dayShort: string;
  dayLong: string;
  start: string | null;
  end: string | null;
  problem: SessionProblem;
};

type ScheduleLike = Partial<Record<`${BookingDay}_${"start" | "end"}`, string | null | undefined>> | null | undefined;

export function sessionsToCheck(schedule: ScheduleLike): SessionToCheck[] {
  if (!schedule) return [];
  const out: SessionToCheck[] = [];
  for (const d of BOOKING_DAYS) {
    const start = schedule[`${d.key}_start`] ?? null;
    const end = schedule[`${d.key}_end`] ?? null;
    const problem = sessionProblem(start, end);
    if (problem) out.push({ day: d.key, dayShort: d.short, dayLong: d.long, start, end, problem });
  }
  return out;
}

/** "8:30am", "2:30pm" — from "08:30" or "08:30:00". */
export function clockTime(value: string | null | undefined): string {
  const m = timeToMinutes(value);
  if (m === null) return "—";
  const h = Math.floor(m / 60);
  const min = m % 60;
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(min).padStart(2, "0")}${suffix}`;
}

export function sessionLabel(start: string | null | undefined, end: string | null | undefined): string {
  return `${clockTime(start)}–${clockTime(end)}`;
}
