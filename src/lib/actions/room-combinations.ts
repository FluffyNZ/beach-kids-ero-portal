"use server";
// Combined rooms (0115): managers and admins combine rooms on set days and
// can cancel (the record is kept). Rooms, children, staff, bookings, shifts,
// attendance, fees and invoices are never changed here.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { combinationProblems } from "@/lib/room-combinations";
import { nzTodayDateString } from "@/lib/utils";

type Result = { ok: true } | { ok: false; error: string };
const NOT_READY = "Combining rooms needs the latest database update (migration 0115) to be run in Supabase first.";
const notReady = (m: string) => /room_combinations|does not exist|schema cache/i.test(m);

function refresh() {
  for (const p of ["/roster", "/roster/costs", "/roster/ratios", "/roster/coverage", "/roster/attendance-roll", "/dashboard", "/calendar", "/my"]) revalidatePath(p);
}

export async function addRoomCombination(input: { roomIds: string[]; hostRoomId: string; start: string; end: string; note: string }): Promise<Result> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const [{ data: rooms }, { data: existing, error: loadErr }] = await Promise.all([
    supabase.from("roster_rooms").select("id"),
    (supabase.from("room_combinations") as any).select("room_ids, start_date, end_date").is("cancelled_at", null),
  ]);
  if (loadErr) return { ok: false, error: notReady(loadErr.message) ? NOT_READY : loadErr.message };
  const roomIds = Array.from(new Set(input.roomIds));
  const problems = combinationProblems(
    { ...input, roomIds },
    nzTodayDateString(),
    ((existing ?? []) as any[]).map((r) => ({ roomIds: (r.room_ids ?? []).map(String), start: String(r.start_date).slice(0, 10), end: String(r.end_date).slice(0, 10) })),
    ((rooms ?? []) as Array<{ id: string }>).map((r) => r.id)
  );
  if (problems.length) return { ok: false, error: problems.join(" ") };
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await (supabase.from("room_combinations") as any).insert({
    room_ids: roomIds,
    host_room_id: input.hostRoomId,
    start_date: input.start,
    end_date: input.end,
    note: input.note.trim().slice(0, 300) || null,
    created_by: auth?.user?.id ?? null,
  });
  if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't save: ${error.message}` };
  refresh();
  return { ok: true };
}

export async function cancelRoomCombination(id: string): Promise<Result> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await (supabase.from("room_combinations") as any)
    .update({ cancelled_at: new Date().toISOString(), cancelled_by: auth?.user?.id ?? null })
    .eq("id", id)
    .is("cancelled_at", null)
    .select("id");
  if (error) return { ok: false, error: notReady(error.message) ? NOT_READY : `Couldn't cancel: ${error.message}` };
  if (!((data ?? []) as any[]).length) return { ok: false, error: "That was already cancelled." };
  refresh();
  return { ok: true };
}
