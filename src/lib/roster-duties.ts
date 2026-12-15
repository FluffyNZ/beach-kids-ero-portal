// Opening and closing cover: who is rostered to open and close the centre
// on a date, and whether that's at least the minimum (2 each). Pure, so the
// roster grid and its printout use the same rules.
//
//   - Opening and closing times come from Settings → Usual opening hours,
//     narrowed by Calendar reduced hours or a part-day closure on that date
//     (lib/staff-availability centreHoursOn). A closed day needs nobody.
//   - An opener has a shift that starts at or before opening time; a closer
//     has one that finishes at or after closing time. One person can be both.
//   - Room and Float shifts count. Admin and Event shifts don't, the same
//     as for room staffing.
//   - Anyone on approved leave at that moment doesn't count, even if their
//     shift is still on the roster (e.g. cover not arranged yet).

import { centreHoursOn, type CentreHours } from "@/lib/staff-availability";
import { shiftActivity } from "@/lib/roster-activity";
import type { CentreDay } from "@/lib/centre-days";
import type { RosterShift, StaffLeave } from "@/lib/types";

export const MIN_OPENERS = 2;
export const MIN_CLOSERS = 2;

type ShiftLike = Pick<RosterShift, "id" | "staff_id" | "shift_date" | "start_time" | "end_time" | "room_id" | "notes"> & { role?: RosterShift["role"] };
type LeaveLike = Pick<StaffLeave, "staff_id" | "status" | "start_date" | "end_date" | "start_time" | "end_time"> & { leave_type?: string };

export type DutyDay =
  | { state: "closed"; reason: string }
  | { state: "no_hours" }
  | {
      state: "open";
      opens: string;
      closes: string;
      /** Staff ids, in shift order, one entry per person. */
      openers: string[];
      closers: string[];
      openShort: number;
      closeShort: number;
    };

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");

function onLeaveAt(leave: LeaveLike[], staffId: string, date: string, time: string): boolean {
  return leave.some((l) => {
    if (l.staff_id !== staffId || l.status !== "approved" || l.leave_type === "ph_worked" || date < l.start_date || date > l.end_date) return false;
    if (!l.start_time || !l.end_time) return true;
    return hhmm(l.start_time) <= time && time < hhmm(l.end_time);
  });
}

export function dutyDay({
  date,
  shifts,
  leave,
  centreDay,
  usualHours,
  floatRoomId,
}: {
  date: string;
  /** Any shifts; only this date's are used. */
  shifts: ShiftLike[];
  leave: LeaveLike[];
  centreDay?: CentreDay;
  usualHours: CentreHours;
  floatRoomId: string | null;
}): DutyDay {
  const hours = centreHoursOn(centreDay, usualHours, date);
  if (hours.closed) return { state: "closed", reason: hours.closed };
  if (!hours.opens || !hours.closes) return { state: "no_hours" };
  const opens = hours.opens;
  const closes = hours.closes;

  const counted = shifts
    .filter((s) => s.shift_date === date)
    .filter((s) => {
      const kind = shiftActivity(s, floatRoomId).kind;
      return kind === "room" || kind === "float";
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time) || a.end_time.localeCompare(b.end_time));

  const openers: string[] = [];
  const closers: string[] = [];
  for (const s of counted) {
    const start = hhmm(s.start_time);
    const end = hhmm(s.end_time);
    if (start <= opens && end > opens && !onLeaveAt(leave, s.staff_id, date, opens) && !openers.includes(s.staff_id)) openers.push(s.staff_id);
    // Closing: on site at the last minute before close.
    if (end >= closes && start < closes && !onLeaveAt(leave, s.staff_id, date, closesMinusOne(closes)) && !closers.includes(s.staff_id)) closers.push(s.staff_id);
  }
  return {
    state: "open",
    opens,
    closes,
    openers,
    closers,
    openShort: Math.max(0, MIN_OPENERS - openers.length),
    closeShort: Math.max(0, MIN_CLOSERS - closers.length),
  };
}

function closesMinusOne(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const total = h * 60 + m - 1;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
