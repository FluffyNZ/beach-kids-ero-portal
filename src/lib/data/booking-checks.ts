import "server-only";
import { createClient } from "@/lib/supabase/server";
import { sessionsToCheck, type SessionToCheck } from "@/lib/booking-times";

export type ChildBookingToCheck = {
  childId: string;
  name: string;
  roomId: string | null;
  sessions: SessionToCheck[];
};

/** Active children whose regular booking has a session that can't be
 * counted (finishes at or before it starts, or is missing a time). These
 * aren't counted as booked anywhere, so pages list them for review. */
export async function getBookingTimesToCheck(roomId?: string | null): Promise<ChildBookingToCheck[]> {
  const supabase = createClient();
  const [{ data: children }, { data: schedules }] = await Promise.all([
    supabase.from("children").select("id, full_name, room_id").eq("status", "active"),
    supabase
      .from("child_enrolled_schedule")
      .select("child_id, mon_start, mon_end, tue_start, tue_end, wed_start, wed_end, thu_start, thu_end, fri_start, fri_end, tbc"),
  ]);
  const byChild = new Map(((schedules ?? []) as any[]).map((s) => [s.child_id as string, s]));
  return ((children ?? []) as any[])
    .filter((c) => !roomId || c.room_id === roomId)
    .map((c) => ({ childId: c.id as string, name: c.full_name as string, roomId: (c.room_id as string | null) ?? null, sessions: sessionsToCheck(byChild.get(c.id)) }))
    .filter((c) => c.sessions.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "en-NZ"));
}
