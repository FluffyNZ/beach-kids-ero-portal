"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { absenceId, absenceNote } from "@/lib/data/absence-records";
import { loadAbsencePlanner } from "@/lib/data/planned-absences";
import { isValidDate } from "@/lib/calendar/dates";
import { mondayOfDateString } from "@/lib/utils";
import { AWAY_REASON_LABEL, type AwayReason } from "@/lib/time-away";
import type { AbsenceEntry, AbsenceResult } from "@/lib/planned-absences";

const fail = (error: string): AbsenceResult => ({ ok: false, error });
const invalid = "Check the children and dates, then try again.";
const unavailable = "Couldn’t verify bookings, absences and fees. Refresh and try again.";
const refused = "Only an admin can manage absence fees.";
const validWeek = (week: string) => isValidDate(week) && mondayOfDateString(week) === week;

function refresh(ids: Set<string>) {
  for (const id of ids) revalidatePath("/children/" + id);
  for (const path of ["/children/hours/absences", "/children/hours", "/dashboard", "/calendar",
    "/roster/attendance-roll", "/roster/ratios", "/my", "/fees", "/finances", "/finances/fees"]) revalidatePath(path);
}

export async function savePlannedAbsences(input: {
  weekStart: string; entries: AbsenceEntry[]; reason: AwayReason; note: string;
}): Promise<AbsenceResult> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin" || ("active" in profile && profile.active === false)) return fail(refused);
  if (!input || !validWeek(input.weekStart) || !Array.isArray(input.entries) || !input.entries.length ||
      input.entries.length > 500 || typeof input.reason !== "string" ||
      !Object.prototype.hasOwnProperty.call(AWAY_REASON_LABEL, input.reason) ||
      typeof input.note !== "string" || input.note.length > 220) return fail(invalid);

  const { weekStart, entries, reason, note } = input;
  const fresh = await loadAbsencePlanner(weekStart).catch(() => null);
  if (!fresh) return fail(unavailable);
  const byChild = new Map(fresh.week.rows.map(row => [row.childId, row]));
  const seen = new Set<string>();
  const rows = [];
  for (const entry of entries) {
    if (!entry || !["charge", "waive"].includes(entry.charge)) return fail(invalid);
    const { childId, date, charge } = entry;
    const key = childId + ":" + date;
    if (seen.has(key)) return fail("Each child and date can only be selected once.");
    seen.add(key);
    const cell = byChild.get(childId)?.cells.find(c => c.date === date);
    if (!cell || cell.blocked || cell.existing || !(cell.hours > 0)) {
      return fail("One or more days are no longer available. Nothing was saved. Refresh and review your selection.");
    }
    rows.push({
      id: absenceId(childId, date, fresh.cancelledCounts.get(key) ?? 0),
      child_id: childId, start_date: date, end_date: date, reason,
      note: absenceNote(charge, note), created_by: profile.id,
    });
  }
  // A single bulk insert: a duplicate primary key rolls back the entire selection.
  const { error } = await createClient().from("child_time_away").insert(rows);
  if (error) return fail(error.code === "23505" ? "An absence was just saved for one of these days. Refresh and review." :
    "Couldn’t save the absences. Refresh and check the week before trying again.");
  refresh(new Set(rows.map(row => row.child_id)));
  return { ok: true, count: rows.length };
}

export async function cancelPlannedAbsence(input: {
  weekStart: string; childId: string; date: string; id: string;
}): Promise<AbsenceResult> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin" || ("active" in profile && profile.active === false)) return fail(refused);
  if (!input || !validWeek(input.weekStart) || !input.id || !input.childId) return fail(invalid);
  const { weekStart, childId, date, id } = input;
  const fresh = await loadAbsencePlanner(weekStart).catch(() => null);
  if (!fresh) return fail(unavailable);
  const cell = fresh.week.rows.find(row => row.childId === childId)?.cells.find(c => c.date === date);
  if (!cell?.canCancel || cell.existing?.id !== id) return fail("That day can no longer be cancelled. Refresh to see the latest week.");
  const { data, error } = await createClient().from("child_time_away")
    .update({ cancelled_at: new Date().toISOString(), cancelled_by: profile.id })
    .eq("id", id).eq("child_id", childId).eq("start_date", date).eq("end_date", date)
    .is("cancelled_at", null).select("id");
  if (error || data?.length !== 1) return fail("Couldn’t cancel this absence. Refresh and check the week.");
  refresh(new Set([childId]));
  return { ok: true, count: 1 };
}
