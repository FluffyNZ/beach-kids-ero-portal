"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** If this week has already been approved, editing a shift in it shouldn't
 * silently stay "Approved" as if nothing changed — flag it so whoever
 * approved it (or anyone else) can see it needs a fresh look. Approving the
 * week again (see approveRosterWeek) clears the flag. A draft week is
 * untouched by this — only an approved week can need review. */
async function markWeekTouchedIfApproved(weekId: string) {
  const supabase = createClient();
  const { data: week } = await supabase.from("roster_weeks").select("status").eq("id", weekId).maybeSingle();
  if (week?.status === "approved") {
    await (supabase.from("roster_weeks") as any)
      .update({ needs_review: true, last_modified_at: new Date().toISOString() })
      .eq("id", weekId);
  }
}

/** Gets the roster_weeks row for this Monday, creating an empty one the
 * first time it's needed (e.g. the first shift ever saved for that week).
 * Viewing an empty week never creates a row — only saving a shift does. */
export async function ensureRosterWeek(weekStartDate: string): Promise<{ weekId: string }> {
  const supabase = createClient();
  const { data: existing } = await supabase
    .from("roster_weeks")
    .select("id")
    .eq("week_start_date", weekStartDate)
    .maybeSingle();

  if (existing) return { weekId: existing.id };

  const userId = await currentUserId();
  const { data: created, error } = await supabase
    .from("roster_weeks")
    .insert({ week_start_date: weekStartDate, created_by: userId } as any)
    .select("id")
    .single<{ id: string }>();

  if (error || !created) {
    throw new Error(`Could not create the roster week: ${error?.message ?? "unknown error"}`);
  }
  return { weekId: created.id };
}

export type SaveShiftInput = {
  weekStartDate: string;
  staffId: string;
  shiftDate: string;
  roomId: string | null;
  startTime: string;
  endTime: string;
  notes?: string | null;
  /** "float" / "admin" / "event" for a shift with no room (migrations 0075/0076). */
  role?: "float" | "admin" | "event" | null;
  /** A float's recorded cover of one room for part of the shift (migration 0076). */
  cover?: { roomId: string; start: string; end: string } | null;
};

const missingColumn = (message: string, column: string) => new RegExp(column).test(message) && /column|schema cache/i.test(message);
const floatRoleNotAllowed = (message: string) => /roster_shifts_role_valid/.test(message);

/** The old "Float" roster room, kept only so shifts saved in it still read
 * as Float. Never offered for new shifts. */
async function oldFloatRoomId(): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase.from("roster_rooms").select("id, name");
  return ((data ?? []) as { id: string; name: string }[]).find((r) => r.name.trim().toLowerCase() === "float")?.id ?? null;
}

/** Writes one shift row (insert or update by week/person/day). Float, Admin
 * and Event shifts have no room. If the database is older than the
 * migrations, a Float shift falls back to the old Float room so rostering
 * keeps working; Admin/Event and recorded room cover need the migration. */
async function writeShift(
  supabase: ReturnType<typeof createClient>,
  base: { week_id: string; staff_id: string; shift_date: string; start_time: string; end_time: string; notes: string | null },
  opts: { roomId: string | null; role: "float" | "admin" | "event" | null; cover: { roomId: string; start: string; end: string } | null }
) {
  const upsert = (values: Record<string, unknown>) =>
    (supabase.from("roster_shifts") as any).upsert(values as any, { onConflict: "week_id,staff_id,shift_date" });
  const cover = opts.role === "float" && opts.cover ? opts.cover : null;
  const full = {
    ...base,
    room_id: opts.role ? null : opts.roomId,
    role: opts.role,
    cover_room_id: cover?.roomId ?? null,
    cover_start: cover?.start ?? null,
    cover_end: cover?.end ?? null,
  };
  let { error } = await upsert(full);
  if (!error) return null;

  const noCoverColumns = missingColumn(error.message, "cover_");
  const noRoleColumn = missingColumn(error.message, "role");
  if (cover && (noCoverColumns || floatRoleNotAllowed(error.message))) {
    return "Recording which room a float covers needs migration 0076 to be run in Supabase first.";
  }
  if (noRoleColumn && (opts.role === "admin" || opts.role === "event")) {
    return "Admin and Event shifts need migration 0075 to be run in Supabase first.";
  }
  if (noCoverColumns || noRoleColumn || (opts.role === "float" && floatRoleNotAllowed(error.message))) {
    // Older database: save the way it was saved before (a Float shift in the old Float room).
    const legacy: Record<string, unknown> = { ...base, room_id: opts.role === "float" ? await oldFloatRoomId() : opts.role ? null : opts.roomId };
    if (!noRoleColumn) legacy.role = opts.role === "float" ? null : opts.role;
    ({ error } = await upsert(legacy));
  }
  return error ? error.message : null;
}

/** Creates or updates the one shift for this staff member on this day —
 * the roster week is created automatically if this is its first shift. */
export async function saveRosterShift(input: SaveShiftInput) {
  const { weekId } = await ensureRosterWeek(input.weekStartDate);
  const supabase = createClient();
  const problem = await writeShift(
    supabase,
    {
      week_id: weekId,
      staff_id: input.staffId,
      shift_date: input.shiftDate,
      start_time: input.startTime,
      end_time: input.endTime,
      notes: input.notes ?? null,
    },
    { roomId: input.roomId, role: input.role ?? null, cover: input.cover ?? null }
  );
  if (problem) {
    throw new Error(problem.startsWith("Recording") || problem.startsWith("Admin and Event") ? problem : `Could not save the shift: ${problem}`);
  }
  await markWeekTouchedIfApproved(weekId);
  revalidatePath("/roster");
}

export async function deleteRosterShift(shiftId: string) {
  const supabase = createClient();
  const { data: shift } = await supabase.from("roster_shifts").select("week_id").eq("id", shiftId).maybeSingle();
  const { error } = await supabase.from("roster_shifts").delete().eq("id", shiftId);
  if (error) {
    throw new Error(`Could not remove the shift: ${error.message}`);
  }
  if (shift?.week_id) await markWeekTouchedIfApproved(shift.week_id);
  revalidatePath("/roster");
}

export type DuplicateWeekResult = { weekId: string; weekStartDate: string };

/** Copies every shift from `sourceWeekId` into the week starting on
 * `targetWeekStartDate`, shifting each shift's date by the same number of
 * days the week itself moved. A day/person that already has a shift in the
 * target week is overwritten with the copied one. */
export async function duplicateRosterWeek(
  sourceWeekId: string,
  targetWeekStartDate: string
): Promise<DuplicateWeekResult> {
  const supabase = createClient();

  const { data: sourceWeek } = await supabase
    .from("roster_weeks")
    .select("id, week_start_date")
    .eq("id", sourceWeekId)
    .maybeSingle();

  if (!sourceWeek) {
    throw new Error("That week no longer exists.");
  }

  // select("*") so role and recorded cover (migrations 0075/0076) are
  // copied when present.
  const { data: sourceShifts } = await supabase.from("roster_shifts").select("*").eq("week_id", sourceWeekId);

  const { weekId: targetWeekId } = await ensureRosterWeek(targetWeekStartDate);
  const floatRoomId = await oldFloatRoomId();

  const sourceMondayMs = new Date(`${sourceWeek.week_start_date}T00:00:00Z`).getTime();
  const targetMondayMs = new Date(`${targetWeekStartDate}T00:00:00Z`).getTime();
  const offsetMs = targetMondayMs - sourceMondayMs;

  const problems: string[] = [];
  for (const shift of (sourceShifts ?? []) as Array<Record<string, any>>) {
    const newDate = new Date(new Date(`${shift.shift_date}T00:00:00Z`).getTime() + offsetMs)
      .toISOString()
      .slice(0, 10);
    // A shift in the old Float room is copied as a Float shift (no room),
    // so the copy doesn't keep offering Float as a room.
    const role: "float" | "admin" | "event" | null =
      shift.role === "float" || shift.role === "admin" || shift.role === "event"
        ? shift.role
        : shift.room_id && shift.room_id === floatRoomId
          ? "float"
          : null;
    const problem = await writeShift(
      supabase,
      {
        week_id: targetWeekId,
        staff_id: shift.staff_id,
        shift_date: newDate,
        start_time: shift.start_time,
        end_time: shift.end_time,
        notes: shift.notes ?? null,
      },
      {
        roomId: role ? null : shift.room_id,
        role,
        cover: shift.cover_room_id && shift.cover_start && shift.cover_end ? { roomId: shift.cover_room_id, start: shift.cover_start, end: shift.cover_end } : null,
      }
    );
    if (problem) problems.push(problem);
  }
  if (problems.length > 0) {
    throw new Error(`Some shifts couldn't be copied: ${Array.from(new Set(problems)).join("; ")}`);
  }

  await markWeekTouchedIfApproved(targetWeekId);
  revalidatePath("/roster");
  return { weekId: targetWeekId, weekStartDate: targetWeekStartDate };
}

// ---------------------------------------------------------------------------
// Draft / Approved status (see migration 0059). "Approve" just records who
// and when and clears any review flag — it doesn't lock the week from
// further edits (the brief asks for changes after approval to be tracked
// and flagged for review, not blocked).
// ---------------------------------------------------------------------------

export type RosterWeekStatusResult = { success: true } | { success: false; error: string };

export async function approveRosterWeek(weekId: string): Promise<RosterWeekStatusResult> {
  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("roster_weeks") as any)
    .update({
      status: "approved",
      approved_by: userId,
      approved_at: new Date().toISOString(),
      needs_review: false,
    })
    .eq("id", weekId);

  if (error) return { success: false, error: `Could not approve the roster: ${error.message}` };
  revalidatePath("/roster");
  return { success: true };
}

/** Lets a mistaken approval be undone, or a week be reopened for a bigger
 * rework than a quick edit — distinct from needs_review, which is the app
 * flagging an already-approved week as touched rather than someone
 * deliberately reopening it. */
export async function revertRosterWeekToDraft(weekId: string): Promise<RosterWeekStatusResult> {
  const supabase = createClient();
  const { error } = await (supabase.from("roster_weeks") as any)
    .update({ status: "draft", approved_by: null, approved_at: null, needs_review: false })
    .eq("id", weekId);

  if (error) return { success: false, error: `Could not revert the roster to draft: ${error.message}` };
  revalidatePath("/roster");
  return { success: true };
}
