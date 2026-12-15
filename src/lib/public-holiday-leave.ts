// Public holiday leave (0116). Pure and client-safe.
//
// Three leave types, named as Smartly names them:
//   stat_taken — Statutory Holiday Taken: a public holiday off, on pay, when
//                it's a day the person would otherwise have worked.
//   alt_taken  — Alternative Holiday Taken: a day in lieu, on pay.
//   ph_worked  — Public Holiday Worked: hours worked on a public holiday
//                (Smartly pays at least time and a half).
// Each is one day with its hours recorded. None of them is ever taken off
// annual or sick leave, and Earlydesk never calculates pay: Smartly does.
// (Employment New Zealand: public holidays, alternative holidays and
// "otherwise working day"; Smartly help centre: public holidays.)
import { clockTime } from "@/lib/staff-availability";

export const PH_LEAVE_TYPES = ["stat_taken", "alt_taken", "ph_worked"] as const;
export type PhLeaveType = (typeof PH_LEAVE_TYPES)[number];

export const isPhLeaveType = (t: string | null | undefined): t is PhLeaveType => PH_LEAVE_TYPES.includes(t as PhLeaveType);

/** Leave that means the person isn't at work that day. Public Holiday
 * Worked records hours worked, so it never blocks the roster, never needs
 * cover and never takes them out of a room's count. */
export const isAbsenceType = (t: string | null | undefined) => t !== "ph_worked";

export const PH_BADGE: Record<PhLeaveType, string> = {
  stat_taken: "STAT – Paid",
  alt_taken: "ALT – Paid",
  ph_worked: "PH Worked",
};

/** "7.25h", "7h" */
export function hoursLabel(h: number | null | undefined): string {
  if (h === null || h === undefined || Number.isNaN(Number(h))) return "";
  const n = Math.round(Number(h) * 100) / 100;
  return `${n}h`;
}

/** What a roster cell shows for a leave record. */
export function leaveBadgeText(l: { leave_type: string; paid_hours?: number | string | null }, label: string): string {
  if (!isPhLeaveType(l.leave_type)) return label;
  const h = l.paid_hours === null || l.paid_hours === undefined || l.paid_hours === "" ? null : Number(l.paid_hours);
  return h ? `${PH_BADGE[l.leave_type]} · ${hoursLabel(h)}` : PH_BADGE[l.leave_type];
}

/** Of several leave records on one day, the one the roster shows: a public
 * holiday record first (a stat day inside annual leave is the stat day). */
export function pickDayLeave<T extends { leave_type: string }>(list: T[]): T | null {
  return list.find((l) => isPhLeaveType(l.leave_type) && l.leave_type !== "ph_worked") ?? list.find((l) => isPhLeaveType(l.leave_type)) ?? list[0] ?? null;
}

// ---- Paid hours ------------------------------------------------------------

/** Ethan's rule: an unpaid 30-minute meal break comes off days over 5 hours. */
export const UNPAID_BREAK_MINUTES = 30;
export const BREAK_AFTER_MINUTES = 5 * 60;

const mins = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Paid hours for a working day from its start and finish (one or more
 * spans), less the unpaid break when the day is over 5 hours. */
export function paidHoursForDay(spans: Array<{ start: string; end: string }>): number {
  const total = spans.reduce((n, s) => n + Math.max(0, mins(s.end) - mins(s.start)), 0);
  const paid = total > BREAK_AFTER_MINUTES ? total - UNPAID_BREAK_MINUTES : total;
  return Math.round((paid / 60) * 100) / 100;
}

export type HoursSuggestion = { hours: number | null; basis: string };

/** Suggested paid hours for a day off: the person's usual hours that
 * weekday (availability pattern), otherwise what they've usually been
 * rostered that weekday lately. Only ever a suggestion to confirm. */
export function suggestPaidHours(input: {
  weekdayLabel: string; // "Monday"
  pattern: { start: string; end: string } | null;
  /** Their recent days on this weekday: each day's shifts. */
  recentDays: Array<{ date: string; spans: Array<{ start: string; end: string }> }>;
  weeksLookedAt: number;
}): HoursSuggestion {
  const breakNote = (spans: Array<{ start: string; end: string }>) =>
    spans.reduce((n, s) => n + Math.max(0, mins(s.end) - mins(s.start)), 0) > BREAK_AFTER_MINUTES ? ", less a 30-minute unpaid break" : "";
  if (input.pattern) {
    const spans = [input.pattern];
    return { hours: paidHoursForDay(spans), basis: `Usual hours on ${input.weekdayLabel}s: ${clockTime(input.pattern.start)}–${clockTime(input.pattern.end)}${breakNote(spans)}.` };
  }
  const days = input.recentDays.filter((d) => d.spans.length > 0);
  if (!days.length) return { hours: null, basis: `No usual hours or recent shifts on ${input.weekdayLabel}s. Enter the hours.` };
  // The most common day length; ties go to the most recent.
  const byHours = new Map<number, { count: number; latest: string; spans: Array<{ start: string; end: string }> }>();
  for (const d of days) {
    const h = paidHoursForDay(d.spans);
    const cur = byHours.get(h);
    if (!cur) byHours.set(h, { count: 1, latest: d.date, spans: d.spans });
    else byHours.set(h, { count: cur.count + 1, latest: d.date > cur.latest ? d.date : cur.latest, spans: d.date > cur.latest ? d.spans : cur.spans });
  }
  const [hours, best] = Array.from(byHours.entries()).sort((a, b) => b[1].count - a[1].count || b[1].latest.localeCompare(a[1].latest))[0];
  const first = best.spans[0], last = best.spans[best.spans.length - 1];
  return {
    hours,
    basis: `Rostered ${clockTime(first.start)}–${clockTime(last.end)} on ${best.count} of the last ${input.weeksLookedAt} ${input.weekdayLabel}s${breakNote(best.spans)}.`,
  };
}

// ---- Checks ----------------------------------------------------------------

const isWeekend = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};

/** Why a public holiday leave record can't be saved (empty = fine).
 * `holidayName` = the public holiday observed that date, if any;
 * `sameDay` = this person's other public holiday records that day. */
export function phLeaveProblems(input: {
  type: PhLeaveType;
  start: string;
  end: string;
  paidHours: number | null;
  holidayName: string | null;
  sameDay: Array<{ id: string; leave_type: string }>;
}): string[] {
  const out: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.start)) return ["Choose the date."];
  if (input.end !== input.start) out.push("This is recorded one day at a time.");
  const h = input.paidHours;
  if (h === null || Number.isNaN(h) || h <= 0) out.push(input.type === "ph_worked" ? "Enter the hours worked." : "Enter the paid hours.");
  else if (h > 24) out.push("That's more than 24 hours.");
  else if (Math.round(h * 100) !== h * 100) out.push("Use hours to two decimal places at most, e.g. 7.25.");
  if (isWeekend(input.start)) out.push("That's a weekend, when the centre is closed.");
  else if (input.type !== "alt_taken" && !input.holidayName) out.push("That date isn't a public holiday.");
  else if (input.type === "alt_taken" && input.holidayName) out.push(`That's ${input.holidayName}. An alternative holiday is taken on another working day.`);
  const clash = input.sameDay.find((l) => isPhLeaveType(l.leave_type));
  if (clash) out.push(`There's already ${PH_BADGE[clash.leave_type as PhLeaveType]} recorded for that day.`);
  return out;
}
