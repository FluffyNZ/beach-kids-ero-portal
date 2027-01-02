// On call (0165): someone who can be rung to come in, but isn't working yet.
// Kept apart from shifts on purpose, so it can never add to hours, wages,
// room cover, ratios or payroll. When they're called in they get an ordinary
// shift, and that shift is what counts. Pure and client-safe.

import { isAbsenceType } from "@/lib/public-holiday-leave";
import { formatTime } from "@/lib/utils";

export type OnCall = { id: string; staff_id: string; on_date: string; start_time: string | null; end_time: string | null; notes: string | null };
export type OnCallReadState = "ready" | "missing" | "error";

type Times = { start: string | null; end: string | null };
type ShiftLike = { staff_id: string; shift_date: string; start_time: string; end_time: string };
type LeaveLike = { staff_id: string; leave_type?: string | null; status?: string; start_date: string; end_date: string; start_time: string | null; end_time: string | null };

const t5 = (t: string) => t.slice(0, 5);
/** No times on either side means all day, which overlaps everything. */
const overlaps = (a: Times, b: Times) => !a.start || !a.end || !b.start || !b.end || (t5(a.start) < t5(b.end) && t5(a.end) > t5(b.start));

/** "All day", or "7.30am–12pm". */
export const onCallTime = (o: Pick<OnCall, "start_time" | "end_time">) => (o.start_time && o.end_time ? `${formatTime(o.start_time)}–${formatTime(o.end_time)}` : "All day");

const shiftDuring = (shifts: ShiftLike[], staffId: string, date: string, times: Times) =>
  shifts.find((s) => s.staff_id === staffId && s.shift_date === date && overlaps(times, { start: s.start_time, end: s.end_time })) ?? null;

const awayDuring = (leave: LeaveLike[], staffId: string, date: string, times: Times) =>
  leave.some((l) => l.staff_id === staffId && (l.status ?? "approved") === "approved" && isAbsenceType(l.leave_type) && date >= l.start_date && date <= l.end_date && overlaps(times, { start: l.start_time, end: l.end_time }));

/** Why someone can't be put on call then, or null when they can. */
export function onCallProblem(x: { staffId: string; name: string; date: string; start: string | null; end: string | null; shifts: ShiftLike[]; leave: LeaveLike[]; closed: boolean }): string | null {
  if (Boolean(x.start) !== Boolean(x.end)) return "Enter both a start and a finish time, or choose All day.";
  if (x.start && x.end && t5(x.end) <= t5(x.start)) return "The finish time must be after the start time.";
  if (x.closed) return "The centre is closed that day.";
  const times = { start: x.start, end: x.end };
  if (awayDuring(x.leave, x.staffId, x.date, times)) return `${x.name} has approved leave or time off then.`;
  const shift = shiftDuring(x.shifts, x.staffId, x.date, times);
  if (shift) return `${x.name} is already rostered ${formatTime(shift.start_time)}–${formatTime(shift.end_time)} that day.${x.start ? "" : " Choose set times outside that shift."}`;
  return null;
}

export type OnCallStatus = "on_call" | "called_in" | "away" | "closed";

/** Where a saved on call day stands now. A shift at the same time means
 * they've been called in; take the shift off and they're on call again. */
export function onCallStatus(o: OnCall, x: { shifts: ShiftLike[]; leave: LeaveLike[]; closed: boolean }): OnCallStatus {
  const times = { start: o.start_time, end: o.end_time };
  if (x.closed) return "closed";
  if (awayDuring(x.leave, o.staff_id, o.on_date, times)) return "away";
  return shiftDuring(x.shifts, o.staff_id, o.on_date, times) ? "called_in" : "on_call";
}

/** True when these hours fall inside the time they're on call. */
export const onCallCovers = (o: Pick<OnCall, "start_time" | "end_time">, start: string, end: string) => !o.start_time || !o.end_time || (t5(o.start_time) <= t5(start) && t5(o.end_time) >= t5(end));
