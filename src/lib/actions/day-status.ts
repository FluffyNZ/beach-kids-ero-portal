"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getDayStatuses } from "@/lib/data/day-status";
import { DAY_STATUS_LABEL, planDayChange, rowFor, statusLabel, type DayStatusKind } from "@/lib/day-status";
import { formatShortDate } from "@/lib/utils";

// Sets a date's status from the Roster's date heading. The only thing it
// changes is the Calendar's closure / reduced-hours record for that date —
// the same record the Calendar, expected fees and the roll already read.
// It never touches bookings, attendance, staff shifts, leave, payroll or
// invoices. Shifts already on a closed day stay as they are; the Roster
// flags them for review.

export type DayStatusResult =
  | { success: true; message: string; label: string | null; shiftsOnDay: number }
  | { success: false; error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS: DayStatusKind[] = ["open", "reduced", "holiday", "closed"];

export async function setDayStatus(input: {
  date: string;
  kind: DayStatusKind;
  reason?: string | null;
  opens?: string | null;
  closes?: string | null;
}): Promise<DayStatusResult> {
  const date = input.date;
  if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { success: false, error: "Choose a date." };
  if (!KINDS.includes(input.kind)) return { success: false, error: "Choose how the centre is operating that day." };
  const reason = (input.reason ?? "").replace(/\s+/g, " ").trim() || null;
  if (reason && reason.length > 60) return { success: false, error: "Keep the reason to 60 characters or fewer." };
  const opens = input.opens?.slice(0, 5) || null;
  const closes = input.closes?.slice(0, 5) || null;
  if (input.kind === "reduced") {
    if (!opens || !TIME.test(opens)) return { success: false, error: "Enter the opening time." };
    if (!closes || !TIME.test(closes)) return { success: false, error: "Enter the closing time." };
    if (closes <= opens) return { success: false, error: "The closing time must be after the opening time." };
  }

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Please sign in again." };

  const current = await getDayStatuses(date, date, supabase);
  if (!current.complete) return { success: false, error: "Couldn't read the Calendar just now, so nothing was changed. Try again in a moment." };
  const now = current.statuses[date];
  const when = formatShortDate(date);
  if (now.locked?.kind === "public_holiday") {
    return { success: false, error: `${now.locked.name} is a New Zealand public holiday, so the centre is always closed on ${when}.` };
  }
  if (now.locked?.kind === "christmas_break") {
    return { success: false, error: `${when} is part of the Christmas break in Settings. Change the break dates there, or add a Calendar closure for the break.` };
  }
  if (now.locked?.kind === "calendar") return { success: false, error: now.locked.message };

  const next = input.kind === "open" ? null : rowFor(input.kind, reason, opens, closes);
  const ops = planDayChange(date, now.records, next);
  if (ops.length === 0) return { success: true, message: `${when} is already open as usual.`, label: null, shiftsOnDay: 0 };

  for (const op of ops) {
    if (op.op === "update") {
      const { data, error } = await (supabase.from("centre_events") as any).update({ ...op.fields, updated_by: user.id }).eq("id", op.id).select("id");
      if (error) return { success: false, error: `Couldn't update the Calendar: ${error.message}` };
      if (!data || data.length === 0) return { success: false, error: "That Calendar entry has just been changed or removed. Refresh the roster and try again." };
    } else if (op.op === "insert") {
      const { error } = await (supabase.from("centre_events") as any).insert({ ...op.row, created_by: user.id, updated_by: user.id });
      if (error) return { success: false, error: `Couldn't add the day to the Calendar: ${error.message}` };
    } else if (op.op === "copy") {
      const { data: src, error: readError } = await (supabase.from("centre_events") as any)
        .select("title, category, all_day, start_time, end_time, location, notes")
        .eq("id", op.fromId)
        .maybeSingle();
      if (readError || !src) return { success: false, error: "Couldn't split the Calendar entry. Refresh the roster and check the Calendar." };
      const { error } = await (supabase.from("centre_events") as any).insert({
        ...src,
        start_date: op.start_date,
        end_date: op.end_date,
        created_by: user.id,
        updated_by: user.id,
      });
      if (error) return { success: false, error: `Couldn't split the Calendar entry: ${error.message}` };
    } else {
      const { error } = await supabase.from("centre_events").delete().eq("id", op.id);
      if (error) return { success: false, error: `Couldn't update the Calendar: ${error.message}` };
    }
  }

  // Shifts are never changed — just counted so the Roster can say they're flagged.
  const { data: shiftRows } = await supabase.from("roster_shifts").select("id").eq("shift_date", date);
  const shiftsOnDay = (shiftRows ?? []).length;

  for (const p of ["/roster", "/roster/costs", "/roster/coverage", "/roster/ratios", "/roster/leave", "/calendar", "/dashboard", "/"]) revalidatePath(p);

  const label = statusLabel(input.kind, reason, opens, closes);
  const closedNow = input.kind === "closed" || input.kind === "holiday";
  const shiftNote =
    closedNow && shiftsOnDay > 0
      ? ` ${shiftsOnDay === 1 ? "1 shift is" : `${shiftsOnDay} shifts are`} still rostered that day and flagged for you to review.`
      : "";
  return {
    success: true,
    message: `${when}: ${label ?? DAY_STATUS_LABEL.open}. The Calendar has been updated.${shiftNote}`,
    label,
    shiftsOnDay,
  };
}
