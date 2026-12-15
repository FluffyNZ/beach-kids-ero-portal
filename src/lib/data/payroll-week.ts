import "server-only";
// Roster → Hours & pay (0117). Reads only.
import { createClient } from "@/lib/supabase/server";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { addDays } from "@/lib/utils";
import { AVAILABILITY_WEEKDAYS, patternDay, patternWeekFor, weekdayKey } from "@/lib/staff-availability";
import { paidHoursForDay, suggestPaidHours } from "@/lib/public-holiday-leave";
import { payWeek, sumWeeks, WEEKDAY_KEYS, type ConfirmedHours, type PayLeave, type PayWeek } from "@/lib/payroll-week";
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

type ShiftRow = { id?: string; staff_id: string; shift_date: string; start_time: string; end_time: string; room_id?: string | null; role?: string | null; notes?: string | null; cover_room_id?: string | null; cover_start?: string | null; cover_end?: string | null; covering_for_staff_id?: string | null };
type StaffRow = { id: string; full_name: string; room_id: string | null; status: string; pay_rate?: number | string | null; contract_type?: string | null };

/** Everything Hours & pay (and Staff costs) works from for one week: the
 * people involved, their shifts, approved leave, usual hours each date and
 * any confirmed hours. Reads only. Pay rates only when asked for (Staff
 * costs, admin logins only). */
export async function loadPayWeekInputs(weekStart: string, opts: { withPay?: boolean; fullShifts?: boolean } = {}) {
  const supabase = createClient();
  const dates = Array.from({ length: 5 }, (_, i) => addDays(weekStart, i));
  const friday = dates[4];
  const holidays = Object.fromEntries(getNzPublicHolidaysInRange(weekStart, addDays(weekStart, 5)).map((h) => [h.date, h.name]));
  const staffCols = opts.withPay ? "id, full_name, room_id, status, pay_rate, contract_type" : "id, full_name, room_id, status";
  const shiftCols = opts.fullShifts ? "*" : "staff_id, shift_date, start_time, end_time";
  const [{ data: staff }, { data: shifts }, { data: past }, { data: leave }, { data: avail }, { data: rooms }, worked] = await Promise.all([
    supabase.from("staff").select(staffCols).order("full_name"),
    supabase.from("roster_shifts").select(shiftCols).gte("shift_date", weekStart).lte("shift_date", friday),
    supabase.from("roster_shifts").select("staff_id, shift_date, start_time, end_time").gte("shift_date", addDays(weekStart, -7 * WEEKS_BACK)).lt("shift_date", weekStart),
    supabase.from("staff_leave").select("*").eq("status", "approved").lte("start_date", friday).gte("end_date", weekStart),
    supabase.from("staff_availability").select("*"),
    supabase.from("roster_rooms").select("id, name, color"),
    (supabase.from("staff_hours_worked") as any).select("*").eq("week_start", weekStart),
  ]);
  const ready = !worked.error;
  const workedBy = new Map(((worked.data ?? []) as any[]).map((w) => [w.staff_id, w]));
  const shiftRows = (shifts ?? []) as unknown as ShiftRow[];
  const pastRows = (past ?? []) as unknown as ShiftRow[];
  const leaveRows = (leave ?? []) as any[];
  const availBy = new Map(((avail ?? []) as Array<StaffAvailability & { staff_id: string }>).map((a) => [a.staff_id, a]));
  const roomRows = (rooms ?? []) as Array<{ id: string; name: string; color: string | null }>;
  const roomName = new Map(roomRows.map((r) => [r.id, r.name]));

  // Active staff, and anyone else with shifts, leave or confirmed hours this week.
  const involved = new Set([...shiftRows.map((s) => s.staff_id), ...leaveRows.map((l) => l.staff_id), ...Array.from(workedBy.keys())]);
  const people = ((staff ?? []) as unknown as StaffRow[]).filter((s) => s.status === "active" || involved.has(s.id));

  const usualHoursFor = (staffId: string): Record<string, number | null> => {
    const a = availBy.get(staffId) ?? null;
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
          recentDays: back.map((b) => ({ date: b, spans: pastRows.filter((x) => x.staff_id === staffId && x.shift_date === b).map((x) => ({ start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) })) })),
          weeksLookedAt: WEEKS_BACK,
        }).hours;
      }
    }
    return usualHours;
  };
  const leaveFor = (staffId: string): PayLeave[] =>
    leaveRows
      .filter((l) => l.staff_id === staffId)
      .map((l) => ({ type: l.leave_type, start: l.start_date, end: l.end_date, startTime: l.start_time ? String(l.start_time).slice(0, 5) : null, endTime: l.end_time ? String(l.end_time).slice(0, 5) : null, paidHours: l.paid_hours === null || l.paid_hours === undefined ? null : Number(l.paid_hours) }));
  const confirmedFor = (staffId: string): ConfirmedHours | null => {
    const w = workedBy.get(staffId);
    return w ? (Object.fromEntries(WEEKDAY_KEYS.map((k) => [k, Number(w[`${k}_hours`] ?? 0)])) as ConfirmedHours) : null;
  };
  return { dates, holidays, ready, people, shiftRows, leaveRows, workedBy, roomRows, roomName, usualHoursFor, leaveFor, confirmedFor };
}

export async function getPayrollWeek(weekStart: string): Promise<PayrollWeekData> {
  const { dates, holidays, ready, people, shiftRows, workedBy, roomName, usualHoursFor, leaveFor, confirmedFor } = await loadPayWeekInputs(weekStart);

  const rows: PayrollRow[] = people.map((s) => {
    const w = workedBy.get(s.id);
    const confirmed = confirmedFor(s.id);
    const week = payWeek({
      dates,
      shifts: shiftRows.filter((x) => x.staff_id === s.id).map((x) => ({ date: x.shift_date, start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) })),
      leave: leaveFor(s.id),
      usualHours: usualHoursFor(s.id),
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
