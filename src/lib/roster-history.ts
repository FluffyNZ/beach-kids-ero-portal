// Roster history for one staff member: the rules behind the Roster history
// tab on their profile, kept free of database and React code so the sums
// can be checked on their own.
//
// - Rostered time comes from saved shifts only. It's scheduled time, not
//   time worked — Earlydesk has no staff attendance or timesheet record.
// - Totals only use weeks whose roster is approved. Draft weeks are listed
//   (with a Draft badge) but kept out of the totals.
// - Float, Admin and Event shifts count towards hours but aren't assigned to
//   a room. Each shift keeps the room or role it was saved with, whatever
//   the person's usual room is now.
// - Two shifts on one day are two shifts but one day rostered.
// - Leave comes from leave records. Leave with times counts those hours;
//   leave saved as whole days counts as days (never turned into hours).
//   Only approved leave counts; weekends are left out.

import { addDays, mondayOfDateString } from "@/lib/utils";
import { ROLE_LABEL, coverPeriod, floatRoomIdOf, shiftActivity } from "@/lib/roster-activity";
import type { StaffLeaveType } from "@/lib/types";

export type LeaveClass = "paid" | "unpaid" | "other" | "not_leave";

/** Annual and sick leave are paid; unpaid is unpaid; "Other" is kept
 * separate (not counted as paid or unpaid); Unavailable and Day off are
 * shown but aren't leave. */
export function leaveClass(type: string): LeaveClass {
  // Statutory and alternative holidays taken are paid days off (0116);
  // Public Holiday Worked is time at work, not leave.
  if (type === "annual" || type === "sick" || type === "stat_taken" || type === "alt_taken") return "paid";
  if (type === "unpaid") return "unpaid";
  if (type === "other") return "other";
  return "not_leave";
}

export type HistoryShiftInput = {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  room_id: string | null;
  role?: string | null;
  notes: string | null;
  cover_room_id?: string | null;
  cover_start?: string | null;
  cover_end?: string | null;
  week_start_date: string;
  week_status: "draft" | "approved";
  /** Arrange cover: the name of the person whose leave this shift covers. */
  covering_for_name?: string | null;
};

export type HistoryLeaveInput = {
  id: string;
  leave_type: StaffLeaveType | string;
  status: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
};

export type Amount = { days: number; minutes: number };
const zero = (): Amount => ({ days: 0, minutes: 0 });
const addAmount = (a: Amount, b: Amount): Amount => ({ days: a.days + b.days, minutes: a.minutes + b.minutes });

const toMinutes = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};
const span = (start: string, end: string) => Math.max(0, toMinutes(end) - toMinutes(start));

/** 480 → "8h", 375 → "6h 15m", 45 → "45m", 0 → "0h". Exact, never rounded. */
export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0 && m === 0) return "0h";
  if (h === 0) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** "None", "1 day", "4h", "2 days + 4h". */
export function formatAmount(a: Amount): string {
  const parts: string[] = [];
  if (a.days) parts.push(`${a.days} day${a.days === 1 ? "" : "s"}`);
  if (a.minutes) parts.push(formatMinutes(a.minutes));
  return parts.length ? parts.join(" + ") : "None";
}

const isWeekday = (date: string) => {
  const [y, mo, d] = date.split("-").map(Number);
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return wd >= 1 && wd <= 5;
};

export type DayShift = {
  id: string;
  start: string;
  end: string;
  minutes: number;
  /** Room name, or Float / Admin / Event, as saved on the shift. */
  label: string;
  kind: "room" | "float" | "admin" | "event";
  cover: { room: string; from: string; to: string } | null;
  /** Covering someone else's leave. */
  coveringFor: string | null;
  notes: string | null;
};

export type DayLeave = {
  id: string;
  type: string;
  cls: LeaveClass;
  status: string;
  /** Set for leave recorded with times; null for a whole day. */
  time: { start: string; end: string; minutes: number } | null;
  counted: boolean;
  /** Who's covering this leave that day, e.g. "Natasha Papps 8.30am–3pm". */
  coveredBy: string[];
};

export type HistoryDay = { date: string; shifts: DayShift[]; leave: DayLeave[]; rosteredMinutes: number };

export type HistoryWeek = {
  weekStart: string;
  /** "none" = no roster saved for that week. */
  status: "approved" | "draft" | "none";
  /** The days of this week that fall inside the chosen range. */
  from: string;
  to: string;
  partial: boolean;
  shiftCount: number;
  daysRostered: number;
  rosteredMinutes: number;
  paidLeave: Amount;
  unpaidLeave: Amount;
  otherLeave: Amount;
  days: HistoryDay[];
};

export type HistorySummary = {
  /** Approved weeks only. */
  rosteredMinutes: number;
  daysRostered: number;
  shiftCount: number;
  approvedWeeks: number;
  /** Draft weeks: listed, never in the totals above. */
  draftWeeks: number;
  draftMinutes: number;
  draftShiftCount: number;
  paidLeave: Amount;
  unpaidLeave: Amount;
  otherLeave: Amount;
  paidByType: Record<string, Amount>;
  /** Shifts exist only in draft weeks. */
  onlyDrafts: boolean;
};

export function buildRosterHistory({
  from,
  to,
  shifts,
  leave,
  rooms,
  weekStatuses = {},
  coversOfMyLeave = [],
}: {
  from: string;
  to: string;
  shifts: HistoryShiftInput[];
  leave: HistoryLeaveInput[];
  rooms: { id: string; name: string }[];
  /** Status of every saved roster week in the range, by Monday — so a week
   * where this person has no shifts still says whether a roster exists. */
  weekStatuses?: Record<string, "draft" | "approved">;
  /** Shifts other people work covering this person's leave. */
  coversOfMyLeave?: { leave_id: string | null; shift_date: string; name: string; start_time: string; end_time: string }[];
}): { summary: HistorySummary; weeks: HistoryWeek[] } {
  const floatRoomId = floatRoomIdOf(rooms);
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const inRange = shifts.filter((s) => s.shift_date >= from && s.shift_date <= to);
  const counted = leave.filter((l) => l.status !== "declined" && l.status !== "cancelled");

  const weeks: HistoryWeek[] = [];
  for (let monday = mondayOfDateString(from); monday <= to; monday = addDays(monday, 7)) {
    const weekFrom = monday < from ? from : monday;
    const sunday = addDays(monday, 6);
    const weekTo = sunday > to ? to : sunday;
    const weekShifts = inRange.filter((s) => s.shift_date >= weekFrom && s.shift_date <= weekTo);
    const status: HistoryWeek["status"] =
      weekStatuses[monday] ??
      (weekShifts.some((s) => s.week_status === "approved") ? "approved" : weekShifts.length ? "draft" : "none");

    // Every weekday in range, plus any weekend date that has a shift.
    const dates = new Set<string>();
    for (let d = weekFrom; d <= weekTo; d = addDays(d, 1)) if (isWeekday(d)) dates.add(d);
    weekShifts.forEach((s) => dates.add(s.shift_date));

    const days: HistoryDay[] = Array.from(dates)
      .sort()
      .map((date) => {
        const dayShifts: DayShift[] = weekShifts
          .filter((s) => s.shift_date === date)
          .sort((a, b) => a.start_time.localeCompare(b.start_time))
          .map((s) => {
            const a = shiftActivity(s, floatRoomId);
            const c = coverPeriod({ cover_start: s.cover_start ?? null, cover_end: s.cover_end ?? null });
            return {
              id: s.id,
              start: s.start_time.slice(0, 5),
              end: s.end_time.slice(0, 5),
              minutes: span(s.start_time, s.end_time),
              label: a.kind === "room" ? roomName.get(a.roomId) ?? "Room no longer listed" : ROLE_LABEL[a.kind],
              kind: a.kind,
              cover: c && s.cover_room_id ? { room: roomName.get(s.cover_room_id) ?? "a room", from: c.from, to: c.to } : null,
              coveringFor: s.covering_for_name ?? null,
              notes: s.notes,
            };
          });
        // A statutory or alternative holiday inside other leave is that
        // day's leave: the other leave isn't counted for it as well (0116).
        const onDay = isWeekday(date) ? counted.filter((l) => date >= l.start_date && date <= l.end_date) : [];
        const phDay = onDay.some((l) => l.status === "approved" && (l.leave_type === "stat_taken" || l.leave_type === "alt_taken"));
        const dayLeave: DayLeave[] = isWeekday(date)
          ? onDay
              .map((l) => ({
                id: l.id,
                type: l.leave_type,
                cls: leaveClass(l.leave_type),
                status: l.status,
                time:
                  l.start_time && l.end_time
                    ? { start: l.start_time.slice(0, 5), end: l.end_time.slice(0, 5), minutes: span(l.start_time, l.end_time) }
                    : null,
                counted: l.status === "approved" && leaveClass(l.leave_type) !== "not_leave" && (!phDay || l.leave_type === "stat_taken" || l.leave_type === "alt_taken"),
                coveredBy: coversOfMyLeave
                  .filter((c) => c.shift_date === date && (!c.leave_id || c.leave_id === l.id))
                  .map((c) => `${c.name} ${c.start_time.slice(0, 5)}–${c.end_time.slice(0, 5)}`),
              }))
          : [];
        return { date, shifts: dayShifts, leave: dayLeave, rosteredMinutes: dayShifts.reduce((n, s) => n + s.minutes, 0) };
      });

    const leaveTotal = (cls: LeaveClass) =>
      days.reduce(
        (acc, d) =>
          d.leave
            .filter((l) => l.counted && l.cls === cls)
            .reduce((a, l) => addAmount(a, l.time ? { days: 0, minutes: l.time.minutes } : { days: 1, minutes: 0 }), acc),
        zero()
      );

    weeks.push({
      weekStart: monday,
      status,
      from: weekFrom,
      to: weekTo,
      partial: weekFrom !== monday || weekTo < addDays(monday, 4),
      shiftCount: weekShifts.length,
      daysRostered: new Set(weekShifts.map((s) => s.shift_date)).size,
      rosteredMinutes: weekShifts.reduce((n, s) => n + span(s.start_time, s.end_time), 0),
      paidLeave: leaveTotal("paid"),
      unpaidLeave: leaveTotal("unpaid"),
      otherLeave: leaveTotal("other"),
      days,
    });
  }

  const approved = weeks.filter((w) => w.status === "approved");
  const drafts = weeks.filter((w) => w.status === "draft");
  const paidByType: Record<string, Amount> = {};
  weeks.forEach((w) =>
    w.days.forEach((d) =>
      d.leave
        .filter((l) => l.counted && l.cls === "paid")
        .forEach((l) => {
          paidByType[l.type] = addAmount(paidByType[l.type] ?? zero(), l.time ? { days: 0, minutes: l.time.minutes } : { days: 1, minutes: 0 });
        })
    )
  );

  const summary: HistorySummary = {
    rosteredMinutes: approved.reduce((n, w) => n + w.rosteredMinutes, 0),
    daysRostered: approved.reduce((n, w) => n + w.daysRostered, 0),
    shiftCount: approved.reduce((n, w) => n + w.shiftCount, 0),
    approvedWeeks: approved.length,
    draftWeeks: drafts.length,
    draftMinutes: drafts.reduce((n, w) => n + w.rosteredMinutes, 0),
    draftShiftCount: drafts.reduce((n, w) => n + w.shiftCount, 0),
    paidLeave: weeks.reduce((a, w) => addAmount(a, w.paidLeave), zero()),
    unpaidLeave: weeks.reduce((a, w) => addAmount(a, w.unpaidLeave), zero()),
    otherLeave: weeks.reduce((a, w) => addAmount(a, w.otherLeave), zero()),
    paidByType,
    onlyDrafts: approved.every((w) => w.shiftCount === 0) && drafts.some((w) => w.shiftCount > 0),
  };

  return { summary, weeks: weeks.reverse() };
}

// ---------------------------------------------------------------------------
// Which dates the tab shows.
// ---------------------------------------------------------------------------

export type HistoryRangeKey = "4w" | "month" | "custom";
export type HistoryRange = { key: HistoryRangeKey; from: string; to: string; openWeek: string | null; note: string | null };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v: string | undefined): v is string => {
  if (!v || !ISO.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const MAX_DAYS = 366;

/** Last 4 weeks = this week and the three before it (Monday to Sunday).
 * This month = the 1st to the last day of the current month. Custom = any
 * from/to (up to a year). `week` (from the roster's name link) shows that
 * one roster week, opened. */
export function resolveHistoryRange(
  params: { rh?: string; from?: string; to?: string; week?: string },
  today: string
): HistoryRange {
  if (validDate(params.week) && !params.rh) {
    const monday = mondayOfDateString(params.week);
    return { key: "custom", from: monday, to: addDays(monday, 6), openWeek: monday, note: null };
  }
  if (params.rh === "month") {
    const [y, m] = today.split("-").map(Number);
    const first = `${y}-${String(m).padStart(2, "0")}-01`;
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return { key: "month", from: first, to: last, openWeek: null, note: null };
  }
  if (params.rh === "custom" && validDate(params.from) && validDate(params.to)) {
    let [from, to] = params.from <= params.to ? [params.from, params.to] : [params.to, params.from];
    let note: string | null = null;
    if (addDays(from, MAX_DAYS - 1) < to) {
      from = addDays(to, -(MAX_DAYS - 1));
      note = "Custom ranges go back up to a year, so this shows the last year of the dates you chose.";
    }
    return { key: "custom", from, to, openWeek: null, note };
  }
  const monday = mondayOfDateString(today);
  return {
    key: "4w",
    from: addDays(monday, -21),
    to: addDays(monday, 6),
    openWeek: null,
    note: params.rh === "custom" ? "Choose both a start and end date for a custom range." : null,
  };
}
