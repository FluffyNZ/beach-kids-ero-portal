// Roster → Hours & pay (0117): one person's week in the categories Smartly
// uses. Pure and client-safe. Earlydesk only adds up hours for checking —
// Smartly calculates the pay.
//
// Rules:
// - Hours are paid hours: a 30-minute unpaid break comes off any day over
//   5 hours (lib/public-holiday-leave).
// - Hours worked count only once a manager has confirmed the week; until
//   then the rostered hours are shown as an estimate.
// - A Statutory or Alternative Holiday Taken that day replaces annual or
//   sick leave for that day, so it's never counted twice.
// - A public holiday inside annual or sick leave is never counted as annual
//   or sick leave; it's flagged until a statutory holiday is recorded.
import { dayMinutes, isPhLeaveType, paidHoursForDay } from "@/lib/public-holiday-leave";

export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri";
export const WEEKDAY_KEYS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri"];

export type PayShift = { date: string; start: string; end: string };
export type PayLeave = { type: string; start: string; end: string; startTime: string | null; endTime: string | null; paidHours: number | null };
export type ConfirmedHours = Record<WeekdayKey, number>;

export type PayCategories = {
  rostered: number;
  worked: number | null; // confirmed hours worked; null = not verified
  annual: number;
  sick: number;
  stat: number;
  phWorked: number;
  alt: number;
  unpaid: number;
  totalPaid: number;
};

export type PayDay = {
  date: string;
  key: WeekdayKey;
  rostered: number;
  /** What the day was, for the confirm form: "Annual leave", "STAT – Paid"… */
  label: string | null;
  /** Public Holiday Worked recorded: its hours count there, not as hours worked. */
  phWorked?: boolean;
};

export type PayWeek = PayCategories & { verified: boolean; days: PayDay[]; flags: string[] };

const round = (n: number) => Math.round(n * 100) / 100;
const fmtDate = (d: string) => new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** One person's day under the Hours & pay rules — the single place those
 * rules live. Hours & pay adds the days up into the Smartly categories;
 * Staff costs prices the same entries. `hours` are paid hours (two
 * decimals, as Hours & pay shows them); shift minutes are exact. */
export type PayDayDetail = {
  date: string;
  key: WeekdayKey;
  label: string | null;
  phWorked: boolean;
  flags: string[];
  /** The day's shifts counted as rostered work (none on a day away all day,
   * or on a Public Holiday Worked day, where the recorded hours count). */
  counted: boolean;
  /** Exact minutes of the counted shifts: rostered, unpaid break, paid. */
  minutes: { gross: number; unpaidBreak: number; paid: number };
  rostered: number;
  annual: number;
  sick: number;
  stat: number;
  phWorkedHours: number;
  alt: number;
  unpaid: number;
  /** Paid leave whose hours couldn't be told (usual hours unknown). */
  unknownLeave: "annual" | "sick" | "unpaid" | null;
  /** Leave Earlydesk doesn't count (type "other"). */
  otherLeave: boolean;
  /** Approved leave records that day, as given. */
  leaveTypes: string[];
};

export function payDay(input: {
  date: string;
  key: WeekdayKey;
  /** This person's shifts that day. */
  shifts: Array<{ start: string; end: string }>;
  /** This person's approved leave covering the date. */
  leave: PayLeave[];
  usualHours: number | null | undefined;
  holiday: string | null;
}): PayDayDetail {
  const { date, holiday } = input;
  const flags: string[] = [];
  const on = input.leave.filter((l) => l.start <= date && date <= l.end);
  const ph = on.find((l) => isPhLeaveType(l.type)) ?? null;
  const other = on.find((l) => !isPhLeaveType(l.type)) ?? null;
  const wholeDayAway = (other && !other.startTime && ["annual", "sick", "unpaid", "other"].includes(other.type)) || (ph && ph.type !== "ph_worked");
  const shifts = input.shifts;
  const d: PayDayDetail = {
    date,
    key: input.key,
    label: null,
    phWorked: false,
    flags,
    counted: false,
    minutes: { gross: 0, unpaidBreak: 0, paid: 0 },
    rostered: 0,
    annual: 0,
    sick: 0,
    stat: 0,
    phWorkedHours: 0,
    alt: 0,
    unpaid: 0,
    unknownLeave: null,
    otherLeave: false,
    leaveTypes: on.map((l) => l.type),
  };

  // Public holiday leave
  if (ph) {
    const h = ph.paidHours ?? 0;
    if (ph.type === "stat_taken") { d.stat += h; d.label = "STAT – Paid"; }
    else if (ph.type === "alt_taken") { d.alt += h; d.label = "ALT – Paid"; }
    else { d.phWorkedHours += h; d.label = "PH Worked"; }
  }

  // Annual, sick or unpaid leave — never on a stat/alt day, never a public holiday.
  if (other && ["annual", "sick", "unpaid"].includes(other.type) && !(ph && ph.type !== "ph_worked")) {
    const name = other.type === "annual" ? "Annual leave" : other.type === "sick" ? "Sick leave" : "Unpaid leave";
    if (holiday && !other.startTime) {
      if (other.type !== "unpaid") flags.push(`${fmtDate(date)} is ${holiday}, inside ${other.type} leave: not counted as ${other.type} leave. Record the statutory holiday if it's a day they'd otherwise work.`);
      d.label = d.label ?? `${name} (${holiday})`;
    } else {
      const h = other.startTime && other.endTime ? paidHoursForDay([{ start: other.startTime, end: other.endTime }]) : input.usualHours;
      if (h === null || h === undefined) {
        flags.push(`${fmtDate(date)}: couldn't tell their usual hours for ${name.toLowerCase()}, so it isn't counted. Check in Smartly.`);
        d.unknownLeave = other.type as "annual" | "sick" | "unpaid";
      } else if (other.type === "annual") d.annual += h;
      else if (other.type === "sick") d.sick += h;
      else d.unpaid += h;
      d.label = d.label ?? name;
    }
  } else if (other && !d.label) {
    d.label = other.type === "other" ? "Other leave (not counted)" : other.type === "day_off" ? "Day off" : other.type === "unavailable" ? "Not available" : null;
  }
  if (other?.type === "other" && !(ph && ph.type !== "ph_worked")) d.otherLeave = true;

  // Rostered hours: not on a day they're away all day.
  const phWorkedDay = ph?.type === "ph_worked";
  if (shifts.length && phWorkedDay) {
    // Counted once, under Public holidays worked.
  } else if (shifts.length) {
    if (wholeDayAway) flags.push(`${fmtDate(date)}: rostered while on leave. The shift isn't counted.`);
    else {
      d.counted = true;
      d.minutes = dayMinutes(shifts.map((s) => ({ start: s.start, end: s.end })));
      d.rostered = paidHoursForDay(shifts.map((s) => ({ start: s.start, end: s.end })));
      if (holiday && !(ph && ph.type === "ph_worked")) flags.push(`${fmtDate(date)} is ${holiday} and they're rostered: record Public Holiday Worked if they worked it.`);
    }
  }
  if (holiday && !d.label && !shifts.length) d.label = holiday;
  d.phWorked = phWorkedDay;
  return d;
}

export function payWeek(input: {
  dates: string[]; // Mon–Fri
  shifts: PayShift[];
  /** Approved leave only. */
  leave: PayLeave[];
  /** Usual paid hours on each date (for a day of annual, sick or unpaid leave). */
  usualHours: Record<string, number | null>;
  confirmed: ConfirmedHours | null;
  holidays: Record<string, string>;
}): PayWeek {
  const c: PayCategories = { rostered: 0, worked: null, annual: 0, sick: 0, stat: 0, phWorked: 0, alt: 0, unpaid: 0, totalPaid: 0 };
  const flags: string[] = [];
  const days: PayDay[] = input.dates.map((date, i) => {
    const key = WEEKDAY_KEYS[i];
    const d = payDay({ date, key, shifts: input.shifts.filter((s) => s.date === date), leave: input.leave, usualHours: input.usualHours[date], holiday: input.holidays[date] ?? null });
    flags.push(...d.flags);
    c.annual += d.annual;
    c.sick += d.sick;
    c.unpaid += d.unpaid;
    c.stat += d.stat;
    c.alt += d.alt;
    c.phWorked += d.phWorkedHours;
    c.rostered += d.rostered;
    return { date, key, rostered: round(d.rostered), label: d.label, ...(d.phWorked ? { phWorked: true } : {}) };
  });

  const verified = Boolean(input.confirmed);
  // A Public Holiday Worked day is counted there, never again as hours worked.
  if (input.confirmed) c.worked = days.reduce((n, d) => n + (d.phWorked ? 0 : Number(input.confirmed![d.key] || 0)), 0);
  const base = c.worked ?? c.rostered;
  c.totalPaid = base + c.annual + c.sick + c.stat + c.phWorked + c.alt;
  return {
    rostered: round(c.rostered),
    worked: c.worked === null ? null : round(c.worked),
    annual: round(c.annual),
    sick: round(c.sick),
    stat: round(c.stat),
    phWorked: round(c.phWorked),
    alt: round(c.alt),
    unpaid: round(c.unpaid),
    totalPaid: round(c.totalPaid),
    verified,
    days,
    flags,
  };
}

/** Totals across everyone (worked counts only confirmed weeks). */
export function sumWeeks(weeks: PayWeek[]): PayCategories & { confirmedCount: number } {
  const s = (f: (w: PayWeek) => number) => round(weeks.reduce((n, w) => n + f(w), 0));
  return {
    rostered: s((w) => w.rostered),
    worked: s((w) => w.worked ?? 0),
    annual: s((w) => w.annual),
    sick: s((w) => w.sick),
    stat: s((w) => w.stat),
    phWorked: s((w) => w.phWorked),
    alt: s((w) => w.alt),
    unpaid: s((w) => w.unpaid),
    totalPaid: s((w) => w.totalPaid),
    confirmedCount: weeks.filter((w) => w.verified).length,
  };
}

/** Hours worked must be 0–24 a day, in quarter hours or two decimals. */
export function confirmProblems(h: Record<WeekdayKey, number>): string | null {
  for (const k of WEEKDAY_KEYS) {
    const v = h[k];
    if (v === null || v === undefined || Number.isNaN(v) || v < 0) return "Enter hours worked for each day (0 for a day not worked).";
    if (v > 24) return "That's more than 24 hours in a day.";
    if (Math.round(v * 100) !== Math.round(v * 1000) / 10) return "Use hours to two decimal places at most.";
  }
  return null;
}
