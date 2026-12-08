import "server-only";
import { createClient } from "@/lib/supabase/server";
import { addDays, mondayOfDateString } from "@/lib/utils";
import { buildRosterHistory, type HistoryLeaveInput, type HistoryShiftInput } from "@/lib/roster-history";

export type StaffRosterHistory =
  | { ok: true; summary: ReturnType<typeof buildRosterHistory>["summary"]; weeks: ReturnType<typeof buildRosterHistory>["weeks"] }
  | { ok: false; error: string };

/** One person's saved shifts and leave records between two dates, for the
 * Roster history tab. Read-only. Leave notes and private notes aren't read. */
export async function getStaffRosterHistory(staffId: string, from: string, to: string): Promise<StaffRosterHistory> {
  const supabase = createClient();
  const [shiftRes, leaveRes, weekRes, roomRes] = await Promise.all([
    supabase.from("roster_shifts").select("*").eq("staff_id", staffId).gte("shift_date", from).lte("shift_date", to),
    supabase
      .from("staff_leave")
      .select("id, leave_type, status, start_date, end_date, start_time, end_time")
      .eq("staff_id", staffId)
      .lte("start_date", to)
      .gte("end_date", from),
    supabase
      .from("roster_weeks")
      .select("id, week_start_date, status")
      .gte("week_start_date", mondayOfDateString(from))
      .lte("week_start_date", to),
    supabase.from("roster_rooms").select("id, name"),
  ]);
  const failed = [shiftRes, leaveRes, weekRes, roomRes].find((r) => r.error);
  if (failed?.error) return { ok: false, error: failed.error.message };

  // Arrange cover (migration 0078): who covered this person's leave, and
  // whose leave their own shifts covered. Before 0078 there's simply none.
  const coverRes = await supabase
    .from("roster_shifts")
    .select("staff_id, shift_date, start_time, end_time, covering_for_leave_id")
    .eq("covering_for_staff_id", staffId)
    .gte("shift_date", from)
    .lte("shift_date", to);
  const coverColumnMissing = coverRes.error && /covering_for/.test(coverRes.error.message);
  if (coverRes.error && !coverColumnMissing) return { ok: false, error: coverRes.error.message };
  const coverRows = (coverColumnMissing ? [] : coverRes.data ?? []) as { staff_id: string; shift_date: string; start_time: string; end_time: string; covering_for_leave_id: string | null }[];
  const nameIds = Array.from(
    new Set([
      ...coverRows.map((c) => c.staff_id),
      ...((shiftRes.data ?? []) as Array<Record<string, any>>).map((s) => s.covering_for_staff_id as string | null).filter((x): x is string => Boolean(x)),
    ])
  );
  const names = new Map<string, string>();
  if (nameIds.length) {
    const { data: people, error } = await supabase.from("staff").select("id, full_name").in("id", nameIds);
    if (error) return { ok: false, error: error.message };
    ((people ?? []) as { id: string; full_name: string }[]).forEach((p) => names.set(p.id, p.full_name));
  }

  const weeks = (weekRes.data ?? []) as { id: string; week_start_date: string; status: "draft" | "approved" }[];
  const weekById = new Map(weeks.map((w) => [w.id, w]));
  const shiftRows = (shiftRes.data ?? []) as Array<Record<string, any>>;

  // A shift always belongs to the roster week of its Monday; fetch any week
  // not already loaded (shouldn't happen, but never guess a status).
  const missingWeekIds = Array.from(new Set(shiftRows.map((s) => s.week_id as string))).filter((id) => !weekById.has(id));
  if (missingWeekIds.length) {
    const { data, error } = await supabase.from("roster_weeks").select("id, week_start_date, status").in("id", missingWeekIds);
    if (error) return { ok: false, error: error.message };
    ((data ?? []) as typeof weeks).forEach((w) => weekById.set(w.id, w));
  }

  const shifts: HistoryShiftInput[] = shiftRows.map((s) => {
    const week = weekById.get(s.week_id);
    return {
      id: s.id,
      shift_date: s.shift_date,
      start_time: s.start_time,
      end_time: s.end_time,
      room_id: s.room_id ?? null,
      role: s.role ?? null,
      notes: s.notes ?? null,
      cover_room_id: s.cover_room_id ?? null,
      cover_start: s.cover_start ?? null,
      cover_end: s.cover_end ?? null,
      covering_for_name: s.covering_for_staff_id ? names.get(s.covering_for_staff_id) ?? "another staff member" : null,
      week_start_date: week?.week_start_date ?? mondayOfDateString(s.shift_date),
      // Unknown status is treated as draft, so it can never inflate the approved totals.
      week_status: week?.status === "approved" ? "approved" : "draft",
    };
  });

  const weekStatuses: Record<string, "draft" | "approved"> = {};
  weeks.forEach((w) => {
    if (w.week_start_date <= to && addDays(w.week_start_date, 6) >= from) weekStatuses[w.week_start_date] = w.status === "approved" ? "approved" : "draft";
  });

  const built = buildRosterHistory({
    from,
    to,
    shifts,
    leave: (leaveRes.data ?? []) as HistoryLeaveInput[],
    rooms: (roomRes.data ?? []) as { id: string; name: string }[],
    weekStatuses,
    coversOfMyLeave: coverRows.map((c) => ({
      leave_id: c.covering_for_leave_id,
      shift_date: c.shift_date,
      name: names.get(c.staff_id) ?? "another staff member",
      start_time: c.start_time,
      end_time: c.end_time,
    })),
  });
  return { ok: true, ...built };
}
