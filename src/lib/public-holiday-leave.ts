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

/** A working day's minutes from its start and finish (one or more spans):
 * the time rostered, the unpaid break (30 minutes once the day is over 5
 * hours, never more than once a day) and what's left to pay. Exact minutes. */
export function dayMinutes(spans: Array<{ start: string; end: string }>): { gross: number; unpaidBreak: number; paid: number } {
  const gross = spans.reduce((n, s) => n + Math.max(0, mins(s.end) - mins(s.start)), 0);
  const unpaidBreak = gross > BREAK_AFTER_MINUTES ? UNPAID_BREAK_MINUTES : 0;
  return { gross, unpaidBreak, paid: gross - unpaidBreak };
}

/** Paid hours for a working day from its start and finish (one or more
 * spans), less the unpaid break when the day is over 5 hours. */
export function paidHoursForDay(spans: Array<{ start: string; end: string }>): number {
  return Math.round((dayMinutes(spans).paid / 60) * 100) / 100;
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

// ---- Stage 2: who gets the statutory holiday ---------------------------------
//
// Employment New Zealand's "otherwise working day" test weighs the
// employment agreement, the usual work pattern, rosters and whether they'd
// normally have worked that day — and someone can't be left off the roster
// to avoid it. Earlydesk only suggests: a clear pattern is ticked, anything
// uncertain is flagged for the manager, and nobody is assumed entitled.

export type StatRowStatus = "recorded" | "suggested" | "check" | "not_suggested" | "not_eligible";

export type StatRowInput = {
  weekdayLabel: string; // "Friday"
  /** The availability pattern that weekday. */
  pattern: { mode: "times"; start: string; end: string } | { mode: "unavailable" } | { mode: "open_close" } | { mode: "not_recorded" };
  /** Same weekday over recent weeks the centre was rostered (not holidays or closures). */
  history: { worked: number; comparable: number; days: Array<{ date: string; spans: Array<{ start: string; end: string }> }> };
  weeksLookedAt: number;
  contractType: string | null;
  isRelief: boolean;
  startDate: string | null;
  date: string;
  /** Approved leave covering the date, if any (not public holiday leave). */
  leaveType: string | null;
  /** A statutory/alternative/PH worked record already there that day. */
  existing: { type: PhLeaveType; hours: number | null } | null;
  shiftsThatDay: number;
};

export type StatRow = { status: StatRowStatus; ticked: boolean; hours: number | null; reason: string; flag: string | null };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function statSuggestion(i: StatRowInput): StatRow {
  const wd = i.weekdayLabel;
  if (i.existing) return { status: "recorded", ticked: false, hours: i.existing.hours, reason: `${PH_BADGE[i.existing.type]} already recorded.`, flag: null };
  if (i.startDate && i.startDate > i.date) return { status: "not_eligible", ticked: false, hours: null, reason: "Starts after this date.", flag: null };

  const fromPattern = i.pattern.mode === "times" ? paidHoursForDay([{ start: i.pattern.start, end: i.pattern.end }]) : null;
  const fromHistory = suggestPaidHours({ weekdayLabel: wd, pattern: null, recentDays: i.history.days, weeksLookedAt: i.weeksLookedAt }).hours;
  const hours = fromPattern ?? fromHistory;
  const { worked, comparable } = i.history;
  const historyText = comparable > 0 ? `rostered ${worked} of the last ${plural(comparable, wd)} the centre was open` : `no recent ${wd}s to compare`;
  const share = comparable > 0 ? worked / comparable : null;

  // How strong the evidence is that this is a day they'd otherwise work.
  let level: "yes" | "check" | "no";
  let reason: string;
  if (i.pattern.mode === "times") {
    if (share !== null && comparable >= 4 && share < 0.5) {
      level = "check";
      reason = `Usual hours on ${wd}s are recorded, but ${historyText}.`;
    } else {
      level = "yes";
      reason = `Usually works ${wd}s (${clockTime(i.pattern.start)}–${clockTime(i.pattern.end)})${comparable ? `; ${historyText}` : ""}.`;
    }
  } else if (i.pattern.mode === "unavailable") {
    if (share !== null && share >= 0.5) {
      level = "check";
      reason = `Marked not available on ${wd}s, but ${historyText}.`;
    } else {
      level = "no";
      reason = `Not available on ${wd}s${comparable ? `; ${historyText}` : ""}.`;
    }
  } else if (share === null || comparable < 2) {
    level = worked > 0 ? "check" : "no";
    reason = worked > 0 ? `No usual hours recorded; ${historyText}. Too few weeks to tell.` : `No usual hours recorded and ${historyText}.`;
  } else if (share >= 0.75) {
    level = "yes";
    reason = `No usual hours recorded, but ${historyText}.`;
  } else if (share >= 0.25) {
    level = "check";
    reason = `No usual hours recorded; ${historyText}. The pattern isn't clear.`;
  } else {
    level = "no";
    reason = `No usual hours recorded; ${historyText}.`;
  }

  // Things that always need a person to look.
  const flags: string[] = [];
  if (i.contractType === "casual" || i.contractType === "relief" || i.isRelief) flags.push("Relief or casual: check whether this is a day they'd usually work.");
  if (i.leaveType === "unpaid") flags.push("On unpaid leave that day: usually not paid, unless the unpaid leave is because sick leave ran out. Check.");
  if (i.leaveType === "unavailable" || i.leaveType === "day_off") flags.push(`Marked ${i.leaveType === "day_off" ? "day off" : "not available"} that day. Check whether that was only because of the holiday.`);
  if (i.shiftsThatDay > 0) flags.push(`${plural(i.shiftsThatDay, "shift")} rostered that day. If they're working, record Public Holiday Worked instead.`);
  if ((i.leaveType === "annual" || i.leaveType === "sick") && level !== "no") reason += ` On ${i.leaveType} leave: the statutory holiday replaces ${i.leaveType} leave for this day.`;
  if (level === "check") flags.unshift("Working pattern uncertain: check before ticking.");

  if (level === "no" && !flags.length) return { status: "not_suggested", ticked: false, hours, reason, flag: null };
  const ticked = level === "yes" && flags.length === 0 && hours !== null;
  if (level === "yes" && hours === null) flags.push("Couldn't work out their hours: enter them.");
  return { status: ticked ? "suggested" : level === "no" ? "not_suggested" : "check", ticked, hours, reason, flag: flags.length ? flags.join(" ") : null };
}
