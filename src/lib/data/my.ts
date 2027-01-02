import { applyDueBookingChanges } from "@/lib/data/booking-changes";
import "server-only";
import * as React from "react";
import { createClient } from "@/lib/supabase/server";
import { getAwayRanges } from "@/lib/data/time-away";
import { awayOn } from "@/lib/time-away";
import { getRoomCombinations } from "@/lib/data/room-combinations";
import { combinationsOn, mergeRoomGroups } from "@/lib/room-combinations";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getDayStatuses } from "@/lib/data/day-status";
import { accessRole, type AccessRole } from "@/lib/access";
import { contactEntriesByChild, type ContactEntryRow } from "@/lib/children/contact-entries";
import { currentPermissions, isFamilyAppPurpose, type AllergyRow, type PermissionEvent, type PurposeRow, type RestrictionRow } from "@/lib/children/records";
import {
  buildMyDay,
  buildRosterWeek,
  childDisplayName,
  type AbsenceRow,
  type DayChildRow,
  type DayRoomRow,
  type MyDay,
  type RosterDay,
  type RosterShiftRow,
} from "@/lib/my/day";
import { isClosedKind, type DayStatus } from "@/lib/day-status";
import { getOnCall } from "@/lib/data/on-call";
import type { ChildContactEntry } from "@/lib/staffroom/types";
import { addDays, mondayOfDateString, nzTodayDateString, weekdayKeyOfDateString } from "@/lib/utils";

// Everything the kaiako pages (/my…) read.
//
// These pages only ever read the cut-down records a kaiako login is allowed
// (migration 0096): children_daily, child_contacts_daily, staff_directory,
// roster_absences and my_leave, plus allergies, restrictions, permissions,
// booked sessions, rooms, the published roster and the calendar. They never
// read the full child, contact, staff or leave tables — a management login
// looking at these pages sees exactly what a kaiako would.

const CHILD_PHOTO_BUCKET = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const PHOTO_TTL_SECONDS = 60 * 60;

/** Who is looking, and whether their login is ready to use these pages. */
export type MyContext = {
  name: string;
  role: AccessRole;
  /** The staff member this login belongs to, when it's linked to someone current. */
  staff: { id: string; name: string; roomId: string | null } | null;
  /**
   * ok          — everything works.
   * not_linked  — a kaiako login that isn't linked to a current staff member.
   * not_ready   — the database update for staff logins (0096) hasn't been run.
   */
  state: "ok" | "not_linked" | "not_ready";
};

function missing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");
}

// Asked by the layout and by each page; answered once per request.
const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);

export const getMyContext = perRequest(async function getMyContext(): Promise<MyContext | null> {
  const profile = await getCurrentProfile();
  if (!profile) return null;
  const role = accessRole(profile.role);
  const staffId = (profile as { staff_id?: string | null }).staff_id ?? null;
  const supabase = createClient();

  // One small read tells us both whether the update has been run (the list
  // exists) and whether this login may see anything (it returns a row).
  const probe = staffId
    ? await supabase.from("staff_directory").select("id, full_name, room_id, status").eq("id", staffId).maybeSingle()
    : await supabase.from("staff_directory").select("id").limit(1);
  if (missing(probe.error)) return { name: profile.full_name, role, staff: null, state: "not_ready" };

  const row = staffId ? (probe.data as { id: string; full_name: string; room_id: string | null; status: string } | null) : null;
  const staff = row && row.status === "active" ? { id: row.id, name: row.full_name, roomId: row.room_id } : null;
  if (role === "kaiako" && !staff) return { name: profile.full_name, role, staff: null, state: "not_linked" };
  return { name: profile.full_name, role, staff, state: "ok" };
});

async function getRooms(supabase: ReturnType<typeof createClient>): Promise<DayRoomRow[]> {
  const { data } = await supabase.from("roster_rooms").select("id, name, color, sort_order").order("sort_order", { ascending: true });
  return (data ?? []) as DayRoomRow[];
}

// ---------------------------------------------------------------------------
// My day
// ---------------------------------------------------------------------------

export type MyDayData = {
  date: string;
  /** Null on a weekend. */
  status: DayStatus | null;
  isWeekend: boolean;
  day: MyDay;
  /** Signed photo addresses by child id (missing = show initials). */
  photos: Record<string, string>;
  /** This person's shifts today, from the published roster. */
  myShifts: RosterDay["mine"];
  /** Set when they're on call today (0165). */
  myOnCall?: RosterDay["onCall"][number] | null;
  /** True when today's roster hasn't been published. */
  rosterPublished: boolean;
  rooms: DayRoomRow[];
  /** Booked today but away (planned time away, 0114): first names only. */
  awayToday?: string[];
  /** Settling visits today (0149): first name, room, times, notes and any allergies on file. */
  visits?: MyVisit[];
};

export type MyVisit = { childId: string; name: string; roomName: string | null; start: string | null; end: string | null; status: string; parentNote: string | null; teacherNote: string | null; allergens: string[] };

export async function getMyDay(date: string, myStaffId: string | null): Promise<MyDayData> {
  const supabase = createClient();
  const weekday = weekdayKeyOfDateString(date);
  const rooms = await getRooms(supabase);
  const empty: MyDay = { rooms: [], total: 0, withAllergies: 0, restricted: 0 };
  if (!weekday) return { date, status: null, isWeekend: true, day: empty, photos: {}, myShifts: [], rosterPublished: false, rooms };

  const startCol = `${weekday}_start`;
  const endCol = `${weekday}_end`;
  const weekStart = mondayOfDateString(date);
  // 0163: a booking change whose week has arrived is copied into the current booking first.
  await applyDueBookingChanges(supabase as any);
  const [children, schedules, allergies, restrictions, dayStatuses, week, awayRanges, combos, visitsRes] = await Promise.all([
    supabase.from("children_daily").select("id, full_name, preferred_name, room_id, start_date, allergy_status, uses_own_sunblock, dietary_preferences, photo_storage_path"),
    supabase.from("child_enrolled_schedule").select(`child_id, ${startCol}, ${endCol}`),
    supabase.from("child_allergies").select("child_id, allergen"),
    supabase
      .from("child_access_restrictions")
      .select("*")
      .is("archived_at", null),
    getDayStatuses(date, date, supabase),
    getRosterWeek(weekStart, myStaffId, date),
    getAwayRanges(date, date, supabase).catch(() => []),
    getRoomCombinations(date, date, supabase).catch(() => []),
    // Today's settling visits (0149). Before that update, or if it fails, there are none to show.
    (supabase as any).rpc("settling_visits_today").then((r: any) => (r.error ? [] : r.data ?? []), () => []),
  ]);
  // Planned time away: booked, but not expected today.
  const away = awayOn(awayRanges, date);
  const scheduleRows = ((schedules.data ?? []) as Record<string, any>[]).map((r) => ({ child_id: r.child_id as string, start: r[startCol] ?? null, end: r[endCol] ?? null }));
  const childRows = (children.data ?? []) as DayChildRow[];
  const awayToday = childRows
    .filter((c) => away.has(c.id) && scheduleRows.some((r) => r.child_id === c.id && r.start && r.end))
    .map((c) => ((c as { preferred_name?: string | null }).preferred_name || c.full_name).trim().split(/\s+/)[0])
    .sort();

  const builtDay = buildMyDay({
    date,
    children: childRows,
    schedules: scheduleRows.map((r) => (away.has(r.child_id) ? { ...r, start: null, end: null } : r)),
    allergies: (allergies.data ?? []) as Array<{ child_id: string; allergen: string }>,
    restrictions: (restrictions.data ?? []) as RestrictionRow[],
    rooms,
    centreDay: dayStatuses.centreDays[date],
  });
  // Combined rooms today (0115): one group, everyone in it listed together.
  const day = {
    ...builtDay,
    rooms: mergeRoomGroups(builtDay.rooms, combinationsOn(combos, date), (r) => r.id, (members) => ({
      id: members[0].id,
      name: members.map((m) => m.name).join(" + "),
      color: members[0].color,
      children: members.flatMap((m) => m.children).sort((a, b) => a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" })),
      combinedNote: `Together in ${members[0].name} today`,
    })),
  };

  const photos: Record<string, string> = {};
  const withPhotos = day.rooms.flatMap((r) => r.children).filter((c) => c.photoPath);
  if (withPhotos.length > 0) {
    const { data: signed } = await supabase.storage.from(CHILD_PHOTO_BUCKET).createSignedUrls(
      withPhotos.map((c) => c.photoPath as string),
      PHOTO_TTL_SECONDS
    );
    const urlByPath = new Map<string, string>();
    (signed ?? []).forEach((s: { path?: string | null; signedUrl?: string | null; error?: unknown }) => {
      if (s.signedUrl && !s.error && s.path) urlByPath.set(s.path, s.signedUrl);
    });
    withPhotos.forEach((c) => {
      const url = urlByPath.get(c.photoPath as string);
      if (url) photos[c.id] = url;
    });
  }

  const allergyRows = (allergies.data ?? []) as Array<{ child_id: string; allergen: string }>;
  const visits: MyVisit[] = ((visitsRes ?? []) as any[]).map((v) => ({
    childId: v.child_id, name: v.first_name, roomName: rooms.find((r) => r.id === v.room_id)?.name ?? null,
    start: v.start_time ? String(v.start_time).slice(0, 5) : null, end: v.end_time ? String(v.end_time).slice(0, 5) : null,
    status: v.status, parentNote: v.parent_note ?? null, teacherNote: v.teacher_note ?? null,
    allergens: allergyRows.filter((a) => a.child_id === v.child_id).map((a) => a.allergen),
  }));

  const today = week.days.find((d) => d.date === date);
  return { date, status: dayStatuses.statuses[date] ?? null, isWeekend: false, day, photos, myShifts: today?.mine ?? [], myOnCall: today?.onCall.find((o) => o.isMe) ?? null, rosterPublished: week.published, rooms, awayToday, visits };
}

// ---------------------------------------------------------------------------
// The published roster
// ---------------------------------------------------------------------------

export type MyRosterWeek = {
  weekStart: string;
  /** False when the week has no roster yet, or it's still a draft. */
  published: boolean;
  days: RosterDay[];
  statuses: Record<string, DayStatus>;
  /** True when who's on call couldn't be read, so the page can say so. */
  onCallFailed?: boolean;
};

export async function getRosterWeek(weekStart: string, myStaffId: string | null, today: string = nzTodayDateString()): Promise<MyRosterWeek> {
  const supabase = createClient();
  const friday = addDays(weekStart, 4);
  const [{ data: week }, rooms, dayStatuses] = await Promise.all([
    // A kaiako login can only see a week once it's approved; a management
    // login could see a draft, so the status is checked here as well.
    supabase.from("roster_weeks").select("id, status").eq("week_start_date", weekStart).maybeSingle(),
    getRooms(supabase),
    getDayStatuses(weekStart, friday, supabase),
  ]);
  const published = Boolean(week && (week as { status?: string }).status === "approved");
  if (!published) {
    return { weekStart, published: false, days: buildRosterWeek({ weekStart, today, shifts: [], staff: [], rooms, absences: [], myStaffId }), statuses: dayStatuses.statuses };
  }
  const [{ data: shifts }, { data: staff }, { data: absences }, onCall] = await Promise.all([
    supabase
      .from("roster_shifts")
      .select("id, staff_id, room_id, shift_date, start_time, end_time, role, cover_room_id, cover_start, cover_end, covering_for_staff_id")
      .eq("week_id", (week as { id: string }).id),
    supabase.from("staff_directory").select("id, full_name"),
    supabase.from("roster_absences").select("id, staff_id, start_date, end_date, start_time, end_time").lte("start_date", friday).gte("end_date", weekStart),
    getOnCall(weekStart, friday).catch(() => ({ list: [], state: "error" as const })),
  ]);
  return {
    weekStart,
    published: true,
    onCallFailed: onCall.state === "error",
    days: buildRosterWeek({
      weekStart,
      today,
      shifts: (shifts ?? []) as RosterShiftRow[],
      staff: (staff ?? []) as Array<{ id: string; full_name: string }>,
      rooms,
      absences: (absences ?? []) as AbsenceRow[],
      myStaffId,
      onCall: onCall.list,
      closed: Object.values(dayStatuses.statuses).filter((s) => isClosedKind(s.kind)).map((s) => s.date),
    }),
    statuses: dayStatuses.statuses,
  };
}

// ---------------------------------------------------------------------------
// One child's daily card
// ---------------------------------------------------------------------------

export type MyChild = {
  id: string;
  name: string;
  roomName: string | null;
  roomNotes: string | null;
  dateOfBirth: string | null;
  startDate: string | null;
  photoUrl: string | null;
  allergyStatus: string | null;
  allergies: AllergyRow[];
  dietary: string | null;
  ownSunblock: boolean;
  sunblockInstructions: string | null;
  /** Mon–Fri booked sessions ("HH:MM"), null for a day not booked. */
  booked: Array<{ day: string; start: string | null; end: string | null }>;
  bookingNotConfirmed: boolean;
  contacts: ChildContactEntry[];
  /** Current restrictions, with what staff should do. */
  restrictions: Array<{ id: string; person: string; kind: RestrictionRow["kind"]; instructions: string }>;
  permissions: Array<{ key: string; label: string; state: "granted" | "declined" | "withdrawn" | "not_recorded"; isImageUse: boolean }>;
};

const DAYS: Array<[string, string]> = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
];

export async function getMyChild(id: string): Promise<MyChild | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createClient();
  const { data: child } = await supabase
    .from("children_daily")
    .select("id, full_name, preferred_name, date_of_birth, room_id, room_notes, start_date, photo_storage_path, uses_own_sunblock, sunblock_instructions, dietary_preferences, allergy_status")
    .eq("id", id)
    .maybeSingle();
  if (!child) return null;
  const c = child as Record<string, any>;
  const today = nzTodayDateString();

  const [rooms, schedule, allergies, contacts, restrictions, purposes, events, photo] = await Promise.all([
    getRooms(supabase),
    supabase.from("child_enrolled_schedule").select("*").eq("child_id", id).maybeSingle(),
    supabase.from("child_allergies").select("id, child_id, allergen, known_reaction, instructions, instructions_source, plan_location, medication_location").eq("child_id", id).order("allergen", { ascending: true }),
    supabase
      .from("child_contacts_daily")
      .select("id, child_id, person_id, full_name, relationship, phone, alt_phone, is_primary_caregiver, is_emergency_contact, can_pick_up, conditional_access, forbidden_access, notes")
      .eq("child_id", id),
    supabase
      .from("child_access_restrictions")
      .select("*")
      .eq("child_id", id)
      .is("archived_at", null),
    supabase.from("child_permission_purposes").select("key, label, is_image_use, sort_order").order("sort_order", { ascending: true }),
    supabase.from("child_permission_events").select("id, seq, child_id, purpose, decision").eq("child_id", id),
    c.photo_storage_path ? supabase.storage.from(CHILD_PHOTO_BUCKET).createSignedUrl(c.photo_storage_path, PHOTO_TTL_SECONDS) : Promise.resolve({ data: null }),
  ]);

  const restrictionRows = ((restrictions.data ?? []) as RestrictionRow[]).filter((r) => (!r.starts_on || r.starts_on <= today) && (!r.ends_on || r.ends_on >= today));
  const entries = contactEntriesByChild((contacts.data ?? []) as ContactEntryRow[], restrictionRows, today).get(id) ?? [];
  const current = currentPermissions((events.data ?? []) as PermissionEvent[]);
  const s = (schedule.data ?? null) as Record<string, any> | null;

  return {
    id: c.id,
    name: childDisplayName({ full_name: c.full_name, preferred_name: c.preferred_name }),
    roomName: rooms.find((r) => r.id === c.room_id)?.name ?? null,
    roomNotes: c.room_notes?.trim() || null,
    dateOfBirth: c.date_of_birth ?? null,
    startDate: c.start_date ?? null,
    photoUrl: (photo as { data: { signedUrl?: string } | null }).data?.signedUrl ?? null,
    allergyStatus: c.allergy_status ?? null,
    allergies: (allergies.data ?? []) as AllergyRow[],
    dietary: c.dietary_preferences?.trim() || null,
    ownSunblock: Boolean(c.uses_own_sunblock),
    sunblockInstructions: c.sunblock_instructions?.trim() || null,
    booked: DAYS.map(([key, day]) => {
      const start = s?.[`${key}_start`] ? String(s[`${key}_start`]).slice(0, 5) : null;
      const end = s?.[`${key}_end`] ? String(s[`${key}_end`]).slice(0, 5) : null;
      return { day, start: start && end ? start : null, end: start && end ? end : null };
    }),
    bookingNotConfirmed: Boolean(s?.tbc),
    contacts: entries,
    restrictions: restrictionRows.map((r) => ({ id: r.id, person: r.person_name, kind: r.kind, instructions: r.staff_instructions })),
    // Family app permissions stay off the kaiako card until the app exists.
    permissions: ((purposes.data ?? []) as Array<Pick<PurposeRow, "key" | "label" | "is_image_use">>).filter((p) => !isFamilyAppPurpose(p.key)).map((p) => ({
      key: p.key,
      label: p.label,
      state: current.get(`${id}|${p.key}`)?.decision ?? "not_recorded",
      isImageUse: Boolean(p.is_image_use),
    })),
  };
}

// ---------------------------------------------------------------------------
// My leave
// ---------------------------------------------------------------------------

export type MyLeaveRow = {
  id: string;
  type: string;
  status: string;
  start: string;
  end: string;
  startTime: string | null;
  endTime: string | null;
  note: string | null;
};

export async function getMyLeave(): Promise<{ upcoming: MyLeaveRow[]; past: MyLeaveRow[] }> {
  const supabase = createClient();
  const today = nzTodayDateString();
  const { data } = await supabase
    .from("my_leave")
    .select("id, leave_type, status, start_date, end_date, start_time, end_time, notes")
    .order("start_date", { ascending: true });
  const rows: MyLeaveRow[] = ((data ?? []) as Record<string, any>[])
    // "Not available" and "Day off" are a manager's roster notes, not leave.
    .filter((r) => r.leave_type !== "unavailable" && r.leave_type !== "day_off")
    .map((r) => ({
      id: r.id,
      type: r.leave_type,
      status: r.status,
      start: r.start_date,
      end: r.end_date,
      startTime: r.start_time ? String(r.start_time).slice(0, 5) : null,
      endTime: r.end_time ? String(r.end_time).slice(0, 5) : null,
      note: r.notes ?? null,
    }));
  // Coming up: anything from today on that hasn't been withdrawn — including
  // a declined request, so the answer is seen. Everything else is history.
  const comingUp = (r: MyLeaveRow) => r.end >= today && r.status !== "cancelled";
  return {
    upcoming: rows.filter(comingUp),
    past: rows
      .filter((r) => !comingUp(r))
      .sort((x, y) => (x.start < y.start ? 1 : -1))
      .slice(0, 20),
  };
}
