"use server";
// Roster → Hours & pay (0117): a manager confirms the hours each person
// actually worked in a week. Nothing is sent to Smartly; shifts and leave
// aren't changed.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { confirmProblems, WEEKDAY_KEYS, type WeekdayKey } from "@/lib/payroll-week";
import { mondayOfDateString } from "@/lib/utils";

type Result = { ok: true; saved: number } | { ok: false; error: string };
const NOT_READY = "Confirming hours worked needs the latest database update (migration 0117) to be run in Supabase first.";

export async function confirmHoursWorked(weekStart: string, entries: Array<{ staffId: string; hours: Record<WeekdayKey, number>; notes?: string | null }>): Promise<Result> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || mondayOfDateString(weekStart) !== weekStart) return { ok: false, error: "Choose a week." };
  if (!entries.length) return { ok: false, error: "Nothing to confirm." };
  for (const e of entries) {
    const problem = confirmProblems(e.hours);
    if (problem) return { ok: false, error: problem };
  }
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const now = new Date().toISOString();
  const { error } = await (supabase.from("staff_hours_worked") as any).upsert(
    entries.map((e) => ({
      staff_id: e.staffId,
      week_start: weekStart,
      ...Object.fromEntries(WEEKDAY_KEYS.map((k) => [`${k}_hours`, Math.round(Number(e.hours[k]) * 100) / 100])),
      notes: e.notes?.trim().slice(0, 300) || null,
      confirmed_at: now,
      confirmed_by: auth?.user?.id ?? null,
      updated_at: now,
    })),
    { onConflict: "staff_id,week_start" }
  );
  if (error) return { ok: false, error: /staff_hours_worked|does not exist|schema cache/i.test(error.message) ? NOT_READY : `Couldn't save: ${error.message}` };
  revalidatePath("/roster/hours");
  return { ok: true, saved: entries.length };
}
