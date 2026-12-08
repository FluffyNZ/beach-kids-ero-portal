import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "@/lib/data/profiles";
import type { RosterRoom, RosterShift, RosterWeekDetail, RosterWeekSummary } from "@/lib/types";

export async function getRosterRooms(): Promise<RosterRoom[]> {
  const supabase = createClient();
  const { data } = await supabase.from("roster_rooms").select("*").order("sort_order", { ascending: true });

  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    sort_order: r.sort_order,
  }));
}

/** Recent weeks that have a roster_weeks row, newest first, with how many
 * shifts each one has — used to find a week worth offering to duplicate
 * from, and could later back a "past weeks" list. */
export async function listRosterWeeks(limit = 12): Promise<RosterWeekSummary[]> {
  const supabase = createClient();
  const { data: weeks } = await supabase
    .from("roster_weeks")
    .select("*")
    .order("week_start_date", { ascending: false })
    .limit(limit);

  if (!weeks || weeks.length === 0) return [];

  const weekIds = weeks.map((w) => w.id);
  const { data: shiftRows } = await supabase.from("roster_shifts").select("week_id").in("week_id", weekIds);

  const countByWeek = new Map<string, number>();
  (shiftRows ?? []).forEach((s) => countByWeek.set(s.week_id, (countByWeek.get(s.week_id) ?? 0) + 1));

  return weeks.map((w) => ({
    id: w.id,
    week_start_date: w.week_start_date,
    notes: w.notes,
    shift_count: countByWeek.get(w.id) ?? 0,
    status: w.status,
  }));
}

/** The full roster for the week starting on `weekStartDate` (a Monday), or
 * null if that week hasn't been created yet (nobody has entered a shift
 * for it). The roster page creates the week on first save, not on view. */
export async function getRosterWeekByStartDate(weekStartDate: string): Promise<RosterWeekDetail | null> {
  const supabase = createClient();
  const [{ data: week }, profiles] = await Promise.all([
    supabase.from("roster_weeks").select("*").eq("week_start_date", weekStartDate).maybeSingle(),
    getProfilesMap(),
  ]);

  if (!week) return null;

  const { data: shiftRows } = await supabase
    .from("roster_shifts")
    .select("*")
    .eq("week_id", week.id)
    .order("shift_date", { ascending: true });

  const shifts: RosterShift[] = (shiftRows ?? []).map((s) => ({
    id: s.id,
    staff_id: s.staff_id,
    room_id: s.room_id,
    shift_date: s.shift_date,
    start_time: s.start_time,
    end_time: s.end_time,
    notes: s.notes,
    role: (s as { role?: RosterShift["role"] }).role ?? null,
    cover_room_id: (s as { cover_room_id?: string | null }).cover_room_id ?? null,
    cover_start: (s as { cover_start?: string | null }).cover_start ?? null,
    cover_end: (s as { cover_end?: string | null }).cover_end ?? null,
    covering_for_staff_id: (s as { covering_for_staff_id?: string | null }).covering_for_staff_id ?? null,
    covering_for_leave_id: (s as { covering_for_leave_id?: string | null }).covering_for_leave_id ?? null,
    covering_for_was_rostered: Boolean((s as { covering_for_was_rostered?: boolean }).covering_for_was_rostered),
  }));

  return {
    id: week.id,
    week_start_date: week.week_start_date,
    notes: week.notes,
    shifts,
    status: week.status,
    approved_by_name: week.approved_by ? profiles.get(week.approved_by)?.full_name ?? null : null,
    approved_at: week.approved_at,
    needs_review: week.needs_review,
    last_modified_at: week.last_modified_at,
  };
}
