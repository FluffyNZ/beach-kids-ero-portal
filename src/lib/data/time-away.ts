import "server-only";
// Planned time away (0114). Dates only through the children_away view for
// anything about who's expected (every staff login); the full record with
// the reason and note for managers on the child's profile. Before 0114 is
// run, nobody is away and nothing breaks.
import { readAbsenceNote } from "@/lib/data/absence-records";
import type { AbsenceCharge } from "@/lib/planned-absences";
import { createClient } from "@/lib/supabase/server";
import type { AwayRange, AwayReason } from "@/lib/time-away";

type Client = ReturnType<typeof createClient>;

/** Time away overlapping from…to (inclusive), active children only. */
export async function getAwayRanges(from: string, to: string, client?: Client, onReadError?: () => void): Promise<AwayRange[]> {
  const { data, error } = await ((client ?? createClient()).from("children_away") as any).select("id, child_id, start_date, end_date").lte("start_date", to).gte("end_date", from);
  if (error) onReadError?.();
  if (error) return [];
  return ((data ?? []) as any[]).map((r) => ({ id: r.id, childId: r.child_id, start: String(r.start_date).slice(0, 10), end: String(r.end_date).slice(0, 10) }));
}

export type ChildAway = { charge?: AbsenceCharge | null; id: string; start: string; end: string; reason: AwayReason; note: string | null; createdAt: string; cancelledAt: string | null };

export async function getChildTimeAway(childId: string, client?: Client): Promise<{ ready: boolean; items: ChildAway[] }> {
  const { data, error } = await ((client ?? createClient()).from("child_time_away") as any).select("*").eq("child_id", childId).order("start_date", { ascending: false });
  if (error) return { ready: false, items: [] };
  return {
    ready: true,
    items: ((data ?? []) as any[]).map((r) => ({ id: r.id, start: String(r.start_date).slice(0, 10), end: String(r.end_date).slice(0, 10), reason: r.reason, ...readAbsenceNote(r.id, r.note ?? null), createdAt: r.created_at, cancelledAt: r.cancelled_at ?? null })),
  };
}
