import "server-only";
// Roster → Hours & pay (0117). Reads only.
import { createClient } from "@/lib/supabase/server";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { addDays } from "@/lib/utils";
import { AVAILABILITY_WEEKDAYS, patternDay, patternWeekFor, weekdayKey } from "@/lib/staff-availability";
import { paidHoursForDay, suggestPaidHours } from "@/lib/public-holiday-leave";
import { payWeek, sumWeeks, WEEKDAY_KEYS, type ConfirmedHours, type PayWeek } from "@/lib/payroll-week";
import type { StaffAvailability } from "@/lib/types";

const WEEKS_BACK = 8;

export type PayrollRow = PayWeek & { staffId: string; name: string; roomName: string | null; confirmed: ConfirmedHours | null; confirmedAt: string | null; notes: string | null };
export type PayrollWeekData = {
  weekStart: string;
  dates: string[];
  ready: boolean; // 0117 has been run
  rows: PayrollRow[];
  totals: ReturnType<typeof sumWeeks>;
  holidays: Record<string, string>;
};

export async function getPayrollWeek(weekStart: string): Promise<PayrollWeekData> {
  const supabase = createClient();
  const dates = Array.from({ length: 5 }, (_, i) => addDays(weekStart, i));
  const friday = dates[4];
  const holidays = Object.fromEntries(getNzPublicHolidaysInRange(weekStart, addDays(weekStart, 5)).map((h) => [h.date, h.name]));
  const [{ data: staff }, { data: shifts }, { data: past }, { data: leave }, { data: avail }, { data: rooms }, worked] = await Promise.all([
    supabase.from("staff").select("id, full_name, room_id, status").order("full_name"),
    supabase.from("roster_shifts").select("staff_id, shift_date, start_time, end_time").gte("shift_date", weekStart).lte("shift_date", friday),
    supabase.from("roster_shifts").select("staff_id, shift_date, start_time, end_time").gte("shift_date", addDays(weekStart, -7 * WEEKS_BACK)).lt("shift_date", weekStart),
    supabase.from("staff_leave").select("*").eq("status", "approved").lte("start_date", friday).gte("end_date", weekStart),
    supabase.from("staff_availability").select("*"),
    supabase.from("roster_rooms").select("id, name"),
    (supabase.from("staff_hours_worked") as any).select("*").eq("week_start", weekStart),
  ]);
  const ready = !worked.error;
  const workedBy = new Map(((worked.data ?? []) as any[]).map((w) => [w.staff_id, w]));
  const shiftRows = (shifts ?? []) as Array<{ staff_id: string; shift_date: string; start_time: string; end_time: string }>;
  const pastRows = (past ?? []) as typeof shiftRows;
  const leaveRows = (leave ?? []) as any[];
  const availBy = new Map(((avail ?? []) as Array<StaffAvailability & { staff_id: string }>).map((a) => [a.staff_id, a]));
  const roomName = new Map(((rooms ?? []) as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]));

  // Active staff, and anyone else with shifts, leave or confirmed hours this week.
  const involved = new Set([...shiftRows.map((s) => s.staff_id), ...leaveRows.map((l) => l.staff_id), ...Array.from(workedBy.keys())]);
  const people = ((staff ?? []) as Array<{ id: string; full_name: string; room_id: string | null; status: string }>).filter((s) => s.status === "active" || involved.has(s.id));

  const rows: PayrollRow[] = people.map((s) => {
    const a = availBy.get(s.id) ?? null;
    const usualHours: Record<string, number | null> = {};
    for (const d of dates) {
      const wd = weekdayKey(d)!;
      const p = patternDay(a, patternWeekFor(a, d) ?? 1, wd);
      if (p.mode === "times") usualHours[d] = paidHoursForDay([{ start: p.start, end: p.end }]);
      else {
        const back = Array.from({ length: WEEKS_BACK }, (_, i) => addDays(d, -7 * (i + 1)));
        usualHours[d] = suggestPaidHours({
          weekdayLabel: AVAILABILITY_WEEKDAYS.find((x) => x.key === wd)!.label,
          pattern: null,
          recentDays: back.map((b) => ({ date: b, spans: pastRows.filter((x) => x.staff_id === s.id && x.shift_date === b).map((x) => ({ start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) })) })),
          weeksLookedAt: WEEKS_BACK,
        }).hours;
      }
    }
    const w = workedBy.get(s.id);
    const confirmed: ConfirmedHours | null = w ? (Object.fromEntries(WEEKDAY_KEYS.map((k) => [k, Number(w[`${k}_hours`] ?? 0)])) as ConfirmedHours) : null;
    const week = payWeek({
      dates,
      shifts: shiftRows.filter((x) => x.staff_id === s.id).map((x) => ({ date: x.shift_date, start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) })),
      leave: leaveRows
        .filter((l) => l.staff_id === s.id)
        .map((l) => ({ type: l.leave_type, start: l.start_date, end: l.end_date, startTime: l.start_time ? String(l.start_time).slice(0, 5) : null, endTime: l.end_time ? String(l.end_time).slice(0, 5) : null, paidHours: l.paid_hours === null || l.paid_hours === undefined ? null : Number(l.paid_hours) })),
      usualHours,
      confirmed,
      holidays,
    });
    return { ...week, staffId: s.id, name: s.full_name, roomName: s.room_id ? roomName.get(s.room_id) ?? null : null, confirmed, confirmedAt: w?.confirmed_at ?? null, notes: w?.notes ?? null };
  });
  // People with nothing at all this week go last.
  const empty = (r: PayrollRow) => r.rostered === 0 && r.totalPaid === 0 && !r.verified;
  rows.sort((x, y) => Number(empty(x)) - Number(empty(y)) || x.name.localeCompare(y.name));
  return { weekStart, dates, ready, rows, totals: sumWeeks(rows), holidays };
}
