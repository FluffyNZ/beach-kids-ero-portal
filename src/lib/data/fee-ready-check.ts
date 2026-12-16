import "server-only";
import { createClient } from "@/lib/supabase/server";
import { addDays } from "@/lib/utils";
import type { Mover } from "@/lib/fees/ready-check";

/** Children starting or leaving in the billing week (Mon–Fri), or null if they couldn't be read. */
export async function getWeekMovers(weekStart: string): Promise<Mover[] | null> {
  const supabase = createClient();
  const weekEnd = addDays(weekStart, 4);
  const [starting, leaving] = await Promise.all([
    supabase.from("children").select("id, full_name, start_date, leaving_date").gte("start_date", weekStart).lte("start_date", weekEnd),
    supabase.from("children").select("id, full_name, start_date, leaving_date").gte("leaving_date", weekStart).lte("leaving_date", weekEnd),
  ]);
  if (starting.error || leaving.error) return null;
  const byId = new Map<string, Mover>();
  for (const c of [...(starting.data ?? []), ...(leaving.data ?? [])] as Array<{ id: string; full_name: string; start_date: string | null; leaving_date: string | null }>) {
    byId.set(c.id, { id: c.id, name: c.full_name, startDate: c.start_date, leavingDate: c.leaving_date });
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}
