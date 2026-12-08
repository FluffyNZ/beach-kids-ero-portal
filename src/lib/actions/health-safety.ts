"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createHazardCheck } from "@/lib/actions/hazard-checks";
import { getRoomsWithHazardTemplates } from "@/lib/data/hazard-checks";
import { healthSafetySchemaReady } from "@/lib/data/health-safety";
import { fridayOf, isIsoDate, isWeekday, nzToday, weekStartOf, type RiskLevel } from "@/lib/health-safety/dates";

export type HsResult<T = {}> = ({ success: true } & T) | { success: false; error: string };

const RISKS: RiskLevel[] = ["low", "medium", "high"];

async function signedIn(): Promise<boolean> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return Boolean(user);
}

function revalidateHealthSafety(roomId?: string, date?: string, checkId?: string | null) {
  revalidatePath("/records");
  revalidatePath("/records/hazards");
  revalidatePath("/records/hazards/register");
  if (roomId) revalidatePath(`/records/hazards/rooms/${roomId}`);
  if (roomId && date) revalidatePath(`/records/hazards/rooms/${roomId}/${date}`);
  if (checkId) revalidatePath(`/records/hazards/${checkId}`);
  revalidatePath("/dashboard");
}

function cleanText(value: unknown, max: number): string | null {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s) return null;
  return s.slice(0, max);
}

/** Finds (or starts) the room's chart for the week the date falls in. */
async function ensureWeekChart(roomId: string, date: string): Promise<HsResult<{ checkId: string }>> {
  const rooms = await getRoomsWithHazardTemplates();
  if (!rooms.some((r) => r.id === roomId)) return { success: false, error: "This room doesn't have a hazard checklist set up." };
  if (!isIsoDate(date)) return { success: false, error: "Choose a valid date." };
  if (!isWeekday(date)) return { success: false, error: "Checks are recorded for weekdays only." };
  if (date > nzToday()) return { success: false, error: "A check can't be recorded for a future date." };
  const result = await createHazardCheck(roomId, weekStartOf(date));
  if (!result.success) return { success: false, error: result.error };
  return { success: true, checkId: result.id };
}

/** Finds (or creates) the sign-off row for one day of a week's chart. */
async function ensureDayRow(checkId: string, date: string): Promise<HsResult<{ row: any }>> {
  const supabase = createClient();
  const { data: existing } = await supabase
    .from("hazard_check_daily_signoffs")
    .select("*")
    .eq("check_id", checkId)
    .eq("check_date", date)
    .maybeSingle();
  if (existing) return { success: true, row: existing };
  const { data: inserted, error } = await supabase
    .from("hazard_check_daily_signoffs")
    .insert({ check_id: checkId, check_date: date } as any)
    .select("*")
    .single();
  if (error || !inserted) return { success: false, error: `Could not set up this day's record: ${error?.message ?? "unknown error"}` };
  return { success: true, row: inserted };
}

// ---------------------------------------------------------------------------
// Daily room check
// ---------------------------------------------------------------------------

export type SaveDailyCheckInput = {
  roomId: string;
  date: string;
  /** Keys of the items ticked ("category|sort_order|item_text"). */
  checkedKeys: string[];
  staffId: string | null;
  completedTime: string | null;
  notes: string | null;
  /** True for "Save and sign off". A plain save never signs anything off. */
  signOff: boolean;
};

export async function saveDailyCheck(
  input: SaveDailyCheckInput
): Promise<HsResult<{ checkId: string; signedOff: boolean; savedAt: string }>> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  const staffId = input.staffId?.trim() || null;
  const time = input.completedTime?.trim() || null;
  if (time && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) return { success: false, error: "Enter the time as HH:MM." };
  if (input.signOff && !staffId) return { success: false, error: "Choose who completed the check before signing it off." };
  const notes = cleanText(input.notes, 2000);

  const chart = await ensureWeekChart(input.roomId, input.date);
  if (!chart.success) return chart;
  const day = await ensureDayRow(chart.checkId, input.date);
  if (!day.success) return day;

  const supabase = createClient();
  const ready = await healthSafetySchemaReady();

  if (staffId) {
    const { data: person } = await supabase.from("staff").select("id").eq("id", staffId).maybeSingle();
    if (!person) return { success: false, error: "That staff member couldn't be found. Choose someone from the list." };
  }

  const { data: itemRows } = await supabase.from("hazard_check_items").select("id, category, sort_order, item_text, is_checked").eq("check_id", chart.checkId);
  const items = (itemRows ?? []) as any[];
  const wanted = new Set(input.checkedKeys);
  const ticked = items.filter((i) => wanted.has(`${i.category}|${i.sort_order}|${i.item_text}`));

  const now = new Date().toISOString();
  const row = day.row as any;
  const willBeSignedOff = input.signOff || Boolean(row.signed_off);
  const update: Record<string, unknown> = {
    staff_id: staffId,
    completed_time: time,
    signed_off: willBeSignedOff,
    signed_off_at: willBeSignedOff ? row.signed_off_at ?? now : null,
  };
  if (ready) {
    update.items_checked = ticked.map((i) => i.id);
    update.notes = notes;
    update.saved_at = row.saved_at ?? now;
  }

  const { error } = await (supabase.from("hazard_check_daily_signoffs") as any).update(update as any).eq("id", row.id);
  if (error) return { success: false, error: `Could not save this check: ${error.message}` };

  // The week's chart keeps a tick for any item checked during the week.
  // Before migration 0070 that weekly tick is the only place ticks are kept,
  // so it follows this form exactly.
  const toTick = ticked.filter((i) => !i.is_checked).map((i) => i.id);
  const toUntick = ready ? [] : items.filter((i) => i.is_checked && !wanted.has(`${i.category}|${i.sort_order}|${i.item_text}`)).map((i) => i.id);
  if (toTick.length) await (supabase.from("hazard_check_items") as any).update({ is_checked: true } as any).in("id", toTick);
  if (toUntick.length) await (supabase.from("hazard_check_items") as any).update({ is_checked: false } as any).in("id", toUntick);

  revalidateHealthSafety(input.roomId, input.date, chart.checkId);
  return { success: true, checkId: chart.checkId, signedOff: willBeSignedOff, savedAt: (update.saved_at as string) ?? now };
}

/** Takes the sign-off off a day's record (the record itself is kept). */
export async function removeDailySignOff(roomId: string, date: string): Promise<HsResult> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  const supabase = createClient();
  const { data: check } = await supabase.from("hazard_checks").select("id").eq("room_id", roomId).eq("week_start_date", weekStartOf(date)).maybeSingle();
  if (!check) return { success: false, error: "That check couldn't be found." };
  const { error } = await (supabase.from("hazard_check_daily_signoffs") as any)
    .update({ signed_off: false, signed_off_at: null } as any)
    .eq("check_id", (check as any).id)
    .eq("check_date", date);
  if (error) return { success: false, error: `Could not update the sign-off: ${error.message}` };
  revalidateHealthSafety(roomId, date, (check as any).id);
  return { success: true };
}

// ---------------------------------------------------------------------------
// Hazards found during a check, and their follow-up
// ---------------------------------------------------------------------------

export type HazardInput = { description: string; risk: RiskLevel; owner: string | null; dueDate: string | null };

function validateHazard(input: HazardInput): string | null {
  if (!input.description?.trim()) return "Describe the hazard and where it is.";
  if (input.description.trim().length > 1000) return "Keep the description under 1000 characters.";
  if (!RISKS.includes(input.risk)) return "Choose a risk level.";
  if (input.owner && input.owner.trim().length > 120) return "Keep the owner under 120 characters.";
  if (input.dueDate && !isIsoDate(input.dueDate)) return "Choose a valid due date.";
  return null;
}

export async function addHazardFromCheck(roomId: string, date: string, input: HazardInput): Promise<HsResult<{ id: string; checkId: string }>> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  const problem = validateHazard(input);
  if (problem) return { success: false, error: problem };
  const chart = await ensureWeekChart(roomId, date);
  if (!chart.success) return chart;
  const ready = await healthSafetySchemaReady();
  const supabase = createClient();
  const payload: Record<string, unknown> = {
    check_id: chart.checkId,
    hazard_description: input.description.trim(),
    risk_level: input.risk,
  };
  if (ready) {
    payload.found_on = date;
    payload.owner = cleanText(input.owner, 120);
    payload.due_date = input.dueDate || null;
  }
  const { data, error } = await supabase.from("hazard_log_entries").insert(payload as any).select("id").single();
  if (error || !data) return { success: false, error: `Could not record this hazard: ${error?.message ?? "unknown error"}` };
  // Recording a hazard never changes the day's sign-off.
  revalidateHealthSafety(roomId, date, chart.checkId);
  return { success: true, id: (data as any).id, checkId: chart.checkId };
}

async function loadHazard(id: string): Promise<{ row: any; roomId: string } | null> {
  const supabase = createClient();
  const { data: row } = await supabase.from("hazard_log_entries").select("*").eq("id", id).maybeSingle();
  if (!row) return null;
  const { data: check } = await supabase.from("hazard_checks").select("room_id").eq("id", (row as any).check_id).maybeSingle();
  return { row, roomId: (check as any)?.room_id ?? "" };
}

export async function updateHazardDetails(id: string, input: HazardInput): Promise<HsResult> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  const problem = validateHazard(input);
  if (problem) return { success: false, error: problem };
  const found = await loadHazard(id);
  if (!found) return { success: false, error: "That hazard couldn't be found." };
  const ready = await healthSafetySchemaReady();
  const update: Record<string, unknown> = { hazard_description: input.description.trim(), risk_level: input.risk };
  if (ready) {
    update.owner = cleanText(input.owner, 120);
    update.due_date = input.dueDate || null;
  }
  const supabase = createClient();
  const { error } = await (supabase.from("hazard_log_entries") as any).update(update as any).eq("id", id);
  if (error) return { success: false, error: `Could not save the hazard: ${error.message}` };
  revalidateHealthSafety(found.roomId, found.row.found_on ?? undefined, found.row.check_id);
  return { success: true };
}

/** Completes a hazard's follow-up. The check it was found on is untouched. */
export async function completeHazardFollowUp(id: string, actionTaken: string): Promise<HsResult> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  const action = cleanText(actionTaken, 2000);
  if (!action) return { success: false, error: "Say what was done to make it safe." };
  const found = await loadHazard(id);
  if (!found) return { success: false, error: "That hazard couldn't be found." };
  if (found.row.resolved) return { success: true };
  const ready = await healthSafetySchemaReady();
  const update: Record<string, unknown> = { resolved: true, resolved_at: new Date().toISOString() };
  if (ready) update.action_taken = action;
  const supabase = createClient();
  const { error } = await (supabase.from("hazard_log_entries") as any).update(update as any).eq("id", id);
  if (error) return { success: false, error: `Could not complete the follow-up: ${error.message}` };
  revalidateHealthSafety(found.roomId, found.row.found_on ?? undefined, found.row.check_id);
  return { success: true };
}

/** Reopens a hazard. What was recorded about the earlier follow-up is kept. */
export async function reopenHazard(id: string): Promise<HsResult> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  const found = await loadHazard(id);
  if (!found) return { success: false, error: "That hazard couldn't be found." };
  const supabase = createClient();
  const { error } = await (supabase.from("hazard_log_entries") as any).update({ resolved: false, resolved_at: null } as any).eq("id", id);
  if (error) return { success: false, error: `Could not reopen the hazard: ${error.message}` };
  revalidateHealthSafety(found.roomId, found.row.found_on ?? undefined, found.row.check_id);
  return { success: true };
}

/** Deletes a hazard recorded by mistake. */
export async function deleteHazardEntry(id: string): Promise<HsResult> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  const found = await loadHazard(id);
  if (!found) return { success: false, error: "That hazard couldn't be found." };
  const supabase = createClient();
  const { error } = await supabase.from("hazard_log_entries").delete().eq("id", id);
  if (error) return { success: false, error: `Could not delete the hazard: ${error.message}` };
  revalidateHealthSafety(found.roomId, found.row.found_on ?? undefined, found.row.check_id);
  return { success: true };
}

// ---------------------------------------------------------------------------
// Friday weekly sign-off — separate from the daily sign-offs
// ---------------------------------------------------------------------------

export async function signOffWeek(checkId: string, input: { staffId: string; notes: string | null }): Promise<HsResult> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  if (!(await healthSafetySchemaReady())) return { success: false, error: "The weekly sign-off needs database update 0070." };
  if (!input.staffId) return { success: false, error: "Choose who is signing off the week." };
  const supabase = createClient();
  const { data: check } = await supabase.from("hazard_checks").select("id, room_id, week_start_date, week_signed_off").eq("id", checkId).maybeSingle();
  const c = check as any;
  if (!c) return { success: false, error: "That week's chart couldn't be found." };
  if (c.week_signed_off) return { success: true };
  if (nzToday() < fridayOf(c.week_start_date)) return { success: false, error: "The weekly sign-off opens on the Friday of that week." };
  const { data: person } = await supabase.from("staff").select("id").eq("id", input.staffId).maybeSingle();
  if (!person) return { success: false, error: "That staff member couldn't be found." };
  const { error } = await (supabase.from("hazard_checks") as any)
    .update({ week_signed_off: true, week_signed_off_by: input.staffId, week_signed_off_at: new Date().toISOString(), week_signoff_notes: cleanText(input.notes, 2000) } as any)
    .eq("id", checkId);
  if (error) return { success: false, error: `Could not sign off the week: ${error.message}` };
  revalidateHealthSafety(c.room_id, undefined, checkId);
  return { success: true };
}

export async function undoWeekSignOff(checkId: string): Promise<HsResult> {
  if (!(await signedIn())) return { success: false, error: "Please sign in again." };
  if (!(await healthSafetySchemaReady())) return { success: false, error: "The weekly sign-off needs database update 0070." };
  const supabase = createClient();
  const { data: check } = await supabase.from("hazard_checks").select("id, room_id").eq("id", checkId).maybeSingle();
  if (!check) return { success: false, error: "That week's chart couldn't be found." };
  const { error } = await (supabase.from("hazard_checks") as any)
    .update({ week_signed_off: false, week_signed_off_by: null, week_signed_off_at: null } as any)
    .eq("id", checkId);
  if (error) return { success: false, error: `Could not update the weekly sign-off: ${error.message}` };
  revalidateHealthSafety((check as any).room_id, undefined, checkId);
  return { success: true };
}
