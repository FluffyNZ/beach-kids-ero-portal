import "server-only";
// Public holiday leave (0116) on the server: the checks every save goes
// through, who'd get a statutory holiday on a given date (stage 2), and
// annual or sick leave that spans a public holiday. Reads only.
import { createClient } from "@/lib/supabase/server";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { addDays, formatShortDate } from "@/lib/utils";
import { AVAILABILITY_WEEKDAYS, patternDay, patternWeekFor, weekdayKey } from "@/lib/staff-availability";
import { isPhLeaveType, phLeaveProblems, statSuggestion, suggestPaidHours, type PhLeaveType, type StatRow } from "@/lib/public-holiday-leave";
import type { StaffAvailability } from "@/lib/types";
import type { StaffLeaveType } from "@/lib/supabase/database.types";

type Client = ReturnType<typeof createClient>;
export const WEEKS_LOOKED_AT = 8;

export const holidayOn = (date: string) => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? getNzPublicHolidaysInRange(date, addDays(date, 1))[0] ?? null : null);

/** One day, hours entered, the right kind of day, nothing already recorded
 * for it — and a stat or alternative holiday on a day they're rostered
 * needs confirming. */
export async function checkPublicHolidayLeave(
  supabase: Client,
  input: { id: string | null; staffId: string; type: StaffLeaveType; start: string; end: string; paidHours: number | null; confirmShift: boolean }
): Promise<{ success: false; error: string; confirmShift?: boolean } | null> {
  if (!isPhLeaveType(input.type)) return null;
  const holiday = holidayOn(input.start);
  const { data: sameDay } = await supabase
    .from("staff_leave")
    .select("id, leave_type, status")
    .eq("staff_id", input.staffId)
    .lte("start_date", input.start)
    .gte("end_date", input.start);
  const problems = phLeaveProblems({
    type: input.type,
    start: input.start,
    end: input.end,
    paidHours: input.paidHours,
    holidayName: holiday?.name ?? null,
    sameDay: ((sameDay ?? []) as Array<{ id: string; leave_type: string; status: string }>).filter((l) => l.id !== input.id && (l.status === "approved" || l.status === "requested")),
  });
  if (problems.length) return { success: false, error: problems.join(" ") };
  if (input.type !== "ph_worked" && !input.confirmShift) {
    const { data: shifts } = await supabase.from("roster_shifts").select("id").eq("staff_id", input.staffId).eq("shift_date", input.start);
    const n = (shifts ?? []).length;
    if (n > 0) {
      return {
        success: false,
        confirmShift: true,
        error: `There ${n === 1 ? "is a shift" : `are ${n} shifts`} rostered for this person on ${formatShortDate(input.start)}. Save the ${input.type === "stat_taken" ? "statutory" : "alternative"} holiday anyway? The shift stays on the roster until you remove it.`,
      };
    }
  }
  return null;
}

type ShiftRow = { staff_id: string; shift_date: string; start_time: string; end_time: string };
type LeaveRow = { id: string; staff_id: string; leave_type: string; status: string; start_date: string; end_date: string; paid_hours?: number | string | null };

/** The same weekday over the previous weeks, and which of those the centre
 * was rostered at all (a holiday or closure isn't a week to compare). */
function historyFor(staffId: string, dates: string[], shifts: ShiftRow[]) {
  const rostered = dates.filter((d) => !holidayOn(d) && shifts.some((s) => s.shift_date === d));
  const days = rostered.map((d) => ({
    date: d,
    spans: shifts
      .filter((s) => s.staff_id === staffId && s.shift_date === d)
      .sort((a, b) => a.start_time.localeCompare(b.start_time))
      .map((s) => ({ start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5) })),
  }));
  return { worked: days.filter((d) => d.spans.length > 0).length, comparable: rostered.length, days };
}

export type StatPlanRow = StatRow & { staffId: string; name: string; roomName: string | null; existingId: string | null };
export type StatPlan = { date: string; holidayName: string; weekdayLabel: string; rows: StatPlanRow[] };

const ORDER: Record<StatRow["status"], number> = { suggested: 0, check: 1, recorded: 2, not_suggested: 3, not_eligible: 4 };

/** Everyone active, with a suggestion for the statutory holiday on `date`. */
export async function getStatHolidayPlan(date: string, client?: Client): Promise<StatPlan | null> {
  const holiday = holidayOn(date);
  const wd = weekdayKey(date);
  if (!holiday || !wd) return null;
  const supabase = client ?? createClient();
  const weekdayLabel = AVAILABILITY_WEEKDAYS.find((d) => d.key === wd)!.label;
  const past = Array.from({ length: WEEKS_LOOKED_AT }, (_, i) => addDays(date, -7 * (i + 1)));
  const [{ data: staff }, { data: avail }, { data: shifts }, { data: leave }, { data: rooms }] = await Promise.all([
    supabase.from("staff").select("id, full_name, room_id, contract_type, is_relief, start_date, status").eq("status", "active").order("full_name"),
    supabase.from("staff_availability").select("*"),
    supabase.from("roster_shifts").select("staff_id, shift_date, start_time, end_time").in("shift_date", [...past, date]),
    supabase.from("staff_leave").select("*").lte("start_date", date).gte("end_date", date),
    supabase.from("roster_rooms").select("id, name"),
  ]);
  const shiftRows = (shifts ?? []) as ShiftRow[];
  const leaveRows = ((leave ?? []) as LeaveRow[]).filter((l) => l.status === "approved" || (isPhLeaveType(l.leave_type) && l.status === "requested"));
  const availBy = new Map(((avail ?? []) as Array<StaffAvailability & { staff_id: string }>).map((a) => [a.staff_id, a]));
  const roomName = new Map(((rooms ?? []) as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]));

  const rows: StatPlanRow[] = ((staff ?? []) as any[]).map((s) => {
    const a = availBy.get(s.id) ?? null;
    const p = patternDay(a, patternWeekFor(a, date) ?? 1, wd);
    const mine = leaveRows.filter((l) => l.staff_id === s.id);
    const ph = mine.find((l) => isPhLeaveType(l.leave_type)) ?? null;
    const other = mine.find((l) => l.leave_type === "annual" || l.leave_type === "sick") ?? mine.find((l) => !isPhLeaveType(l.leave_type)) ?? null;
    const row = statSuggestion({
      weekdayLabel,
      pattern: p,
      history: historyFor(s.id, past, shiftRows),
      weeksLookedAt: WEEKS_LOOKED_AT,
      contractType: s.contract_type ?? null,
      isRelief: Boolean(s.is_relief),
      startDate: s.start_date ?? null,
      date,
      leaveType: other?.leave_type ?? null,
      existing: ph ? { type: ph.leave_type as PhLeaveType, hours: ph.paid_hours === null || ph.paid_hours === undefined ? null : Number(ph.paid_hours) } : null,
      shiftsThatDay: shiftRows.filter((x) => x.staff_id === s.id && x.shift_date === date).length,
    });
    return { ...row, staffId: s.id, name: s.full_name, roomName: s.room_id ? roomName.get(s.room_id) ?? null : null, existingId: ph?.id ?? null };
  });
  rows.sort((x, y) => ORDER[x.status] - ORDER[y.status] || x.name.localeCompare(y.name));
  return { date, holidayName: holiday.name, weekdayLabel, rows };
}

export type LeaveOverHoliday = {
  leaveId: string;
  staffId: string;
  name: string;
  leaveType: "annual" | "sick";
  leaveStart: string;
  leaveEnd: string;
  date: string;
  holidayName: string;
  hours: number | null;
  basis: string;
};

/** Approved annual or sick leave that spans a public holiday weekday with no
 * statutory holiday recorded for it yet — between from and to (inclusive). */
export async function getLeaveOverHolidays(from: string, to: string, client?: Client): Promise<LeaveOverHoliday[]> {
  const supabase = client ?? createClient();
  const holidays = getNzPublicHolidaysInRange(from, addDays(to, 1)).filter((h) => weekdayKey(h.date));
  if (!holidays.length) return [];
  const [{ data: leave, error }, { data: staff }] = await Promise.all([
    supabase.from("staff_leave").select("*").lte("start_date", to).gte("end_date", from),
    supabase.from("staff").select("id, full_name, status"),
  ]);
  if (error) return [];
  const rows = (leave ?? []) as LeaveRow[];
  const name = new Map(((staff ?? []) as Array<{ id: string; full_name: string; status: string }>).filter((s) => s.status === "active").map((s) => [s.id, s.full_name]));
  const found: Omit<LeaveOverHoliday, "hours" | "basis">[] = [];
  for (const l of rows) {
    if (l.status !== "approved" || (l.leave_type !== "annual" && l.leave_type !== "sick") || !name.has(l.staff_id)) continue;
    for (const h of holidays) {
      if (h.date < l.start_date || h.date > l.end_date) continue;
      const recorded = rows.some((x) => x.staff_id === l.staff_id && isPhLeaveType(x.leave_type) && (x.status === "approved" || x.status === "requested") && x.start_date <= h.date && x.end_date >= h.date);
      if (!recorded) found.push({ leaveId: l.id, staffId: l.staff_id, name: name.get(l.staff_id)!, leaveType: l.leave_type, leaveStart: l.start_date, leaveEnd: l.end_date, date: h.date, holidayName: h.name });
    }
  }
  if (!found.length) return [];

  // Suggested hours for each day: usual hours, otherwise recent shifts that weekday.
  const staffIds = Array.from(new Set(found.map((f) => f.staffId)));
  const earliest = found.reduce((m, f) => (f.date < m ? f.date : m), found[0].date);
  const latest = found.reduce((m, f) => (f.date > m ? f.date : m), found[0].date);
  const [{ data: avail }, { data: shifts }] = await Promise.all([
    supabase.from("staff_availability").select("*").in("staff_id", staffIds),
    supabase.from("roster_shifts").select("staff_id, shift_date, start_time, end_time").in("staff_id", staffIds).gte("shift_date", addDays(earliest, -7 * WEEKS_LOOKED_AT)).lte("shift_date", latest),
  ]);
  const availBy = new Map(((avail ?? []) as Array<StaffAvailability & { staff_id: string }>).map((a) => [a.staff_id, a]));
  return found
    .map((f) => {
      const wd = weekdayKey(f.date)!;
      const a = availBy.get(f.staffId) ?? null;
      const p = patternDay(a, patternWeekFor(a, f.date) ?? 1, wd);
      const past = Array.from({ length: WEEKS_LOOKED_AT }, (_, i) => addDays(f.date, -7 * (i + 1)));
      const s = suggestPaidHours({
        weekdayLabel: AVAILABILITY_WEEKDAYS.find((d) => d.key === wd)!.label,
        pattern: p.mode === "times" ? { start: p.start, end: p.end } : null,
        recentDays: past.map((d) => ({
          date: d,
          spans: ((shifts ?? []) as ShiftRow[]).filter((x) => x.staff_id === f.staffId && x.shift_date === d).map((x) => ({ start: x.start_time.slice(0, 5), end: x.end_time.slice(0, 5) })),
        })),
        weeksLookedAt: WEEKS_LOOKED_AT,
      });
      return { ...f, hours: s.hours, basis: p.mode === "unavailable" ? `Not available on ${AVAILABILITY_WEEKDAYS.find((d) => d.key === wd)!.label}s — check it's a day they'd otherwise work.` : s.basis };
    })
    .sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name));
}
