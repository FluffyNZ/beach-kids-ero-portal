import { overlayBookingChanges } from "@/lib/data/booking-changes";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getRosterRooms } from "@/lib/data/roster";
import { classifyAgeGroup } from "@/lib/age";
import { addDays } from "@/lib/utils";
import { hasStarted } from "@/lib/attending";
import { minAdults } from "@/lib/ratios";
import type { CentreDay } from "@/lib/centre-days";
import { getAwayRanges } from "@/lib/data/time-away";
import { awayOn } from "@/lib/time-away";
import { getRoomCombinations } from "@/lib/data/room-combinations";
import { combinationsOn, mergeRolls } from "@/lib/room-combinations";
import { buildRoll, RATIO_SNAPSHOT_TIMES, timeToMinutes, type BookedChild, type RoomDayRoll } from "@/lib/expected-roll";

export { RATIO_SNAPSHOT_TIMES };
export type { RoomDayRoll, RoomTimeSnapshot } from "@/lib/expected-roll";

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri";

export const WEEKDAYS: { key: Weekday; label: string }[] = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
];


type ChildRow = {
  id: string;
  full_name: string;
  room_id: string | null;
  age_years: number | null;
  age_months: number | null;
  age_as_of: string | null;
  date_of_birth: string | null;
};

type ScheduleRow = { child_id: string; start: string | null; end: string | null };

/** The expected roll per room and the expected under-2/over-2 headcount at
 * each ratio snapshot time for a weekday — built from each active child's
 * room assignment, their regular enrolled schedule for that weekday, and
 * their most recently recorded age projected forward to `asOfDate`.
 *
 * Pass that date's `centreDay` (from the Calendar / Settings / public
 * holidays) to count a real date: closed and statutory-holiday days are 0,
 * reduced-hours days count bookings that overlap the open hours. Without
 * one it's a normal week. Sick days and casual bookings aren't tracked. */
export async function getWeekdayRoomRoll(weekday: Weekday, asOfDate: Date = new Date(), centreDay?: CentreDay, date?: string, onReadError?: () => void): Promise<RoomDayRoll[]> {
  const supabase = createClient();
  const startCol = `${weekday}_start`;
  const endCol = `${weekday}_end`;

  const [{ data: childRows, error: childError }, { data: scheduleRowsNow, error: scheduleError }, rooms, awayRanges] = await Promise.all([
    supabase
      .from("children")
      .select("id, full_name, room_id, age_years, age_months, age_as_of, date_of_birth, start_date")
      .eq("status", "active"),
    supabase.from("child_enrolled_schedule").select(`child_id, ${startCol}, ${endCol}`),
    getRosterRooms(),
    // Planned time away (0114): on a real date, those children aren't expected.
    date ? getAwayRanges(date, date, supabase, onReadError).catch(() => (onReadError?.(), [])) : Promise.resolve([]),
  ]);
  // Counts carry on with what could be read; a caller that must not show a part count can ask to be told.
  if (childError || scheduleError) onReadError?.();
  // 0163: on a real date, a booking change that has started by then counts.
  const scheduleRows = date ? await overlayBookingChanges(supabase as any, (scheduleRowsNow ?? []) as any[], date, onReadError) : scheduleRowsNow;
  const away = date ? awayOn(awayRanges, date) : new Set<string>();

  const scheduleByChild = new Map<string, ScheduleRow>();
  (scheduleRows ?? []).forEach((row: any) => {
    scheduleByChild.set(row.child_id, { child_id: row.child_id, start: row[startCol], end: row[endCol] });
  });

  const enrichedByRoom = new Map<string | null, BookedChild[]>();

  for (const c of (childRows ?? []) as ChildRow[]) {
    // On a real date, a child who hasn't started yet isn't expected.
    if (date && !hasStarted((c as ChildRow & { start_date?: string | null }).start_date, date)) continue;
    if (away.has(c.id)) continue;
    const sched = scheduleByChild.get(c.id);
    const startMin = timeToMinutes(sched?.start);
    const endMin = timeToMinutes(sched?.end);
    if (startMin === null || endMin === null || endMin <= startMin) continue; // not enrolled this weekday

    const { group, borderline } = classifyAgeGroup(c.date_of_birth, c.age_years, c.age_months, c.age_as_of, asOfDate);
    const bucketKey = c.room_id ?? null;
    const list = enrichedByRoom.get(bucketKey) ?? [];
    list.push({ id: c.id, full_name: c.full_name, startMin, endMin, group, borderline });
    enrichedByRoom.set(bucketKey, list);
  }

  // Settling visits that day (0146): children coming for a visit are here and count for staffing,
  // at their visit times (the actual times once recorded). Never a booking; nothing about fees or hours.
  // Only manager and admin logins can read them; for anyone else this adds nothing.
  if (date) {
    const counted = new Set(Array.from(enrichedByRoom.values()).flat().map((k) => k.id));
    for (const v of await settlingVisitorsOn(supabase, date, asOfDate, onReadError).catch(() => (onReadError?.(), []))) {
      if (counted.has(v.child.id)) continue;
      const list = enrichedByRoom.get(v.roomId) ?? [];
      list.push(v.child);
      enrichedByRoom.set(v.roomId, list);
      counted.add(v.child.id);
    }
  }

  const rolls = rooms.map((room) =>
    buildRoll({ id: room.id, name: room.name, color: room.color }, enrichedByRoom.get(room.id) ?? [], centreDay)
  );

  const unassigned = enrichedByRoom.get(null) ?? [];
  if (unassigned.length > 0) {
    rolls.push(buildRoll(null, unassigned, centreDay));
  }

  return rolls;
}

/** Children here for a settling visit on a date, with the times they're expected (or were here). */
async function settlingVisitorsOn(supabase: any, date: string, asOfDate: Date, onReadError?: () => void): Promise<Array<{ roomId: string | null; child: BookedChild }>> {
  const { data: visits, error } = await supabase
    .from("child_settling_visits")
    .select("child_id, start_time, end_time, arrived_at, left_at, status")
    .eq("visit_date", date)
    .in("status", ["planned", "confirmed", "attended"]);
  if (error) onReadError?.();
  if (error || !visits?.length) return [];
  const ids = Array.from(new Set((visits as any[]).map((v) => v.child_id)));
  const { data: kids, error: kidsError } = await supabase.from("children").select("id, full_name, room_id, status, age_years, age_months, age_as_of, date_of_birth").in("id", ids);
  if (kidsError) onReadError?.();
  const byId = new Map(((kids ?? []) as any[]).filter((k) => k.status !== "left").map((k) => [k.id, k]));
  const out: Array<{ roomId: string | null; child: BookedChild }> = [];
  for (const v of visits as any[]) {
    const k = byId.get(v.child_id);
    if (!k) continue;
    const attended = v.status === "attended";
    const startMin = timeToMinutes(attended && v.arrived_at ? v.arrived_at : v.start_time);
    const endMin = timeToMinutes(attended && v.left_at ? v.left_at : v.end_time);
    if (startMin === null || endMin === null || endMin <= startMin) continue;
    const { group, borderline } = classifyAgeGroup(k.date_of_birth, k.age_years, k.age_months, k.age_as_of, asOfDate);
    out.push({ roomId: k.room_id ?? null, child: { id: k.id, full_name: k.full_name, startMin, endMin, group, borderline, visiting: true } });
  }
  return out;
}

/** Minimum adults for the children present: the Schedule 2 table for an
 * all-day centre (see lib/ratios.ts, the one place the rule lives). */
export function minStaffRequired(under2: number, over2: number): number {
  return minAdults(under2, over2);
}

export type WeekdayRatioCell = {
  enrolledTotal: number;
  enrolledUnder2: number;
  enrolledOver2: number;
  /** The highest "min. staff" figure across the day's four ratio snapshot
   * times — the tightest moment of that day, not an average. */
  peakMinStaff: number;
  /** Combined rooms (0115): this room is with others that day, counted as
   * one group in the host room. `peakMinStaff` here is the group's. */
  combined?: { label: string; hostRoomId: string; hostName: string; roomIds: string[]; roomNames: string[]; peakMinStaff: number };
};

export type RoomWeekRatioRow = {
  room: { id: string; name: string; color: string } | null;
  cells: Record<Weekday, WeekdayRatioCell>;
};

const EMPTY_CELL: WeekdayRatioCell = { enrolledTotal: 0, enrolledUnder2: 0, enrolledOver2: 0, peakMinStaff: 0 };

function emptyWeekCells(): Record<Weekday, WeekdayRatioCell> {
  return { mon: EMPTY_CELL, tue: EMPTY_CELL, wed: EMPTY_CELL, thu: EMPTY_CELL, fri: EMPTY_CELL };
}

function cellFromRoll(roll: RoomDayRoll): WeekdayRatioCell {
  const peakMinStaff = roll.snapshots.reduce(
    (max, s) => Math.max(max, minStaffRequired(s.under2, s.over2)),
    0
  );
  return {
    enrolledTotal: roll.enrolledTotal,
    enrolledUnder2: roll.enrolledUnder2,
    enrolledOver2: roll.enrolledOver2,
    peakMinStaff,
  };
}

/** A condensed, Mon–Fri view of the same expected roll `getWeekdayRoomRoll`
 * computes one day at a time — one row per room, one column per weekday —
 * meant to sit directly under the staff roster grid. `centreRow` is the
 * whole-centre figure per day: for enrolment it's a simple sum across
 * rooms, but `peakMinStaff` is computed from the centre-wide under-2/over-2
 * totals at each snapshot time (not by summing each room's own peak, which
 * could overstate a moment that never actually happens on the same day). */
export async function getWeekRoomRatioSummary(week?: {
  /** Monday of the week shown. */
  weekStartDate: string;
  /** That week's closed / reduced days (lib/data/day-status). */
  centreDays: Record<string, CentreDay>;
}, onReadError?: () => void): Promise<{
  rows: RoomWeekRatioRow[];
  centreRow: Record<Weekday, WeekdayRatioCell>;
}> {
  const weekdayKeys = WEEKDAYS.map((w) => w.key);
  const [rollsByWeekday, rooms, combos] = await Promise.all([
    Promise.all(
      weekdayKeys.map((wd, i) =>
        week ? getWeekdayRoomRoll(wd, new Date(), week.centreDays[addDays(week.weekStartDate, i)], addDays(week.weekStartDate, i), onReadError) : getWeekdayRoomRoll(wd, undefined, undefined, undefined, onReadError)
      )
    ),
    getRosterRooms(),
    week ? getRoomCombinations(week.weekStartDate, addDays(week.weekStartDate, 4)).catch(() => []) : Promise.resolve([]),
  ]);

  const rowByRoomId = new Map<string, RoomWeekRatioRow>();
  rooms.forEach((r) => {
    rowByRoomId.set(r.id, { room: { id: r.id, name: r.name, color: r.color }, cells: emptyWeekCells() });
  });
  let unassignedRow: RoomWeekRatioRow | null = null;

  const centreRow = emptyWeekCells();

  weekdayKeys.forEach((wd, i) => {
    const rolls = rollsByWeekday[i];

    rolls.forEach((roll) => {
      const cell = cellFromRoll(roll);
      if (roll.room) {
        const row = rowByRoomId.get(roll.room.id);
        if (row) row.cells[wd] = cell;
      } else if (cell.enrolledTotal > 0) {
        if (!unassignedRow) unassignedRow = { room: null, cells: emptyWeekCells() };
        unassignedRow.cells[wd] = cell;
      }
    });

    // Combined rooms that day: each member room's cell carries the group.
    if (week) {
      mergeRolls(rolls, combinationsOn(combos, addDays(week.weekStartDate, i))).forEach((g) => {
        if (!g.combined) return;
        const groupPeak = cellFromRoll(g).peakMinStaff;
        const label = `${g.combined.roomNames.join(" + ")} (in ${g.combined.hostName})`;
        g.combined.roomIds.forEach((id) => {
          const row = rowByRoomId.get(id);
          if (row) row.cells[wd] = { ...row.cells[wd], combined: { label, hostRoomId: g.combined!.hostRoomId, hostName: g.combined!.hostName, roomIds: g.combined!.roomIds, roomNames: g.combined!.roomNames, peakMinStaff: groupPeak } };
        });
      });
    }

    const perTimeMinStaff = RATIO_SNAPSHOT_TIMES.map((_, timeIdx) => {
      const under2 = rolls.reduce((s, r) => s + r.snapshots[timeIdx].under2, 0);
      const over2 = rolls.reduce((s, r) => s + r.snapshots[timeIdx].over2, 0);
      return minStaffRequired(under2, over2);
    });

    centreRow[wd] = {
      enrolledTotal: rolls.reduce((s, r) => s + r.enrolledTotal, 0),
      enrolledUnder2: rolls.reduce((s, r) => s + r.enrolledUnder2, 0),
      enrolledOver2: rolls.reduce((s, r) => s + r.enrolledOver2, 0),
      peakMinStaff: Math.max(0, ...perTimeMinStaff),
    };
  });

  const rows = Array.from(rowByRoomId.values());
  if (unassignedRow) rows.push(unassignedRow);

  return { rows, centreRow };
}
