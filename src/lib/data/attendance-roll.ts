import "server-only";
import { isBookedSession, sessionProblem } from "@/lib/booking-times";
import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { getRosterRooms } from "@/lib/data/roster";
import { HOME_ROOM_NAMES } from "@/lib/data/home";
import { WEEKDAYS, type Weekday } from "@/lib/constants";
import { hasStarted, startsByWeekEnd } from "@/lib/attending";
import { addDays, formatShortDate } from "@/lib/utils";

// Re-exported under this module's existing names so every caller that was
// already importing AttendanceWeekday/ATTENDANCE_WEEKDAYS from here keeps
// working unchanged — the actual list now lives in lib/constants.ts (which
// has no "server-only" import) so a client component like
// StaffAvailabilityForm can use the same 5 rows without pulling this
// server-only module in too.
export type AttendanceWeekday = Weekday;
export const ATTENDANCE_WEEKDAYS = WEEKDAYS;

export type AttendanceRollChild = {
  id: string;
  full_name: string;
  /** `toCheck` is set when the saved times can't be counted (e.g. a
   * finish at or before the start) — shown on the roll, not counted. */
  days: Record<AttendanceWeekday, { start: string | null; end: string | null; toCheck: boolean }>;
  notes: string | null;
  tbc: boolean;
};

export type AttendanceRollRoom = {
  id: string;
  name: string;
  color: string;
  children: AttendanceRollChild[];
  bookedTotals: Record<AttendanceWeekday, number>;
};

type ScheduleRow = {
  child_id: string;
  mon_start: string | null;
  mon_end: string | null;
  tue_start: string | null;
  tue_end: string | null;
  wed_start: string | null;
  wed_end: string | null;
  thu_start: string | null;
  thu_end: string | null;
  fri_start: string | null;
  fri_end: string | null;
  notes: string | null;
  tbc: boolean;
};

/**
 * One booked-sessions roll per room (Tainui / Ohinemuri / Pukewa — the same
 * three classrooms the Home dashboard and Roster ratios use; "Float" is a
 * relief-staff pool, not a room with its own enrolled children, so it's
 * left out here the same way it is there).
 *
 * This shows each active child's *regular booked* days/times — exactly the
 * same `child_enrolled_schedule` data that Roster ratios and the Weekly
 * Hours page's "Estimated" rows already read. Nothing new is stored here,
 * and editing a child's schedule on their profile is reflected the next
 * time this page loads. It does NOT reflect one-off changes for a specific
 * week (an extra day, a confirmed absence, a room transition taking effect
 * partway through the week) — those aren't tracked as structured data
 * anywhere in the app yet, so nothing here is invented to fill that gap.
 * The Notes column shows a child's `child_enrolled_schedule.notes` when one
 * is set (e.g. "No sleeps") — set it from the child's profile — and is
 * otherwise left blank for staff to write one-off changes in by hand. A
 * child flagged TBC on their profile shows "TBC" in place of their times
 * here and is left out of the daily booked totals, without losing whatever
 * times are already on file underneath.
 *
 * `roomId` optionally narrows this to a single room (e.g. for printing just
 * Tainui) — omit it for every room, which is still the default everywhere
 * this was already used before the room filter existed.
 */
export async function getAttendanceRoll(roomId?: string, weekStart?: string): Promise<AttendanceRollRoom[]> {
  const supabase = createClient();

  const [rooms, allChildren] = await Promise.all([getRosterRooms(), getChildrenList({ status: "active" })]);
  // For a given week, children who haven't started by the Friday aren't on
  // the roll, and a child starting mid-week is booked from their start date.
  const children = weekStart ? allChildren.filter((c) => startsByWeekEnd(c.start_date, weekStart)) : allChildren;

  const childIds = children.map((c) => c.id);
  const { data: scheduleRows } =
    childIds.length > 0
      ? await supabase
          .from("child_enrolled_schedule")
          .select(
            "child_id, mon_start, mon_end, tue_start, tue_end, wed_start, wed_end, thu_start, thu_end, fri_start, fri_end, notes, tbc"
          )
          .in("child_id", childIds)
      : { data: [] as ScheduleRow[] };

  const scheduleByChildId = new Map((scheduleRows ?? []).map((r) => [(r as ScheduleRow).child_id, r as ScheduleRow]));

  return rooms
    .filter((r) => HOME_ROOM_NAMES.includes(r.name) && (!roomId || r.id === roomId))
    .sort((a, b) => HOME_ROOM_NAMES.indexOf(a.name) - HOME_ROOM_NAMES.indexOf(b.name))
    .map((room) => {
      const roomChildren: AttendanceRollChild[] = children
        .filter((c) => c.room_id === room.id)
        .map((c) => {
          const schedule = scheduleByChildId.get(c.id);
          const startsThisWeek = weekStart && c.start_date && !hasStarted(c.start_date, weekStart) ? c.start_date : null;
          const days = Object.fromEntries(
            ATTENDANCE_WEEKDAYS.map((d, i) => [
              d.key,
              (() => {
                if (weekStart && !hasStarted(c.start_date, addDays(weekStart, i))) return { start: null, end: null, toCheck: false };
                const start = (schedule?.[`${d.key}_start` as keyof ScheduleRow] as string | null | undefined) ?? null;
                const end = (schedule?.[`${d.key}_end` as keyof ScheduleRow] as string | null | undefined) ?? null;
                return { start, end, toCheck: sessionProblem(start, end) !== null };
              })(),
            ])
          ) as AttendanceRollChild["days"];
          return {
            id: c.id,
            full_name: c.full_name,
            days,
            notes: [startsThisWeek ? `Starts ${formatShortDate(startsThisWeek)}` : null, schedule?.notes ?? null].filter(Boolean).join(" · ") || null,
            tbc: schedule?.tbc ?? false,
          };
        });

      const bookedTotals = Object.fromEntries(
        ATTENDANCE_WEEKDAYS.map((d) => [
          d.key,
          // TBC children are left out of the booked total — their hours
          // aren't confirmed, so they shouldn't be counted as booked yet.
          // Sessions with times to check aren't counted — the same rule as
          // the Roster, Attendance and fee estimates.
          roomChildren.filter((c) => !c.tbc && isBookedSession(c.days[d.key].start, c.days[d.key].end)).length,
        ])
      ) as Record<AttendanceWeekday, number>;

      return {
        id: room.id,
        name: room.name,
        color: room.color,
        children: roomChildren,
        bookedTotals,
      };
    });
}
