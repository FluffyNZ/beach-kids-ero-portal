"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { BOOKING_DAYS } from "@/lib/booking-times";
import { awayWeekdays, type AwayRange } from "@/lib/time-away";
import { addDays } from "@/lib/utils";
import type { WeekdayHours } from "@/lib/types";

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** Gets the fee_weeks row for this Monday, creating an empty one the first
 * time it's needed — mirrors ensureRosterWeek. Viewing an empty week never
 * creates a row, only saving hours does. */
export async function ensureFeeWeek(weekStartDate: string): Promise<{ weekId: string }> {
  const supabase = createClient();
  const { data: existing } = await supabase
    .from("fee_weeks")
    .select("id")
    .eq("week_start_date", weekStartDate)
    .maybeSingle();

  if (existing) return { weekId: existing.id };

  const userId = await currentUserId();
  const { data: created, error } = await supabase
    .from("fee_weeks")
    .insert({ week_start_date: weekStartDate, created_by: userId } as any)
    .select("id")
    .single<{ id: string }>();

  if (error || !created) {
    throw new Error(`Could not create the fee week: ${error?.message ?? "unknown error"}`);
  }
  return { weekId: created.id };
}

export type SaveWeeklyHoursInput = {
  weekStartDate: string;
  entries: Array<{
    childId: string;
    hours: WeekdayHours;
    snapshot: { confirmed: WeekdayHours | null; awayDays: string[] };
  }>;
};

/** Bulk-saves every child's Mon–Fri hours for a week in one go — the hours
 * entry page holds all of a week's edits in local state and saves them
 * together rather than one request per child. A child with every day at
 * zero is still upserted (so clearing hours back to zero is saved, not
 * silently skipped). */
export async function saveWeeklyHours(input: SaveWeeklyHoursInput): Promise<{ error: string | null }> {
  if (input.entries.length === 0) return { error: null };
  if (input.entries.some((entry) => !entry.snapshot)) throw new Error("Reload Attendance before saving.");

  const { weekId } = await ensureFeeWeek(input.weekStartDate);
  const supabase = createClient();

  // Optimistic check: a tab left open must not silently confirm booked hours
  // over an absence recorded since loading, or replace another staff member's edits.
  const ids = input.entries.map((entry) => entry.childId);
  const [attendance, away] = await Promise.all([
    supabase.from("child_weekly_hours").select("child_id, mon_hours, tue_hours, wed_hours, thu_hours, fri_hours")
      .eq("week_id", weekId).in("child_id", ids),
    supabase.from("children_away").select("id, child_id, start_date, end_date")
      .lte("start_date", addDays(input.weekStartDate, 4)).gte("end_date", input.weekStartDate).in("child_id", ids),
  ]);
  // A full Supabase page can be truncated. Treat an incomplete check as a failed one.
  if (attendance.error || away.error || !attendance.data || !away.data || attendance.data.length >= 1000 || away.data.length >= 1000) {
    return { error: "Couldn't check attendance and planned absences. No hours were saved. Please try again." };
  }
  const confirmed = new Map<string, WeekdayHours>(attendance.data.map((row) => [row.child_id, row]));
  const ranges: AwayRange[] = away.data.map((r) => ({ id: r.id, childId: r.child_id, start: r.start_date, end: r.end_date }));
  for (const { childId, snapshot } of input.entries) {
    const current = confirmed.get(childId);
    const days = awayWeekdays(ranges, childId, input.weekStartDate);
    const changed = BOOKING_DAYS.some(({ key }) =>
      days.includes(key) !== snapshot.awayDays.includes(key) ||
      current?.[`${key}_hours`] !== snapshot.confirmed?.[`${key}_hours`]
    );
    if (changed) {
      return { error: "Attendance or planned absences changed since you opened this week. No hours were saved. Reload and review the week before saving again." };
    }
  }

  const rows = input.entries.map((entry) => ({
    week_id: weekId,
    child_id: entry.childId,
    mon_hours: entry.hours.mon_hours,
    tue_hours: entry.hours.tue_hours,
    wed_hours: entry.hours.wed_hours,
    thu_hours: entry.hours.thu_hours,
    fri_hours: entry.hours.fri_hours,
  }));

  const { error } = await (supabase
    .from("child_weekly_hours") as any)
    .upsert(rows as any, { onConflict: "week_id,child_id" });

  if (error) {
    throw new Error(`Could not save this week's hours: ${error.message}`);
  }

  revalidatePath("/children");
  revalidatePath("/children/hours");
  revalidatePath("/children/hours/absences");
  revalidatePath("/finances/fees");
  return { error: null };
}

export type UpdateFeeSettingsInput = {
  standard_hourly_rate: number;
  sibling_discount_percent: number;
  ece_daily_max_hours: number;
  ece_weekly_max_hours: number;
};

/** Updates the single centre-wide fee_settings row (rate, sibling discount
 * %, 20 Hours ECE caps) — everything downstream reads it live, so this is
 * the only place these numbers need to change. */
export async function updateFeeSettings(input: UpdateFeeSettingsInput) {
  const supabase = createClient();
  const userId = await currentUserId();

  const { error } = await (supabase
    .from("fee_settings") as any)
    .update({
      standard_hourly_rate: input.standard_hourly_rate,
      sibling_discount_percent: input.sibling_discount_percent,
      ece_daily_max_hours: input.ece_daily_max_hours,
      ece_weekly_max_hours: input.ece_weekly_max_hours,
      updated_by: userId,
    } as any)
    .eq("id", true);

  if (error) {
    throw new Error(`Could not save fee settings: ${error.message}`);
  }

  revalidatePath("/settings");
  revalidatePath("/children");
  revalidatePath("/children/hours");
  revalidatePath("/finances/fees");
}
