"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementRole } from "@/lib/access";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { getAvailabilityContext, getOneOffChanges } from "@/lib/data/staff-availability";
import { addDays, mondayOfDateString } from "@/lib/utils";
import { availabilityOn, checkShift, longDay, oneOffPattern, protectedReason, weekdayKey, type DayAvailability, type LeaveLike, type OneOffChange, type OneOffSave } from "@/lib/staff-availability";

// One-off availability: a person's availability on particular dates, instead
// of their regular pattern (migration 0164). Shared by Leave & availability,
// the weekly roster and the staff profile.
//
// Saving here only ever writes availability. No shift, leave, hours, pay,
// room or attendance record is created, changed or removed. If someone is now
// outside their availability on an approved roster, that roster gets the
// existing "changed since it was approved" flag and its approval is kept.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const MAX_WEEKS = 13;
const NOT_READY = "One-off availability needs the latest database update (migration 0164).";
const NOT_ALLOWED = "Only a manager or admin can change availability.";

export type DayShift = { id: string; weekId: string; start: string; end: string };
export type AvailabilityDays = { days: DayAvailability[]; shifts: Record<string, DayShift[]> };
type Fail = { ok: false; error: string };

async function allowed(): Promise<boolean> {
  const profile = await getCurrentProfile();
  return Boolean(profile && isManagementRole(profile.role));
}

/** Everything about one person's dates from `start` to `end`. Leave that can't be read is a failure, never "no leave". */
async function loadDays(staffId: string, start: string, end: string): Promise<({ ok: true } & AvailabilityDays) | Fail> {
  const supabase = createClient();
  const [context, oneOff, leave, shifts] = await Promise.all([
    getAvailabilityContext(start, end),
    getOneOffChanges(start, end, { staffId, withNotes: true }),
    supabase.from("staff_leave").select("id, staff_id, leave_type, status, start_date, end_date, start_time, end_time").eq("staff_id", staffId).lte("start_date", end).gte("end_date", start),
    supabase.from("roster_shifts").select("id, week_id, shift_date, start_time, end_time").eq("staff_id", staffId).gte("shift_date", start).lte("shift_date", end),
  ]);
  if (oneOff.state === "missing") return { ok: false, error: NOT_READY };
  if (oneOff.state === "error" || leave.error || shifts.error) return { ok: false, error: "Their availability couldn’t be loaded. Check your connection and try again." };
  const days: DayAvailability[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!weekdayKey(d)) continue;
    days.push(
      availabilityOn({ availability: context.byStaff[staffId] ?? null, staffId, date: d, leave: (leave.data ?? []) as LeaveLike[], centreDay: context.centreDays[d], usualHours: context.usualHours, oneOffs: oneOff.list })
    );
  }
  const byDate: Record<string, DayShift[]> = {};
  for (const s of (shifts.data ?? []) as Array<{ id: string; week_id: string; shift_date: string; start_time: string; end_time: string }>)
    (byDate[s.shift_date] ??= []).push({ id: s.id, weekId: s.week_id, start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5) });
  return { ok: true, days, shifts: byDate };
}

/** One person's availability for `weeks` whole weeks from the week holding `from`, with the private notes. */
export async function loadAvailabilityWeeks(staffId: string, from: string, weeks = 1): Promise<({ ok: true } & AvailabilityDays) | Fail> {
  if (!(await allowed())) return { ok: false, error: NOT_ALLOWED };
  if (!DATE.test(from)) return { ok: false, error: "Choose a week." };
  const monday = mondayOfDateString(from);
  const n = Math.min(MAX_WEEKS, Math.max(1, Math.floor(weeks)));
  return loadDays(staffId, monday, addDays(monday, 7 * (n - 1) + 4));
}

export type SaveAvailabilityResult = { ok: true; saved: string[]; removed: string[]; conflicts: { date: string; start: string; end: string }[]; flaggedWeeks: number } | Fail;

/** Saves one-off changes for a person, all together or not at all. `link` marks the dates as a day swap. */
export async function saveAvailabilityChanges(input: { staffId: string; firstName: string; changes: OneOffSave[]; link?: boolean }): Promise<SaveAvailabilityResult> {
  if (!(await allowed())) return { ok: false, error: NOT_ALLOWED };
  const { staffId, changes } = input;
  const name = input.firstName.trim() || "They";
  if (changes.length === 0) return { ok: false, error: "Nothing has been changed." };
  for (const c of changes) {
    if (!DATE.test(c.date) || !weekdayKey(c.date)) return { ok: false, error: "Choose dates from Monday to Friday." };
    if (c.status === "available" && (!TIME.test(c.start ?? "") || !TIME.test(c.end ?? "") || c.end! <= c.start!)) return { ok: false, error: `${longDay(c.date)}: the finish time must be after the start time.` };
    if ((c.note ?? "").length > 500) return { ok: false, error: "Keep the note under 500 characters." };
  }
  const dates = changes.map((c) => c.date).sort();
  if (dates[dates.length - 1] > addDays(dates[0], 7 * MAX_WEEKS * 2)) return { ok: false, error: "Those dates are too far apart to save together." };
  const loaded = await loadDays(staffId, dates[0], dates[dates.length - 1]);
  if (!loaded.ok) return loaded;
  const dayOf = new Map(loaded.days.map((d) => [d.date, d]));

  // Leave and closures come first: a one-off change can't be recorded over them (taking one off always can).
  for (const c of changes) {
    const reason = c.status === "regular" ? null : protectedReason(dayOf.get(c.date)!, name);
    if (reason) return { ok: false, error: `${longDay(c.date)}: ${reason} Nothing was saved.` };
  }

  // Shifts that will no longer fit. They stay exactly as they are; approved rosters are flagged for review.
  const conflicts: { date: string; start: string; end: string }[] = [];
  const reviewWeeks = new Set<string>();
  for (const c of changes) {
    const before = dayOf.get(c.date)!;
    const after: DayAvailability = c.status === "regular" ? { ...before, oneOff: null, pattern: before.regular } : { ...before, pattern: oneOffPattern({ status: c.status, start_time: c.start, end_time: c.end }) };
    for (const s of loaded.shifts[c.date] ?? []) {
      if (checkShift(after, s.start, s.end, name).level !== "conflict") continue;
      conflicts.push({ date: c.date, start: s.start, end: s.end });
      if (checkShift(before, s.start, s.end, name).level !== "conflict") reviewWeeks.add(s.weekId);
    }
  }

  const { data, error } = await (createClient() as any).rpc("staff_availability_save", { p_staff: staffId, p_changes: changes, p_link: Boolean(input.link) && changes.length > 1, p_review_weeks: [...reviewWeeks] });
  if (error) {
    const m = String(error.message ?? "");
    if (error.code === "PGRST202" || /schema cache/i.test(m)) return { ok: false, error: NOT_READY };
    if (/not_allowed/.test(m)) return { ok: false, error: NOT_ALLOWED };
    if (/availability_changed/.test(m)) return { ok: false, error: "Someone else has changed one of these dates since you opened this. Nothing was saved. Close this and open it again to see their change." };
    return { ok: false, error: "The change couldn’t be saved, and nothing was changed. Check your connection and try again." };
  }
  revalidatePath("/roster");
  revalidatePath("/roster/leave");
  revalidatePath(`/staff/${staffId}`);
  return { ok: true, saved: changes.filter((c) => c.status !== "regular").map((c) => c.date), removed: changes.filter((c) => c.status === "regular").map((c) => c.date), conflicts, flaggedWeeks: Number((data as { flagged_weeks?: number } | null)?.flagged_weeks ?? 0) };
}

export type AvailabilityHistoryEntry = { id: number; date: string; action: "added" | "edited" | "removed"; before: HistoryState | null; after: HistoryState | null; by: string | null; at: string };
type HistoryState = Pick<OneOffChange, "status" | "start_time" | "end_time"> & { note: string | null };

/** Every one-off change recorded for a person, newest first: added, edited and removed. */
export async function loadAvailabilityHistory(staffId: string): Promise<{ ok: true; entries: AvailabilityHistoryEntry[]; more: boolean } | Fail> {
  if (!(await allowed())) return { ok: false, error: NOT_ALLOWED };
  const LIMIT = 100;
  const [{ data, error }, profiles] = await Promise.all([
    (createClient().from("staff_availability_exception_log") as any).select("id, on_date, action, before, after, changed_by, changed_at").eq("staff_id", staffId).order("id", { ascending: false }).limit(LIMIT + 1),
    getProfilesMap(),
  ]);
  if (error) return { ok: false, error: "The history couldn’t be loaded. Try again." };
  const pick = (x: any): HistoryState | null => (x ? { status: x.status, start_time: x.start_time ?? null, end_time: x.end_time ?? null, note: x.note ?? null } : null);
  const rows = (data ?? []) as any[];
  return { ok: true, more: rows.length > LIMIT, entries: rows.slice(0, LIMIT).map((r) => ({ id: r.id, date: r.on_date, action: r.action, before: pick(r.before), after: pick(r.after), by: r.changed_by ? profiles.get(r.changed_by)?.full_name ?? null : null, at: r.changed_at })) };
}
