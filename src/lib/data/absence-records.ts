import "server-only";
import { createHash } from "node:crypto";
import type { createClient } from "@/lib/supabase/server";
import type { AbsenceCharge } from "@/lib/planned-absences";
import type { AwayReason } from "@/lib/time-away";
import { DAYS, type Day } from "@/lib/fees/agreement";
import { addDays } from "@/lib/utils";

type Client = ReturnType<typeof createClient>;
export type AbsenceRecord = {
  id: string; childId: string; start: string; end: string; reason: AwayReason;
  charge: AbsenceCharge | null; note: string | null; cancelled: boolean;
};

// One 0114 row per booked date. Same primary key for concurrent requests
// (including opposing fee choices); a cancellation allows a new generation.
// UUIDv8 is reserved here for the planner. Ordinary time away uses v4.
export function absenceId(childId: string, date: string, generation: number) {
  const hex = createHash("sha256").update(["earlydesk/absence/v1", childId, date, generation].join(":")).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "a" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

// Store the explicit choice and optional user note together in the existing
// management-only field so both are committed in the same bulk insert.
// Never interpret ordinary notes (including text that looks like a header).
export function absenceNote(charge: AbsenceCharge, note: string) {
  return "ED-ABSENCE/1:" + charge + "\n" + note.trim();
}
export function readAbsenceNote(id: string, note: string | null) {
  if (id[14] !== "8") return { charge: null, note };
  const header = /^ED-ABSENCE\/1:(charge|waive)\n/.exec(note ?? "");
  if (!header || !note) throw new Error("Unrecognised planned absence format.");
  return { charge: header[1] as AbsenceCharge, note: note.slice(header[0].length) || null };
}

export async function readWeekAbsences(db: Client, weekStart: string, ids: string[], includeCancelled = false) {
  const charges = new Map<string, Partial<Record<Day, AbsenceCharge>>>();
  const records: AbsenceRecord[] = [];
  const failure = { ok: false as const, records: [], charges: new Map<string, Partial<Record<Day, AbsenceCharge>>>() };
  if (!ids.length) return { ok: true as const, records, charges };
  let query = db.from("child_time_away").select("id,child_id,start_date,end_date,reason,note,cancelled_at")
    .in("child_id", ids).lte("start_date", addDays(weekStart, 4)).gte("end_date", weekStart);
  if (!includeCancelled) query = query.is("cancelled_at", null);
  const { data, error } = await query;
  if (error || !data || data.length >= 1000) return failure;
  try {
    for (const row of data) {
      const fields = readAbsenceNote(row.id, row.note);
      if (fields.charge && !row.cancelled_at) {
        const day = DAYS.find((_, i) => addDays(weekStart, i) === row.start_date);
        const map = charges.get(row.child_id) ?? {};
        if (!day || row.start_date !== row.end_date || map[day]) return failure;
        map[day] = fields.charge;
        charges.set(row.child_id, map);
      }
      records.push({ id: row.id, childId: row.child_id, start: row.start_date, end: row.end_date,
        reason: row.reason, ...fields, cancelled: !!row.cancelled_at });
    }
  } catch {
    return failure;
  }
  return { ok: true as const, records, charges };
}
