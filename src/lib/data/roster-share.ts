import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getDayStatuses } from "@/lib/data/day-status";
import { getWeekRoomRatioSummary, WEEKDAYS } from "@/lib/data/roster-ratios";
import { buildShareRoster, type ShareInput, type ShareLeave, type ShareRoster, type ShareShift } from "@/lib/roster-share";
import { addDays } from "@/lib/utils";

/** The roster for sharing, from the latest saved records. Only the columns
 * the image needs are read: no pay, paid hours, leave notes or contact
 * details. Throws if anything can't be read, so a gap in the records can
 * never look like a day off. Booked counts are the one part that can be
 * missing, and then they come back as null. */
export async function loadShareRoster(weekStartDate: string, roomId: string | null): Promise<ShareRoster> {
  const supabase = createClient();
  const friday = addDays(weekStartDate, 4);
  const [week, rooms, staff, leave, centre, dayStatus] = await Promise.all([
    supabase.from("roster_weeks").select("id, status, needs_review").eq("week_start_date", weekStartDate).maybeSingle(),
    supabase.from("roster_rooms").select("id, name, color, sort_order").order("sort_order", { ascending: true }),
    supabase.from("staff").select("id, full_name, room_id"),
    supabase
      .from("staff_leave")
      .select("staff_id, leave_type, status, start_date, end_date, start_time, end_time")
      .eq("status", "approved")
      .in("leave_type", ["annual", "stat_taken", "ph_worked"] as any)
      .lte("start_date", friday)
      .gte("end_date", weekStartDate),
    supabase.from("billing_settings").select("centre_name").limit(1).maybeSingle(),
    getDayStatuses(weekStartDate, friday),
  ]);
  const savedWeek = week.data as { id: string; status: string; needs_review: boolean } | null;
  const shifts = savedWeek
    ? await supabase.from("roster_shifts").select("staff_id, shift_date, start_time, end_time, room_id, role, notes, cover_room_id, cover_start, cover_end").eq("week_id", savedWeek.id)
    : { data: [], error: null };
  if (week.error || rooms.error || staff.error || leave.error || shifts.error || !dayStatus.complete) throw new Error("The roster couldn't be read in full.");
  const roomRows = (rooms.data ?? []) as { id: string; name: string; color: string | null }[];
  if (roomId && !roomRows.some((r) => r.id === roomId)) throw new Error("That room isn't on the roster.");

  let missed = false;
  const summary = await getWeekRoomRatioSummary({ weekStartDate, centreDays: dayStatus.centreDays }, () => (missed = true)).catch(() => null);
  const inOrder = (cells: Record<(typeof WEEKDAYS)[number]["key"], { enrolledTotal: number }>) => WEEKDAYS.map((w) => cells[w.key].enrolledTotal);

  const days: ShareInput["days"] = {};
  for (const [date, d] of Object.entries(dayStatus.statuses)) days[date] = { kind: d.kind, opens: d.opens, closes: d.closes, christmas: d.locked?.kind === "christmas_break" };

  const name = ((centre.data as { centre_name?: string | null } | null)?.centre_name ?? "").trim() || "Beach Kids Waihi";
  return buildShareRoster({
    weekStartDate,
    roomId,
    centreName: name.replace(/\bWaihi\b/g, "Waihī"),
    week: savedWeek,
    shifts: (shifts.data ?? []) as unknown as ShareShift[],
    leave: (leave.data ?? []) as unknown as ShareLeave[],
    staff: (staff.data ?? []) as { id: string; full_name: string; room_id: string | null }[],
    rooms: roomRows,
    days,
    booked: !summary || missed ? null : { rooms: summary.rows.map((r) => ({ room: r.room, days: inOrder(r.cells) })), total: inOrder(summary.centreRow) },
  });
}
