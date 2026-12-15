"use server";
// Public holiday leave (0116): suggested paid hours for a day off, from the
// person's usual hours that weekday or their recent shifts. Read only — a
// suggestion for the manager to confirm or change.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkPublicHolidayLeave, getStatHolidayPlan, holidayOn, type StatPlan } from "@/lib/data/public-holiday-leave";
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

export type ApplyStatResult = { ok: true; saved: number } | { ok: false; error: string; problems?: Record<string, string> };

/** Apply statutory holiday to staff: records Statutory Holiday Taken for
 * each ticked person, with the hours shown. All or nothing — if any row
 * can't be saved, none are, and each problem is listed against its person. */
export async function applyStatHoliday(date: string, entries: Array<{ staffId: string; hours: number; confirmShift: boolean }>): Promise<ApplyStatResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  if (!holidayOn(date)) return { ok: false, error: "That date isn't a public holiday." };
  const list = entries.filter((e, i) => entries.findIndex((x) => x.staffId === e.staffId) === i);
  if (!list.length) return { ok: false, error: "Tick at least one person." };
  const supabase = createClient();
  const problems: Record<string, string> = {};
  for (const e of list) {
    const r = await checkPublicHolidayLeave(supabase, { id: null, staffId: e.staffId, type: "stat_taken", start: date, end: date, paidHours: Number(e.hours), confirmShift: e.confirmShift });
    if (r) problems[e.staffId] = r.error;
  }
  if (Object.keys(problems).length) return { ok: false, error: "Nothing was saved. Fix the rows marked below and try again.", problems };
  const { data: auth } = await supabase.auth.getUser();
  const now = new Date().toISOString();
  const { error } = await (supabase.from("staff_leave") as any).insert(
    list.map((e) => ({
      staff_id: e.staffId,
      leave_type: "stat_taken",
      status: "approved",
      start_date: date,
      end_date: date,
      paid_hours: Number(e.hours),
      notes: null,
      private_notes: "Added with Apply statutory holiday to staff.",
      created_by: auth?.user?.id ?? null,
      decided_by: auth?.user?.id ?? null,
      decided_at: now,
    }))
  );
  if (error) {
    return { ok: false, error: /paid_hours|invalid input value for enum/i.test(error.message) ? "This needs the latest database update (migration 0116) to be run in Supabase first." : `Couldn't save: ${error.message}` };
  }
  for (const p of ["/roster", "/roster/costs", "/roster/leave", "/roster/coverage", "/calendar", "/dashboard"]) revalidatePath(p);
  return { ok: true, saved: list.length };
}

/** For the dialog: the suggestions for one public holiday. */
export async function loadStatHolidayPlan(date: string): Promise<StatPlan | { error: string }> {
  const refused = await managementOnly();
  if (refused) return { error: refused };
  return (await getStatHolidayPlan(date)) ?? { error: "That date isn't a public holiday." };
}
