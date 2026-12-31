import { overlayBookingChanges } from "@/lib/data/booking-changes";
import "server-only";
import { isBookedSession, sessionProblem } from "@/lib/booking-times";
import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { getRosterRooms } from "@/lib/data/roster";
import { HOME_ROOM_NAMES } from "@/lib/data/home";
import { WEEKDAYS, type Weekday } from "@/lib/constants";
import { getAwayRanges } from "@/lib/data/time-away";
import { isAwayOn } from "@/lib/time-away";
import { hasStarted, startsByWeekEnd } from "@/lib/attending";
import { addDays, formatShortDate, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { getDayStatuses } from "@/lib/data/day-status";
import { isClosedKind, type DayStatusKind } from "@/lib/day-status";
import { bookingOverlapsOpenHours, timeToMinutes } from "@/lib/expected-roll";
import { getRoomCombinations } from "@/lib/data/room-combinations";
import { combinationFor, isCombinedOn, mergeRoomGroups } from "@/lib/room-combinations";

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
  days: Record<
    AttendanceWeekday,
    {
      start: string | null;
      end: string | null;
      toCheck: boolean;
      /** The centre is closed that day (closure or statutory holiday). */
      closed?: boolean;
      /** Reduced hours that day and this booking is entirely outside them. */
      outsideHours?: boolean;
      /** Planned time away (0114): booked, but the family said they'll be away. */
      away?: boolean;
    }
  >;
  notes: string | null;
  tbc: boolean;
  /** On a combined sheet (0115): the child's own room. */
  roomName?: string;
};

export type AttendanceRollRoom = {
  id: string;
  name: string;
  color: string;
  children: AttendanceRollChild[];
  bookedTotals: Record<AttendanceWeekday, number>;
  /** Closed or reduced-hours days this week, for the column headings. */
  dayStatus?: Partial<Record<AttendanceWeekday, { kind: DayStatusKind; label: string }>>;
  /** Combined rooms (0115) on some days: "With Ohinemuri, in Pukewa". */
  combinedDays?: Partial<Record<AttendanceWeekday, string>>;
  /** A combined sheet for the whole week: where the group is. */
  combinedNote?: string;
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

  const [rooms, allChildren, statuses, awayRanges, combos] = await Promise.all([
    getRosterRooms(),
    getChildrenList({ status: "active" }),
    // Closures, statutory holidays and reduced hours for the week (same as the Roster).
    weekStart ? getDayStatuses(weekStart, addDays(weekStart, 4)).catch(() => null) : Promise.resolve(null),
    weekStart ? getAwayRanges(weekStart, addDays(weekStart, 4)).catch(() => []) : Promise.resolve([]),
    weekStart ? getRoomCombinations(weekStart, addDays(weekStart, 4)).catch(() => []) : Promise.resolve([]),
  ]);
  const roomNameOf = (id: string) => rooms.find((r) => r.id === id)?.name ?? "Room";
  const dayOf = (i: number) => (weekStart && statuses ? statuses.statuses[addDays(weekStart, i)] : undefined);
  const centreDayOf = (i: number) => (weekStart && statuses ? statuses.centreDays[addDays(weekStart, i)] : undefined);
  const dayStatus = Object.fromEntries(
    ATTENDANCE_WEEKDAYS.map((d, i) => [d.key, dayOf(i)]).filter(([, s]) => s && (s as { label: string | null }).label).map(([k, s]) => [k, { kind: (s as any).kind, label: (s as any).label }])
  ) as AttendanceRollRoom["dayStatus"];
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

  // 0163: a booking change scheduled to start by the end of this week is shown from that week.
  const shownRows = await overlayBookingChanges(supabase as any, (scheduleRows ?? []) as any[], addDays(weekStart ?? mondayOfDateString(nzTodayDateString()), 4));
  const scheduleByChildId = new Map(shownRows.map((r) => [(r as ScheduleRow).child_id, r as ScheduleRow]));

  const sheets: AttendanceRollRoom[] = rooms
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
                const st = dayOf(i);
                if (st && isClosedKind(st.kind)) return { start: null, end: null, toCheck: false, closed: true };
                const start = (schedule?.[`${d.key}_start` as keyof ScheduleRow] as string | null | undefined) ?? null;
                const end = (schedule?.[`${d.key}_end` as keyof ScheduleRow] as string | null | undefined) ?? null;
                const toCheck = sessionProblem(start, end) !== null;
                // Reduced hours: a booking wholly outside the open hours isn't expected.
                const s = timeToMinutes(start);
                const e = timeToMinutes(end);
                const outsideHours = st?.kind === "reduced" && !toCheck && s !== null && e !== null && !bookingOverlapsOpenHours({ startMin: s, endMin: e }, centreDayOf(i));
                const away = Boolean(weekStart) && awayRanges.some((r) => r.childId === c.id && isAwayOn(r, addDays(weekStart!, i)));
                return { start, end, toCheck, ...(outsideHours ? { outsideHours: true } : {}), ...(away ? { away: true } : {}) };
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
          roomChildren.filter((c) => !c.tbc && !c.days[d.key].outsideHours && !c.days[d.key].away && isBookedSession(c.days[d.key].start, c.days[d.key].end)).length,
        ])
      ) as Record<AttendanceWeekday, number>;

      // Combined rooms on some of this week's days.
      const combinedDays = weekStart
        ? (Object.fromEntries(
            ATTENDANCE_WEEKDAYS.map((d, i) => {
              const st = dayOf(i);
              const c = st && isClosedKind(st.kind) ? null : combinationFor(combos, room.id, addDays(weekStart, i));
              if (!c) return [d.key, null];
              const others = c.roomIds.filter((id) => id !== room.id).map(roomNameOf).join(" + ");
              return [d.key, c.hostRoomId === room.id ? `With ${others}, in ${room.name}` : `With ${others}, in ${roomNameOf(c.hostRoomId)}`];
            }).filter(([, v]) => v)
          ) as AttendanceRollRoom["combinedDays"])
        : undefined;

      return {
        id: room.id,
        name: room.name,
        color: room.color,
        children: roomChildren,
        bookedTotals,
        dayStatus,
        ...(combinedDays && Object.keys(combinedDays).length ? { combinedDays } : {}),
      };
    });

  // Combined for every open day of the week: one sheet for the group, with
  // each child's own room beside their name.
  if (!weekStart) return sheets;
  const openDates = ATTENDANCE_WEEKDAYS.map((_, i) => i).filter((i) => !(dayOf(i) && isClosedKind(dayOf(i)!.kind))).map((i) => addDays(weekStart, i));
  const wholeWeek = combos.filter((c) => openDates.length > 0 && openDates.every((d) => isCombinedOn(c, d)));
  return mergeRoomGroups(sheets, wholeWeek, (r) => (r.combinedNote ? null : r.id), (members, c) => ({
    id: members[0].id,
    name: members.map((m) => m.name).join(" + "),
    color: members[0].color,
    children: members.flatMap((m) => m.children.map((ch) => ({ ...ch, roomName: m.name }))).sort((a, b) => a.full_name.localeCompare(b.full_name)),
    bookedTotals: Object.fromEntries(ATTENDANCE_WEEKDAYS.map((d) => [d.key, members.reduce((n, m) => n + m.bookedTotals[d.key], 0)])) as Record<AttendanceWeekday, number>,
    dayStatus,
    combinedNote: `Together in ${roomNameOf(c.hostRoomId)} all week`,
  }));
}
