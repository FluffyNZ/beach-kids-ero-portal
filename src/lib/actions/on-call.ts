"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementRole } from "@/lib/access";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getDayStatuses } from "@/lib/data/day-status";
import { ensureRosterWeek } from "@/lib/actions/roster";
import { isClosedKind } from "@/lib/day-status";
import { onCallProblem } from "@/lib/on-call";
import { weekdayKey } from "@/lib/staff-availability";
import { mondayOfDateString } from "@/lib/utils";

// On call days (0165). These only ever write roster_on_call and, on an
// approved roster, the existing "changed since it was approved" flag. No
// shift, leave, hours, pay or availability record is created or changed.

export type OnCallResult = { ok: true } | { ok: false; error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const fail = (error: string): OnCallResult => ({ ok: false, error });
const NOT_ALLOWED = "Only a manager or admin can change who's on call.";
const tableMissing = (e: { code?: string; message?: string }) => e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? "");

const table = () => createClient().from("roster_on_call" as any) as any;

async function allowed() {
  const profile = await getCurrentProfile();
  return Boolean(profile && isManagementRole(profile.role));
}

async function finish(weekId: string): Promise<OnCallResult> {
  const { error } = await (createClient().from("roster_weeks") as any).update({ needs_review: true, last_modified_at: new Date().toISOString() }).eq("id", weekId).eq("status", "approved");
  for (const path of ["/roster", "/my", "/my/roster"]) revalidatePath(path);
  return error ? fail("That's saved, but the approved roster couldn't be marked as changed. Refresh the page and check its status.") : { ok: true };
}

export async function saveOnCall(input: { id: string | null; staffId: string; date: string; start: string | null; end: string | null; notes: string }): Promise<OnCallResult> {
  if (!(await allowed())) return fail(NOT_ALLOWED);
  const { id, staffId, date, start, end } = input;
  if (!staffId) return fail("Choose who's on call.");
  if (!DATE.test(date) || !weekdayKey(date)) return fail("Choose a date from Monday to Friday.");
  if ((start && !TIME.test(start)) || (end && !TIME.test(end))) return fail("Check the times.");
  const notes = input.notes.trim() || null;
  if (notes && notes.length > 300) return fail("Keep the note under 300 characters.");

  const supabase = createClient();
  const [person, shifts, leave, day] = await Promise.all([
    supabase.from("staff").select("full_name, status").eq("id", staffId).maybeSingle(),
    supabase.from("roster_shifts").select("staff_id, shift_date, start_time, end_time").eq("staff_id", staffId).eq("shift_date", date),
    supabase.from("staff_leave").select("staff_id, leave_type, status, start_date, end_date, start_time, end_time").eq("staff_id", staffId).lte("start_date", date).gte("end_date", date),
    getDayStatuses(date, date).catch(() => null),
  ]);
  if (person.error || shifts.error || leave.error || !day || !day.complete) return fail("Their shifts, leave and the centre's closures couldn't be checked, so nothing was saved. Try again.");
  const staff = person.data as { full_name: string; status: string } | null;
  if (!staff || staff.status !== "active") return fail("Choose an active staff member.");
  const status = day.statuses[date];
  const problem = onCallProblem({ staffId, name: staff.full_name.split(" ")[0], date, start, end, shifts: (shifts.data ?? []) as any[], leave: (leave.data ?? []) as any[], closed: Boolean(status && isClosedKind(status.kind)) });
  if (problem) return fail(problem);

  const values = { start_time: start, end_time: end, notes };
  let weekId: string;
  let error: { code?: string; message?: string } | null = null;
  if (id) {
    const res = await table().update(values).eq("id", id).eq("staff_id", staffId).eq("on_date", date).select("week_id");
    error = res.error;
    if (!error && !res.data?.length) return fail("That on call day is no longer there. Refresh the roster.");
    weekId = res.data?.[0]?.week_id;
  } else {
    try {
      ({ weekId } = await ensureRosterWeek(mondayOfDateString(date)));
    } catch {
      return fail("The roster week couldn't be opened, so nothing was saved. Try again.");
    }
    ({ error } = await table().insert({ ...values, week_id: weekId, staff_id: staffId, on_date: date }));
  }
  if (error) {
    if (error.code === "23505") return fail(`${staff.full_name.split(" ")[0]} is already on call that day. Refresh the roster to change it.`);
    if (tableMissing(error)) return fail("On call needs the latest database update (migration 0165).");
    return fail("It couldn't be saved. Check your connection and try again.");
  }
  return finish(weekId);
}

export async function removeOnCall(id: string): Promise<OnCallResult> {
  if (!(await allowed())) return fail(NOT_ALLOWED);
  const { data, error } = await table().delete().eq("id", id).select("week_id");
  if (error) return fail("It couldn't be removed. Check your connection and try again.");
  // Already gone: what was asked for is true.
  if (!data?.length) {
    revalidatePath("/roster");
    return { ok: true };
  }
  return finish(data[0].week_id);
}
