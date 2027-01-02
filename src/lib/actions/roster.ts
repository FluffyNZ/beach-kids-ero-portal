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
  /** The shift being edited; omitted for a new shift (a person can have
   * more than one shift on a day once migration 0077 has been run). */
  shiftId?: string | null;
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
const oneShiftPerDayRule = (error: { code?: string; message: string }) =>
  error.code === "23505" || /roster_shifts_week_id_staff_id_shift_date_key/.test(error.message);
const SECOND_SHIFT_NEEDS_0077 = "A second shift on the same day needs migration 0077 to be run in Supabase first.";

const minutesOf = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};
const hhmm = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  const period = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}.${String(m).padStart(2, "0")}${period}` : `${h12}${period}`;
};

/** The old "Float" roster room, kept only so shifts saved in it still read
 * as Float. Never offered for new shifts. */
async function oldFloatRoomId(): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase.from("roster_rooms").select("id, name");
  return ((data ?? []) as { id: string; name: string }[]).find((r) => r.name.trim().toLowerCase() === "float")?.id ?? null;
}

/** Writes one shift row (updates `shiftId`, or inserts a new one). Float, Admin
 * and Event shifts have no room. If the database is older than the
 * migrations, a Float shift falls back to the old Float room so rostering
 * keeps working; Admin/Event and recorded room cover need the migration. */
async function writeShift(
  supabase: ReturnType<typeof createClient>,
  base: { week_id: string; staff_id: string; shift_date: string; start_time: string; end_time: string; notes: string | null },
  opts: { roomId: string | null; role: "float" | "admin" | "event" | null; cover: { roomId: string; start: string; end: string } | null },
  shiftId: string | null = null
) {
  const upsert = (values: Record<string, unknown>) =>
    shiftId
      ? (supabase.from("roster_shifts") as any).update(values as any).eq("id", shiftId)
      : (supabase.from("roster_shifts") as any).insert(values as any);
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
  if (oneShiftPerDayRule(error)) return SECOND_SHIFT_NEEDS_0077;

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
    if (error && oneShiftPerDayRule(error)) return SECOND_SHIFT_NEEDS_0077;
  }
  return error ? error.message : null;
}

/** Creates a shift, or updates `input.shiftId` — the roster week is created
 * automatically if this is its first shift. A person can have more than one
 * shift on a day (migration 0077), but never two that overlap. */
export async function saveRosterShift(input: SaveShiftInput) {
  const supabase = createClient();
  if (minutesOf(input.endTime) <= minutesOf(input.startTime)) throw new Error("End time must be after the start time.");
  const { data: sameDay, error: readError } = await supabase
    .from("roster_shifts")
    .select("id, start_time, end_time")
    .eq("staff_id", input.staffId)
    .eq("shift_date", input.shiftDate);
  if (readError) throw new Error(`Could not check this person's other shifts that day: ${readError.message}`);
  const clash = ((sameDay ?? []) as { id: string; start_time: string; end_time: string }[]).find(
    (s) =>
      s.id !== input.shiftId &&
      minutesOf(input.startTime) < minutesOf(s.end_time) &&
      minutesOf(input.endTime) > minutesOf(s.start_time)
  );
  if (clash) throw new Error(`This overlaps their ${hhmm(clash.start_time)}–${hhmm(clash.end_time)} shift that day.`);

  const { weekId } = await ensureRosterWeek(input.weekStartDate);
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
    { roomId: input.roomId, role: input.role ?? null, cover: input.cover ?? null },
    input.shiftId ?? null
  );
  if (problem) {
    throw new Error(/migration 00\d\d/.test(problem) ? problem : `Could not save the shift: ${problem}`);
  }
  await markWeekTouchedIfApproved(weekId);
  revalidatePath("/roster");
  revalidatePath("/roster/costs");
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
  revalidatePath("/roster/costs");
}

export type DuplicateWeekResult = { weekId: string; weekStartDate: string };

/** Copies every shift from `sourceWeekId` into the week starting on
 * `targetWeekStartDate`, shifting each shift's date by the same number of
 * days the week itself moved. Only ever fills an empty week — a week that
 * already has shifts is left exactly as it is. */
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

  const { data: existingTarget } = await supabase
    .from("roster_weeks")
    .select("id")
    .eq("week_start_date", targetWeekStartDate)
    .maybeSingle();
  if (existingTarget) {
    const { data: already, error: alreadyError } = await supabase
      .from("roster_shifts")
      .select("id")
      .eq("week_id", existingTarget.id)
      .limit(1);
    if (alreadyError) throw new Error(`Could not check the week first: ${alreadyError.message}`);
    if ((already ?? []).length > 0) {
      throw new Error("This week already has shifts, so nothing was copied. Copy previous week only fills an empty week.");
    }
  }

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
    // Cover belongs to one week's leave, so it isn't copied. A shift that was
    // the absent person's own (handed over for cover) is copied back to them
    // as their ordinary shift; extra cover shifts are left out.
    if (shift.covering_for_staff_id) {
      if (!shift.covering_for_was_rostered) continue;
      shift.staff_id = shift.covering_for_staff_id;
    }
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
  revalidatePath("/roster/costs");
  return { weekId: targetWeekId, weekStartDate: targetWeekStartDate };
}

// ---------------------------------------------------------------------------
// Arrange cover (migration 0078). The absent person's leave is never changed:
// the cover is a shift on the replacement's roster that records whose leave
// it covers. If the absent person still had their own shift that day and the
// leave covers all of it, that shift is handed to the replacement (so it's
// counted once) and "Remove cover" hands it back exactly as it was.
// ---------------------------------------------------------------------------

export type AssignCoverInput = {
  /** Set when changing existing cover. */
  coverShiftId?: string | null;
  weekStartDate: string;
  shiftDate: string;
  absentStaffId: string;
  /** Null to hand over a shift because of a one-off availability change (0164), with no leave involved. */
  leaveId: string | null;
  replacementStaffId: string;
  /** The absent person's own shift being covered, if there is one. */
  originalShiftId?: string | null;
  roomId: string | null;
  role: "float" | "admin" | "event" | null;
  startTime: string;
  endTime: string;
  notes?: string | null;
};

export type CoverResult = { ok: true } | { ok: false; error: string };

const COVER_NEEDS_0078 = "Arrange cover needs migration 0078 to be run in Supabase first. Nothing was saved.";
const coverColumnMissing = (message: string) => /covering_for/.test(message) && /column|schema cache/i.test(message);

const leaveOverlaps = (
  l: { start_date: string; end_date: string; start_time: string | null; end_time: string | null },
  date: string,
  start: string,
  end: string
) =>
  date >= l.start_date &&
  date <= l.end_date &&
  (!l.start_time || !l.end_time || (minutesOf(start) < minutesOf(l.end_time) && minutesOf(end) > minutesOf(l.start_time)));

export async function assignCover(input: AssignCoverInput): Promise<CoverResult> {
  const supabase = createClient();
  const fail = (error: string): CoverResult => ({ ok: false, error });
  if (!input.replacementStaffId) return fail("Choose who's covering.");
  if (input.replacementStaffId === input.absentStaffId) return fail("Choose someone other than the person being covered.");
  if (!input.startTime || !input.endTime) return fail("Enter the start and end times.");
  if (minutesOf(input.endTime) <= minutesOf(input.startTime)) return fail("End time must be after the start time.");
  if (!input.role && !input.roomId) return fail("Choose a room, or Float, Admin or Event.");

  const [{ data: leave, error: leaveError }, { data: person, error: personError }] = await Promise.all([
    input.leaveId
      ? supabase.from("staff_leave").select("id, staff_id, status, start_date, end_date, start_time, end_time").eq("id", input.leaveId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("staff").select("id, full_name, status").eq("id", input.replacementStaffId).maybeSingle(),
  ]);
  if (leaveError || personError) return fail(`Could not check the leave and staff records: ${(leaveError ?? personError)!.message}`);
  if (input.leaveId) {
    if (!leave || leave.staff_id !== input.absentStaffId || input.shiftDate < leave.start_date || input.shiftDate > leave.end_date) {
      return fail("That leave record no longer covers this day, so cover wasn't saved. Refresh the roster.");
    }
    if (leave.status !== "approved") return fail("Cover can only be arranged for approved leave.");
  } else if (!input.coverShiftId) {
    // No leave: only a shift they already have, on a day with a one-off availability change.
    if (!input.originalShiftId) return fail("Choose the shift that needs cover.");
    const { data: change, error: changeError } = await (supabase.from("staff_availability_exceptions") as any).select("id").eq("staff_id", input.absentStaffId).eq("on_date", input.shiftDate).maybeSingle();
    if (changeError) return fail("Could not check their availability. Nothing was saved. Try again.");
    if (!change) return fail("That one-off availability change is no longer there, so cover wasn't saved. Refresh the roster.");
  }
  if (!person || person.status !== "active") return fail("Choose an active staff member.");

  // The replacement mustn't be on leave or already rostered at those times.
  const [{ data: theirLeave, error: tlError }, { data: theirShifts, error: tsError }] = await Promise.all([
    supabase
      .from("staff_leave")
      .select("leave_type, status, start_date, end_date, start_time, end_time")
      .eq("staff_id", input.replacementStaffId)
      .lte("start_date", input.shiftDate)
      .gte("end_date", input.shiftDate),
    supabase.from("roster_shifts").select("id, start_time, end_time").eq("staff_id", input.replacementStaffId).eq("shift_date", input.shiftDate),
  ]);
  if (tlError || tsError) return fail(`Could not check ${person.full_name}'s roster: ${(tlError ?? tsError)!.message}`);
  const awayLeave = ((theirLeave ?? []) as any[]).find((l) => l.status === "approved" && leaveOverlaps(l, input.shiftDate, input.startTime, input.endTime));
  if (awayLeave) return fail(`${person.full_name} is on leave at those times, so they can't cover.`);
  const clash = ((theirShifts ?? []) as { id: string; start_time: string; end_time: string }[]).find(
    (s) => s.id !== input.coverShiftId && minutesOf(input.startTime) < minutesOf(s.end_time) && minutesOf(input.endTime) > minutesOf(s.start_time)
  );
  if (clash) return fail(`${person.full_name} is already rostered ${hhmm(clash.start_time)}–${hhmm(clash.end_time)} that day.`);

  const values = {
    staff_id: input.replacementStaffId,
    shift_date: input.shiftDate,
    start_time: input.startTime,
    end_time: input.endTime,
    room_id: input.role ? null : input.roomId,
    role: input.role,
    cover_room_id: null,
    cover_start: null,
    cover_end: null,
    notes: input.notes?.trim() || null,
    covering_for_staff_id: input.absentStaffId,
    covering_for_leave_id: input.leaveId,
  };

  let error: { code?: string; message: string } | null = null;
  let weekId: string;
  if (input.coverShiftId) {
    const { data: existing } = await supabase.from("roster_shifts").select("id, week_id, covering_for_staff_id").eq("id", input.coverShiftId).maybeSingle();
    if (!existing) return fail("That cover shift no longer exists. Refresh the roster.");
    weekId = existing.week_id;
    ({ error } = await (supabase.from("roster_shifts") as any).update(values).eq("id", input.coverShiftId));
  } else if (input.originalShiftId) {
    const { data: original } = await supabase
      .from("roster_shifts")
      .select("id, week_id, staff_id, shift_date, start_time, end_time")
      .eq("id", input.originalShiftId)
      .maybeSingle();
    if (!original || original.staff_id !== input.absentStaffId || original.shift_date !== input.shiftDate) {
      return fail("Their original shift has changed since you opened this. Refresh the roster and try again.");
    }
    if (leave && (!leaveOverlaps(leave, input.shiftDate, original.start_time, original.end_time) || (leave.start_time && leave.end_time && (minutesOf(leave.start_time) > minutesOf(original.start_time) || minutesOf(leave.end_time) < minutesOf(original.end_time))))) {
      return fail("Their leave doesn't cover the whole of that shift, so add the cover for the leave hours only.");
    }
    weekId = original.week_id;
    ({ error } = await (supabase.from("roster_shifts") as any)
      .update({ ...values, covering_for_was_rostered: true })
      .eq("id", input.originalShiftId));
  } else {
    ({ weekId } = await ensureRosterWeek(input.weekStartDate));
    ({ error } = await (supabase.from("roster_shifts") as any).insert({ ...values, week_id: weekId, covering_for_was_rostered: false }));
  }
  if (error) {
    if (coverColumnMissing(error.message)) return fail(COVER_NEEDS_0078);
    if (oneShiftPerDayRule(error)) return fail(SECOND_SHIFT_NEEDS_0077);
    return fail(`Could not save the cover: ${error.message}`);
  }
  await markWeekTouchedIfApproved(weekId);
  revalidatePath("/roster");
  revalidatePath("/roster/costs");
  return { ok: true };
}

/** Takes cover off without touching the leave: a handed-over shift goes back
 * to the absent person as it was; an added cover shift is removed. */
export async function removeCover(coverShiftId: string): Promise<CoverResult> {
  const supabase = createClient();
  const { data: shift, error: readError } = await supabase.from("roster_shifts").select("*").eq("id", coverShiftId).maybeSingle();
  if (readError) return { ok: false, error: coverColumnMissing(readError.message) ? COVER_NEEDS_0078 : readError.message };
  if (!shift || !shift.covering_for_staff_id) return { ok: false, error: "That cover no longer exists. Refresh the roster." };

  let error: { code?: string; message: string } | null = null;
  if (shift.covering_for_was_rostered) {
    const { data: theirs } = await supabase
      .from("roster_shifts")
      .select("id, start_time, end_time")
      .eq("staff_id", shift.covering_for_staff_id)
      .eq("shift_date", shift.shift_date);
    const clash = ((theirs ?? []) as { id: string; start_time: string; end_time: string }[]).find(
      (s) => minutesOf(shift.start_time) < minutesOf(s.end_time) && minutesOf(shift.end_time) > minutesOf(s.start_time)
    );
    if (clash) return { ok: false, error: "Their own shift can't be handed back because they now have another shift at that time." };
    ({ error } = await (supabase.from("roster_shifts") as any)
      .update({ staff_id: shift.covering_for_staff_id, covering_for_staff_id: null, covering_for_leave_id: null, covering_for_was_rostered: false })
      .eq("id", coverShiftId));
  } else {
    ({ error } = await supabase.from("roster_shifts").delete().eq("id", coverShiftId));
  }
  if (error) {
    if (oneShiftPerDayRule(error)) return { ok: false, error: SECOND_SHIFT_NEEDS_0077 };
    return { ok: false, error: `Could not remove the cover: ${error.message}` };
  }
  await markWeekTouchedIfApproved(shift.week_id);
  revalidatePath("/roster");
  revalidatePath("/roster/costs");
  return { ok: true };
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
  revalidatePath("/roster/costs");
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
  revalidatePath("/roster/costs");
  return { success: true };
}
