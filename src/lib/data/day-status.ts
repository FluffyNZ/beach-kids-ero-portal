import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loadCentreEvents } from "@/lib/data/calendar";
import { getCentreUsualHours } from "@/lib/data/staff-availability";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { buildDayStatuses, type DayRecord, type DayStatus } from "@/lib/day-status";
import type { CentreDay } from "@/lib/centre-days";
import { addDays } from "@/lib/utils";

export type DayStatusesResult = {
  statuses: Record<string, DayStatus>;
  /** The same days in the shape expected fees, availability and the roll use. */
  centreDays: Record<string, CentreDay>;
  /** False when the Calendar or the Christmas break setting couldn't be read. */
  complete: boolean;
};

/** Day status for every date from `start` to `endInclusive`, read from the
 * Calendar, Settings and NZ public holidays — the same records as
 * lib/data/centre-days.ts, plus the record ids so the Roster can change them. */
export async function getDayStatuses(start: string, endInclusive: string, client?: ReturnType<typeof createClient>): Promise<DayStatusesResult> {
  const supabase = client ?? createClient();
  const [events, settings, usualHours] = await Promise.all([
    loadCentreEvents(start, addDays(endInclusive, 1), supabase).catch(() => ({ ok: false as const })),
    Promise.resolve(
      supabase.from("marketing_settings").select("christmas_closure_start, christmas_reopening_date").eq("id", "default").maybeSingle()
    ).catch((e: unknown) => ({ data: null, error: e })),
    getCentreUsualHours(supabase).catch(() => ({ opens: null, closes: null })),
  ]);
  const s = settings.data as { christmas_closure_start: string | null; christmas_reopening_date: string | null } | null;
  const records: DayRecord[] = events.ok
    ? events.events
        .filter((e) => e.category === "closure" || e.category === "reduced_hours")
        .map((e) => ({
          id: e.id,
          title: e.title,
          category: e.category,
          start_date: e.start_date,
          end_date: e.end_date,
          all_day: e.all_day,
          start_time: e.start_time,
          end_time: e.end_time,
        }))
    : [];
  const { statuses, centreDays } = buildDayStatuses({
    start,
    endInclusive,
    publicHolidays: getNzPublicHolidaysInRange(start, addDays(endInclusive, 1)),
    christmas: { lastDayOpen: s?.christmas_closure_start ?? null, reopening: s?.christmas_reopening_date ?? null },
    records,
    usualHours,
  });
  return { statuses, centreDays, complete: events.ok && !settings.error };
}
