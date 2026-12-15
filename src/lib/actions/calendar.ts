"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { StaffLeaveType, StaffLeaveStatus } from "@/lib/supabase/database.types";
import { NOTE_MAX_LENGTH, validateCentreEvent, type CentreEventInput, type FieldErrors } from "@/lib/calendar/validate";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { isPhLeaveType, phLeaveProblems } from "@/lib/public-holiday-leave";
import { addDays, formatShortDate } from "@/lib/utils";

const LEAVE_TYPES: StaffLeaveType[] = ["annual", "sick", "unpaid", "other", "unavailable", "day_off", "stat_taken", "alt_taken", "ph_worked"];
const LEAVE_STATUSES: StaffLeaveStatus[] = ["requested", "approved", "declined", "cancelled"];

export type StaffLeaveResult =
  | { success: true; id: string }
  /** `confirmShift`: a stat or alternative holiday on a day with a shift — say so, and save only if confirmed. */
  | { success: false; error: string; confirmShift?: boolean };

const NEEDS_0116 = "These leave types need the latest database update (migration 0116) to be run in Supabase first.";
const missing0116 = (m: string) => /paid_hours|invalid input value for enum|staff_leave_public_holiday_day/i.test(m);

/** Public holiday leave (0116): one day, hours entered, the right kind of
 * day, nothing already recorded for it — and a stat or alternative holiday
 * on a day they're rostered needs confirming. */
async function checkPublicHolidayLeave(
  supabase: ReturnType<typeof createClient>,
  input: { id: string | null; staffId: string; type: StaffLeaveType; start: string; end: string; paidHours: number | null; confirmShift: boolean }
): Promise<{ success: false; error: string; confirmShift?: boolean } | null> {
  if (!isPhLeaveType(input.type)) return null;
  const holiday = /^\d{4}-\d{2}-\d{2}$/.test(input.start) ? getNzPublicHolidaysInRange(input.start, addDays(input.start, 1))[0] ?? null : null;
  const { data: sameDay } = await supabase
    .from("staff_leave")
    .select("id, leave_type, status")
    .eq("staff_id", input.staffId)
    .lte("start_date", input.start)
    .gte("end_date", input.start);
  const problems = phLeaveProblems({
    type: input.type,
    start: input.start,
    end: input.end,
    paidHours: input.paidHours,
    holidayName: holiday?.name ?? null,
    sameDay: ((sameDay ?? []) as Array<{ id: string; leave_type: string; status: string }>).filter((l) => l.id !== input.id && (l.status === "approved" || l.status === "requested")),
  });
  if (problems.length) return { success: false, error: problems.join(" ") };
  if (input.type !== "ph_worked" && !input.confirmShift) {
    const { data: shifts } = await supabase.from("roster_shifts").select("id").eq("staff_id", input.staffId).eq("shift_date", input.start);
    const n = (shifts ?? []).length;
    if (n > 0) {
      return {
        success: false,
        confirmShift: true,
        error: `There ${n === 1 ? "is a shift" : `are ${n} shifts`} rostered for this person on ${formatShortDate(input.start)}. Save the ${input.type === "stat_taken" ? "statutory" : "alternative"} holiday anyway? The shift stays on the roster until you remove it.`,
      };
    }
  }
  return null;
}

const readHours = (v: FormDataEntryValue | null | number | undefined): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? NaN : n;
};

// Leave now feeds the Roster pages too (Phase 2), not just the Calendar —
// so every write here revalidates both areas.
function revalidateCalendar() {
  revalidatePath("/calendar");
  revalidatePath("/marketing");
  revalidatePath("/marketing/ideas");
  revalidatePath("/dashboard");
  revalidatePath("/roster");
  revalidatePath("/roster/leave");
  revalidatePath("/roster/coverage");
}

type LeaveTimeFields = {
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
};

/** A partial day (start_time/end_time set) only makes sense within a single
 * day — enforced here to match the database check constraint, with a
 * friendlier error message than a raw constraint violation. */
function validateLeaveTimes(fields: LeaveTimeFields): string | null {
  const { start_date, end_date, start_time, end_time } = fields;
  if (!start_time && !end_time) return null;
  if (!start_time || !end_time) {
    return "Enter both a start and end time for a partial day, or leave both blank for a whole day.";
  }
  if (start_date !== end_date) {
    return "A partial day's start and end time only apply to a single day — use whole days for a multi-day block.";
  }
  if (end_time <= start_time) {
    return "The end time must be after the start time.";
  }
  return null;
}

function readLeaveFormFields(formData: FormData) {
  const staffId = String(formData.get("staff_id") ?? "");
  const leaveType = String(formData.get("leave_type") ?? "") as StaffLeaveType;
  const status = String(formData.get("status") ?? "approved") as StaffLeaveStatus;
  const startDate = String(formData.get("start_date") ?? "");
  const endDate = String(formData.get("end_date") ?? "");
  const startTime = String(formData.get("start_time") ?? "").trim() || null;
  const endTime = String(formData.get("end_time") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const privateNotes = String(formData.get("private_notes") ?? "").trim() || null;
  const paidHours = readHours(formData.get("paid_hours"));
  const confirmShift = formData.get("confirm_shift") === "1";
  return { staffId, leaveType, status, startDate, endDate, startTime, endTime, notes, privateNotes, paidHours, confirmShift };
}

export async function createStaffLeave(formData: FormData): Promise<StaffLeaveResult> {
  const { staffId, leaveType, status, startDate, endDate, startTime, endTime, notes, privateNotes, paidHours, confirmShift } =
    readLeaveFormFields(formData);

  if (!staffId) return { success: false, error: "Choose which staff member this leave is for." };
  if (!LEAVE_TYPES.includes(leaveType)) return { success: false, error: "Choose a leave type." };
  if (!LEAVE_STATUSES.includes(status)) return { success: false, error: "Choose a status." };
  if (!startDate || !endDate) return { success: false, error: "Enter both a start and end date." };
  if (endDate < startDate) return { success: false, error: "The end date can't be before the start date." };

  const ph = isPhLeaveType(leaveType);
  const timeError = ph ? null : validateLeaveTimes({ start_date: startDate, end_date: endDate, start_time: startTime, end_time: endTime });
  if (timeError) return { success: false, error: timeError };

  const supabase = createClient();
  const phProblem = await checkPublicHolidayLeave(supabase, { id: null, staffId, type: leaveType, start: startDate, end: endDate, paidHours, confirmShift });
  if (phProblem) return phProblem;
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // A request that's already Approved or Declined on creation counts as
  // decided immediately (matches today's one-step behaviour by default,
  // since new leave defaults to Approved) — Requested/Cancelled leave has
  // no decision recorded yet.
  const isDecision = status === "approved" || status === "declined";

  const { data: row, error } = await supabase
    .from("staff_leave")
    .insert({
      staff_id: staffId,
      leave_type: leaveType,
      status,
      start_date: startDate,
      end_date: endDate,
      start_time: ph ? null : startTime,
      end_time: ph ? null : endTime,
      ...(ph ? { paid_hours: paidHours } : {}),
      notes,
      private_notes: privateNotes,
      created_by: user?.id ?? null,
      decided_by: isDecision ? user?.id ?? null : null,
      decided_at: isDecision ? new Date().toISOString() : null,
    } as any)
    .select("id")
    .single<{ id: string }>();

  if (error || !row) {
    if (error && missing0116(error.message)) return { success: false, error: NEEDS_0116 };
    return {
      success: false,
      error: `Could not save the leave: ${error?.message ?? "unknown error"}. If this mentions a missing column, migration 0060_staff_leave_status.sql hasn't been run in Supabase yet.`,
    };
  }

  revalidateCalendar();
  return { success: true, id: row.id };
}

export async function updateStaffLeave(
  leaveId: string,
  fields: {
    staff_id?: string;
    leave_type?: StaffLeaveType;
    status?: StaffLeaveStatus;
    start_date?: string;
    end_date?: string;
    start_time?: string | null;
    end_time?: string | null;
    notes?: string | null;
    private_notes?: string | null;
    paid_hours?: number | null;
  },
  options: { confirmShift?: boolean } = {}
): Promise<StaffLeaveResult> {
  if (fields.start_date && fields.end_date && fields.end_date < fields.start_date) {
    return { success: false, error: "The end date can't be before the start date." };
  }
  if (fields.start_date && fields.end_date) {
    const timeError = validateLeaveTimes({
      start_date: fields.start_date,
      end_date: fields.end_date,
      start_time: fields.start_time ?? null,
      end_time: fields.end_time ?? null,
    });
    if (timeError) return { success: false, error: timeError };
  }

  const supabase = createClient();
  const update: Record<string, unknown> = { ...fields };

  // Public holiday leave (0116): check the record as it will be after the change.
  if (fields.leave_type !== undefined || fields.paid_hours !== undefined || fields.start_date !== undefined || fields.end_date !== undefined || fields.staff_id !== undefined) {
    const { data: current } = await (supabase.from("staff_leave") as any).select("*").eq("id", leaveId).maybeSingle();
    if (current) {
      const type = (fields.leave_type ?? current.leave_type) as StaffLeaveType;
      if (isPhLeaveType(type)) {
        const phProblem = await checkPublicHolidayLeave(supabase, {
          id: leaveId,
          staffId: fields.staff_id ?? current.staff_id,
          type,
          start: fields.start_date ?? current.start_date,
          end: fields.end_date ?? current.end_date,
          paidHours: fields.paid_hours !== undefined ? fields.paid_hours : current.paid_hours === null || current.paid_hours === undefined ? null : Number(current.paid_hours),
          // Only a new date, person or type needs the shift confirmed again.
          confirmShift: Boolean(options.confirmShift) || ((fields.start_date ?? current.start_date) === current.start_date && (fields.staff_id ?? current.staff_id) === current.staff_id && type === current.leave_type),
        });
        if (phProblem) return phProblem;
        update.start_time = null;
        update.end_time = null;
      } else if (current.paid_hours !== null && current.paid_hours !== undefined) {
        update.paid_hours = null;
      } else {
        delete update.paid_hours;
      }
    }
  }

  // Only stamp decided_by/decided_at when the status is actually changing
  // into Approved/Declined here — otherwise an unrelated edit (fixing a
  // typo in the notes) to an already-decided record would silently make it
  // look like it was just re-approved.
  if (fields.status) {
    const { data: existing } = await supabase.from("staff_leave").select("status").eq("id", leaveId).maybeSingle();
    const statusChanged = !existing || existing.status !== fields.status;
    if (statusChanged) {
      if (fields.status === "approved" || fields.status === "declined") {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        update.decided_by = user?.id ?? null;
        update.decided_at = new Date().toISOString();
      } else {
        update.decided_by = null;
        update.decided_at = null;
      }
    }
  }

  const { error } = await (supabase.from("staff_leave") as any).update(update as any).eq("id", leaveId);
  if (error) {
    if (missing0116(error.message)) return { success: false, error: NEEDS_0116 };
    return { success: false, error: `Could not save the leave: ${error.message}` };
  }

  revalidateCalendar();
  return { success: true, id: leaveId };
}

/** Dedicated quick action for the Approve/Decline/Cancel/Reopen buttons in
 * the Staff leave list — same shape as updateStaffLeave's status handling,
 * exposed on its own so the UI doesn't need to resend the whole record just
 * to change its status. */
export async function setStaffLeaveStatus(leaveId: string, status: StaffLeaveStatus): Promise<StaffLeaveResult> {
  return updateStaffLeave(leaveId, { status });
}

export type DeleteStaffLeaveResult = { success: true } | { success: false; error: string };

export async function deleteStaffLeave(leaveId: string): Promise<DeleteStaffLeaveResult> {
  const supabase = createClient();
  const { error } = await supabase.from("staff_leave").delete().eq("id", leaveId);
  if (error) {
    return { success: false, error: `Could not remove the leave: ${error.message}` };
  }

  revalidateCalendar();
  return { success: true };
}

// ---------------------------------------------------------------------------
// Centre events (migration 0067). Same access as every other table: any
// signed-in Beach Kids user (row-level security on centre_events). Nothing
// here sends invitations or notifications, and nothing creates a social post.
// ---------------------------------------------------------------------------

export type CentreEventResult = { success: true; id: string } | { success: false; error: string; fieldErrors?: FieldErrors };

function toRow(input: CentreEventInput) {
  return {
    title: input.title.trim(),
    category: input.category,
    start_date: input.startDate,
    end_date: input.endDate,
    all_day: input.allDay,
    start_time: input.allDay ? null : input.startTime,
    end_time: input.allDay ? null : input.endTime || null,
    location: input.location?.trim() || null,
    notes: input.notes?.trim() || null,
  };
}

function friendlyDbError(message: string): string {
  if (/relation .*centre_events.* does not exist|could not find the table .*centre_events/i.test(message)) return "Centre events need migration 0067 to be run in Supabase first.";
  if (/centre_events_category_valid|centre_events_reduced_hours_times/.test(message)) return "Reduced hours need migration 0074 to be run in Supabase first.";
  if (/centre_events_times_valid/.test(message)) return "Check the times: a timed event needs a start time, and the end must be after the start.";
  if (/centre_events_dates_valid/.test(message)) return "The end date can't be before the start date.";
  return `Couldn't save the event: ${message}`;
}

export async function createCentreEvent(input: CentreEventInput): Promise<CentreEventResult> {
  const fieldErrors = validateCentreEvent(input);
  if (Object.keys(fieldErrors).length > 0) return { success: false, error: "Check the highlighted fields.", fieldErrors };
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("centre_events")
    .insert({ ...toRow(input), created_by: user?.id ?? null, updated_by: user?.id ?? null } as any)
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { success: false, error: friendlyDbError(error?.message ?? "unknown error") };
  revalidateCalendar();
  return { success: true, id: data.id };
}

export async function updateCentreEvent(id: string, input: CentreEventInput): Promise<CentreEventResult> {
  const fieldErrors = validateCentreEvent(input);
  if (Object.keys(fieldErrors).length > 0) return { success: false, error: "Check the highlighted fields.", fieldErrors };
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await (supabase.from("centre_events") as any)
    .update({ ...toRow(input), updated_by: user?.id ?? null })
    .eq("id", id)
    .select("id");
  if (error) return { success: false, error: friendlyDbError(error.message) };
  if (!data || data.length === 0) return { success: false, error: "This event no longer exists — it may have been deleted." };
  revalidateCalendar();
  return { success: true, id };
}

export async function deleteCentreEvent(id: string): Promise<DeleteStaffLeaveResult> {
  const supabase = createClient();
  const { error } = await supabase.from("centre_events").delete().eq("id", id);
  if (error) return { success: false, error: `Couldn't delete the event: ${error.message}` };
  revalidateCalendar();
  return { success: true };
}

// ---------------------------------------------------------------------------
// Centre notes (migration 0073): a short internal note on one Calendar date.
// Same access as centre events (any signed-in Beach Kids user). Only the
// Calendar is revalidated — notes are never used by Marketing, Home or
// notifications, and nothing here sends anything.
// ---------------------------------------------------------------------------

export type CentreNoteResult = { success: true; id: string } | { success: false; error: string };

function checkNote(date: string, body: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return "Choose a date for the note.";
  const text = body.trim();
  if (!text) return "Write the note before saving.";
  if (text.length > NOTE_MAX_LENGTH) return `Keep the note to ${NOTE_MAX_LENGTH} characters or fewer.`;
  return null;
}

function friendlyNoteError(message: string): string {
  if (/relation .*centre_notes.* does not exist|could not find the table .*centre_notes/i.test(message)) {
    return "Notes need migration 0073 to be run in Supabase first.";
  }
  return `Couldn't save the note: ${message}`;
}

export async function createCentreNote(date: string, body: string): Promise<CentreNoteResult> {
  const problem = checkNote(date, body);
  if (problem) return { success: false, error: problem };
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("centre_notes")
    .insert({ note_date: date, body: body.trim(), created_by: user?.id ?? null, updated_by: user?.id ?? null } as any)
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { success: false, error: friendlyNoteError(error?.message ?? "unknown error") };
  revalidatePath("/calendar");
  return { success: true, id: data.id };
}

export async function updateCentreNote(id: string, body: string): Promise<CentreNoteResult> {
  const text = body.trim();
  if (!text) return { success: false, error: "Write the note before saving." };
  if (text.length > NOTE_MAX_LENGTH) return { success: false, error: `Keep the note to ${NOTE_MAX_LENGTH} characters or fewer.` };
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await (supabase.from("centre_notes") as any)
    .update({ body: text, updated_by: user?.id ?? null })
    .eq("id", id)
    .select("id");
  if (error) return { success: false, error: friendlyNoteError(error.message) };
  if (!data || data.length === 0) return { success: false, error: "This note no longer exists — it may have been deleted." };
  revalidatePath("/calendar");
  return { success: true, id };
}

export async function deleteCentreNote(id: string): Promise<{ success: true } | { success: false; error: string }> {
  const supabase = createClient();
  const { error } = await supabase.from("centre_notes").delete().eq("id", id);
  if (error) return { success: false, error: `Couldn't delete the note: ${error.message}` };
  revalidatePath("/calendar");
  return { success: true };
}
