import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loadCentreEvents } from "@/lib/data/calendar";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { buildCentreDays, type CentreDay } from "@/lib/centre-days";
import { addDays } from "@/lib/utils";

export type CentreDaysResult = {
  days: Record<string, CentreDay>;
  /** False when the Calendar's closures or the Christmas closure setting
   * couldn't be read — public holidays are still included, but other
   * closures may be missing, so callers should say so. */
  complete: boolean;
};

/** How the centre is operating on each date from `start` to `endInclusive`
 * (NZ calendar dates): closed, reduced hours, or (absent) a normal day.
 * The one place closures and reduced hours are read from — the Calendar's
 * "Centre closure" events and the Christmas closure in Settings — so
 * every page that needs them — and expected fees — agree with the
 * Calendar. Read with the signed-in user's session unless a client is
 * passed. */
export async function getCentreDays(
  start: string,
  endInclusive: string,
  /** Only the weekly-invoices job passes one (its service-role client). */
  client?: ReturnType<typeof createClient>
): Promise<CentreDaysResult> {
  const supabase = client ?? createClient();
  const [events, settings] = await Promise.all([
    loadCentreEvents(start, addDays(endInclusive, 1), supabase).catch(() => ({ ok: false as const })),
    Promise.resolve(
      supabase.from("marketing_settings").select("christmas_closure_start, christmas_reopening_date").eq("id", "default").maybeSingle()
    ).catch((e: unknown) => ({ data: null, error: e })),
  ]);
  const s = settings.data as { christmas_closure_start: string | null; christmas_reopening_date: string | null } | null;
  const days = buildCentreDays({
    start,
    endInclusive,
    publicHolidays: getNzPublicHolidaysInRange(start, addDays(endInclusive, 1)),
    christmas: { lastDayOpen: s?.christmas_closure_start ?? null, reopening: s?.christmas_reopening_date ?? null },
    closures: events.ok ? events.events.filter((e) => e.category === "closure" || e.category === "reduced_hours") : [],
  });
  return { days, complete: events.ok && !settings.error };
}
