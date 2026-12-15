import "server-only";
// Combined rooms (0115). Every staff login can read them; before 0115 is run
// nothing is combined and nothing breaks.
import { createClient } from "@/lib/supabase/server";
import type { RoomCombination } from "@/lib/room-combinations";

type Client = ReturnType<typeof createClient>;

const toCombination = (r: any): RoomCombination => ({
  id: r.id,
  roomIds: ((r.room_ids ?? []) as string[]).map(String),
  hostRoomId: String(r.host_room_id),
  start: String(r.start_date).slice(0, 10),
  end: String(r.end_date).slice(0, 10),
  note: r.note ?? null,
});

/** Combinations in force at some point from…to (inclusive), not cancelled. */
export async function getRoomCombinations(from: string, to: string, client?: Client): Promise<RoomCombination[]> {
  const { data, error } = await ((client ?? createClient()).from("room_combinations") as any)
    .select("id, room_ids, host_room_id, start_date, end_date, note")
    .is("cancelled_at", null)
    .lte("start_date", to)
    .gte("end_date", from)
    .order("start_date", { ascending: true });
  if (error) return [];
  return ((data ?? []) as any[]).map(toCombination);
}

/** Current and upcoming combinations, for the list managers keep. */
export async function getUpcomingRoomCombinations(today: string, client?: Client): Promise<{ ready: boolean; items: RoomCombination[] }> {
  const { data, error } = await ((client ?? createClient()).from("room_combinations") as any)
    .select("id, room_ids, host_room_id, start_date, end_date, note")
    .is("cancelled_at", null)
    .gte("end_date", today)
    .order("start_date", { ascending: true });
  if (error) return { ready: false, items: [] };
  return { ready: true, items: ((data ?? []) as any[]).map(toCombination) };
}
