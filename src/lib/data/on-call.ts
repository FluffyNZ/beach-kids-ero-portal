import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { OnCall, OnCallReadState } from "@/lib/on-call";

/** Everyone on call between two dates. "missing": migration 0165 isn't
 * applied, so the feature stays hidden. "error": it couldn't be read. */
export async function getOnCall(start: string, endInclusive: string): Promise<{ list: OnCall[]; state: OnCallReadState }> {
  const { data, error } = await (createClient().from("roster_on_call" as any) as any)
    .select("id, staff_id, on_date, start_time, end_time, notes")
    .gte("on_date", start)
    .lte("on_date", endInclusive)
    .order("on_date", { ascending: true });
  if (error) return { list: [], state: error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "") ? "missing" : "error" };
  return { list: (data ?? []) as OnCall[], state: "ready" };
}
