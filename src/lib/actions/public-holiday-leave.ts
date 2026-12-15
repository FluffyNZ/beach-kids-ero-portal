"use server";
// Public holiday leave (0116): suggested paid hours for a day off, from the
// person's usual hours that weekday or their recent shifts. Read only — a
// suggestion for the manager to confirm or change.
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { addDays } from "@/lib/utils";
import { AVAILABILITY_WEEKDAYS, patternDay, patternWeekFor, weekdayKey } from "@/lib/staff-availability";
import { suggestPaidHours, type HoursSuggestion } from "@/lib/public-holiday-leave";
import type { StaffAvailability } from "@/lib/types";

const WEEKS_LOOKED_AT = 8;

export async function suggestLeaveHours(staffId: string, date: string): Promise<HoursSuggestion> {
  const refused = await managementOnly();
  if (refused) return { hours: null, basis: refused };
  const wd = /^\d{4}-\d{2}-\d{2}$/.test(date) ? weekdayKey(date) : null;
  if (!wd) return { hours: null, basis: "Choose a weekday." };
  const weekdayLabel = AVAILABILITY_WEEKDAYS.find((d) => d.key === wd)!.label;
  const supabase = createClient();
  const sameWeekday = Array.from({ length: WEEKS_LOOKED_AT }, (_, i) => addDays(date, -7 * (i + 1)));
  const [{ data: avail }, { data: shifts }] = await Promise.all([
    supabase.from("staff_availability").select("*").eq("staff_id", staffId).maybeSingle(),
    supabase.from("roster_shifts").select("shift_date, start_time, end_time").eq("staff_id", staffId).in("shift_date", sameWeekday),
  ]);
  const a = (avail ?? null) as StaffAvailability | null;
  const p = patternDay(a, patternWeekFor(a, date) ?? 1, wd);
  return suggestPaidHours({
    weekdayLabel,
    pattern: p.mode === "times" ? { start: p.start, end: p.end } : null,
    recentDays: sameWeekday.map((d) => ({
      date: d,
      spans: ((shifts ?? []) as Array<{ shift_date: string; start_time: string; end_time: string }>)
        .filter((s) => s.shift_date === d)
        .sort((x, y) => x.start_time.localeCompare(y.start_time))
        .map((s) => ({ start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5) })),
    })),
    weeksLookedAt: WEEKS_LOOKED_AT,
  });
}
