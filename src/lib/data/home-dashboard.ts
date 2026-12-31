import { applyDueBookingChanges } from "@/lib/data/booking-changes";
import "server-only";
import { STAFF_BIRTHDAY_TEMPLATE_KEY } from "@/lib/email-design/presets";
import { formatNzDateTime } from "@/lib/nz-time";
import { createClient } from "@/lib/supabase/server";
import { getRosterRooms, getRosterWeekByStartDate } from "@/lib/data/roster";
import { getWeekdayRoomRoll, minStaffRequired, RATIO_SNAPSHOT_TIMES } from "@/lib/data/roster-ratios";
import { getDayStatuses } from "@/lib/data/day-status";
import { isClosedKind } from "@/lib/day-status";
import { getCalendarMonth, getStaffLeaveForRange, loadCentreEvents, type CentreEventsResult } from "@/lib/data/calendar";
import { CATEGORY_LABEL as CALENDAR_CATEGORY_LABEL, categoryOfCentreEvent } from "@/lib/calendar/categories";
import { timeLabel } from "@/lib/calendar/dates";
import { getUpcomingFamilyReminders } from "@/lib/data/email";
import { welcomeReminderAction } from "@/lib/email-reminders";
import { getAwayRanges } from "@/lib/data/time-away";
import { getRoomCombinations } from "@/lib/data/room-combinations";
import { combinationsOn, combinedLabel, mergeRolls, mergeRoomGroups } from "@/lib/room-combinations";
import { getThisWeeksHazardCheckStatus, type RoomWeekStatus } from "@/lib/data/hazard-checks";
import { getOpenHazards } from "@/lib/data/health-safety";
import { hazardDateLabel, hazardDateSummary, openSinceLabel, statusReviewText, statusReviewWord } from "@/lib/health-safety/hazard-labels";
import { floatRoomIdOf, shiftActivity, shiftRooms } from "@/lib/roster-activity";
import { bookingOverlapsOpenHours, timeToMinutes } from "@/lib/expected-roll";
import { hasStarted } from "@/lib/attending";
import { ageMilestones, centreCoverByTime, shortSummary, type TimeCover, type TimedShift, type TimeNeed } from "@/lib/home/desk";
import type { RoomDayRoll } from "@/lib/expected-roll";
import type { RosterShift } from "@/lib/types";
import { EMAIL_REMINDER_TEMPLATE_KEY, HAZARD_RISK_LABEL, STAFF_DOCUMENT_CATEGORY_LABEL, STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { addDays, formatShortDate, mondayOfDateString, nzTodayDateString, weekdayKeyOfDateString } from "@/lib/utils";
import type { StaffDocumentCategory } from "@/lib/supabase/database.types";
import { displayName, possessiveName } from "@/lib/name-format";
import { getSettlingVisitsBetween } from "@/lib/data/settling";
import { timesWords } from "@/lib/settling/plan";

// ---------------------------------------------------------------------------
// Everything the Home dashboard shows, in one place.
//
// Ground rules (same as the rest of Earlydesk):
//   - Every figure comes from real records. Nothing is estimated or filled
//     in; where the information doesn't exist the dashboard says so
//     ("Roster not entered") rather than showing a misleading 0.
//   - "Today" always means today in New Zealand (Pacific/Auckland). The
//     server runs on UTC, so a plain `new Date()` would be "yesterday" for
//     most of a NZ morning — every date here starts from nzTodayDateString.
//   - Nothing here writes or changes any record.
// ---------------------------------------------------------------------------

const NZ_TIME_ZONE = "Pacific/Auckland";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `to` (both "YYYY-MM-DD"); negative if `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / MS_PER_DAY);
}

export function nzDateOf(timestamp: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: NZ_TIME_ZONE }).format(new Date(timestamp));
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "Today", "Tomorrow", "Yesterday", "In 5 days", "3 days ago". */
export function relativeDayLabel(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return diff > 0 ? `In ${diff} days` : `${Math.abs(diff)} days ago`;
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

export type DashboardHeaderInfo = { greeting: string; dateLabel: string; today: string };

export function getHeaderInfo(fullName: string | null | undefined): DashboardHeaderInfo {
  const now = new Date();
  const hour = Number(
    new Intl.DateTimeFormat("en-NZ", { timeZone: NZ_TIME_ZONE, hour: "numeric", hourCycle: "h23" }).format(now)
  );
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const rawFirst = fullName?.trim().split(/\s+/)[0] ?? "";
  // A profile with no name yet falls back to the login email — never greet
  // someone as "ethan@…".
  const first = rawFirst && !rawFirst.includes("@") ? rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1) : "";
  return {
    greeting: first ? `${part}, ${first}` : part,
    dateLabel: new Intl.DateTimeFormat("en-NZ", {
      timeZone: NZ_TIME_ZONE,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(now),
    today: nzTodayDateString(),
  };
}

// ---------------------------------------------------------------------------
// Today + rooms
// ---------------------------------------------------------------------------

export type RoomCoverage =
  | { kind: "closed" }
  | { kind: "no_roster" }
  | { kind: "not_operating" }
  | { kind: "met"; required: number; rostered: number }
  | { kind: "short"; required: number; rostered: number }
  | { kind: "check_ages"; required: number; rostered: number; missingAges: number };

export type DashboardRoom = {
  id: string;
  name: string;
  color: string;
  childrenExpected: number;
  under2: number;
  over2: number;
  unknownAge: number;
  staffNames: string[];
  coverage: RoomCoverage;
  /** Children expected today with an allergy on file; null when that couldn't be read. */
  allergyCount: number | null;
};

/** Someone on approved leave today. */
export type AwayToday = { staffId: string; name: string; partDay: boolean; coveredBy: string | null };

export type TodayOverview = {
  today: string;
  weekStart: string;
  /** Why the centre isn't operating today, or null on a normal weekday. */
  closedReason: string | null;
  childrenExpected: number | null;
  rosterEntered: boolean;
  /** True when this week's roster couldn't be read — "not entered" must not be claimed then. */
  rosterFailed: boolean;
  staffRosteredToday: number;
  roomsOperating: number;
  roomsTotal: number;
  /** null when no room has a daily hazard checklist set up. */
  dailyChecks: { signedOff: number; total: number } | null;
  rooms: DashboardRoom[];
  /** Children booked today who aren't in any room yet. */
  unassignedChildren: number;
  /** Floats rostered today (not on leave) — they count towards the centre, not a room. */
  floatNames: string[];
  /** Children booked today with no date of birth (they're counted as over two). */
  unknownAges: number;
  /** Staff on approved leave today; null when leave couldn't be read. */
  away: AwayToday[] | null;
  /** Adults needed and rostered across the whole centre at each roster check
   * time. Empty when the centre is closed or no roster is entered. */
  cover: TimeCover[];
  /** The times the centre as a whole is short today, or null. */
  shortNow: ReturnType<typeof shortSummary>;
};

/** Children expected across the whole centre at each roster check time. */
export function centreNeeds(roll: RoomDayRoll[]): TimeNeed[] {
  return RATIO_SNAPSHOT_TIMES.map((time, i) => ({
    time,
    under2: roll.reduce((sum, r) => sum + (r.snapshots[i]?.under2 ?? 0), 0),
    over2: roll.reduce((sum, r) => sum + (r.snapshots[i]?.over2 ?? 0), 0),
    unknown: roll.reduce((sum, r) => sum + (r.snapshots[i]?.unknown ?? 0), 0),
  }));
}

/** A day's shifts as the staffing check reads them: who, when, and whether
 * it's a room shift (null) or float / admin / event. */
export function timedShifts(shifts: RosterShift[], floatRoomId: string | null): TimedShift[] {
  return shifts.map((s) => {
    const activity = shiftActivity(s, floatRoomId);
    return { staffId: s.staff_id, role: activity.kind === "room" ? null : activity.kind, start: s.start_time, end: s.end_time };
  });
}

/** Today at the centre, or another day (the end-of-day view reads tomorrow). */
export async function getTodayOverview(date?: string): Promise<TodayOverview> {
  const supabase = createClient();
  const today = date ?? nzTodayDateString();
  const weekStart = mondayOfDateString(today);
  const weekdayKey = weekdayKeyOfDateString(today);

  // Staff names are read alongside everything else (a small table) rather
  // than in a second round trip after the roster.
  // Today's status from the Calendar, Settings and public holidays (same as the Roster).
  const todayStatusP = weekdayKey ? getDayStatuses(today, today).catch(() => null) : Promise.resolve(null);
  const combosP = weekdayKey ? getRoomCombinations(today, today).catch(() => []) : Promise.resolve([]);
  // 0163: a booking change whose week has arrived is copied into the current booking first.
  await applyDueBookingChanges(supabase as any);
  const [todayStatus, allRooms, week, monthGrid, roll, checkStatuses, { data: staffRows }, leaveResult, allergyResult, scheduleResult, rosterCheck] = await Promise.all([
    todayStatusP,
    getRosterRooms(),
    getRosterWeekByStartDate(weekStart),
    getCalendarMonth(today.slice(0, 7)),
    weekdayKey
      ? todayStatusP.then((ds) => getWeekdayRoomRoll(weekdayKey, new Date(`${today}T12:00:00Z`), ds?.centreDays[today], today))
      : Promise.resolve([] as Awaited<ReturnType<typeof getWeekdayRoomRoll>>),
    getThisWeeksHazardCheckStatus(weekStart, today).catch(() => [] as RoomWeekStatus[]),
    supabase.from("staff").select("id, full_name"),
    // Approved leave that covers today (whole or part day).
    supabase.from("staff_leave").select("id, staff_id, leave_type, start_date, end_date, start_time, status").eq("status", "approved").lte("start_date", today).gte("end_date", today),
    // Children with an allergy on file, and today's bookings, for the
    // "with allergies" count beside each room.
    weekdayKey
      ? supabase.from("children").select("id, room_id, start_date").eq("status", "active").eq("allergy_status", "recorded")
      : Promise.resolve({ data: [], error: null }),
    weekdayKey
      ? supabase.from("child_enrolled_schedule").select(`child_id, ${weekdayKey}_start, ${weekdayKey}_end`)
      : Promise.resolve({ data: [], error: null }),
    // The roster loader above can't tell "no roster" from "couldn't read",
    // so this small read is kept just for its error.
    supabase.from("roster_weeks").select("id").eq("week_start_date", weekStart).limit(1),
  ]);

  const holiday = monthGrid
    .flatMap((w) => w.days)
    .find((d) => d.date === today)
    ?.events.find((e) => e.kind === "public_holiday");
  const st = todayStatus?.statuses[today];
  const closedReason = !weekdayKey
    ? "Closed at weekends"
    : st && isClosedKind(st.kind)
      ? st.label ?? "Centre closed"
      : holiday && holiday.kind === "public_holiday"
        ? `Public holiday — ${holiday.name}`
        : null;

  // "Entered" means at least one shift exists anywhere in this week. A week
  // with shifts but none today is a genuine 0 for today; a week with none
  // at all hasn't been rostered yet.
  const weekShifts = week?.shifts ?? [];
  const rosterEntered = weekShifts.length > 0;
  const todayShifts = weekShifts.filter((s) => s.shift_date === today);
  const staffIdsToday = Array.from(new Set(todayShifts.map((s) => s.staff_id)));

  const staffNameById = new Map<string, string>(((staffRows ?? []) as Array<{ id: string; full_name: string }>).map((s): [string, string] => [s.id, s.full_name]));
  const nameOf = (id: string) => staffNameById.get(id) ?? "Unknown staff member";

  // Leave today. Someone on approved leave for the whole day isn't counted
  // in a room or towards the centre, even if a shift is still saved for
  // them (the same rule as Roster → Coverage). Days marked unavailable or
  // as a day off remove them from the count too, but aren't "away".
  type LeaveToday = { id: string; staff_id: string; leave_type: string; start_time: string | null };
  const leaveToday = leaveResult.error ? null : ((leaveResult.data ?? []) as LeaveToday[]);
  // Public Holiday Worked (0116) is time at work, not leave.
  const awayAllDay = new Set((leaveToday ?? []).filter((l) => !l.start_time && l.leave_type !== "ph_worked").map((l) => l.staff_id));

  // Rooms come from the roster's own list (everything except the old
  // "Float" room), in the order set there. Float, Admin and Event shifts
  // never count towards a room.
  const floatRoomId = floatRoomIdOf(allRooms);
  const rooms = shiftRooms(allRooms);
  const staffByRoom = new Map<string, Set<string>>();
  todayShifts.forEach((s) => {
    const activity = shiftActivity(s, floatRoomId);
    if (activity.kind !== "room" || awayAllDay.has(s.staff_id)) return;
    const set = staffByRoom.get(activity.roomId) ?? new Set<string>();
    set.add(s.staff_id);
    staffByRoom.set(activity.roomId, set);
  });

  // Combined rooms today (0115): counted as one group, in the host room,
  // with the staff from all of its rooms.
  const combosToday = combinationsOn(await combosP, today);
  const rollByRoomId = new Map(mergeRolls(roll, combosToday).filter((r) => r.room).map((r) => [r.room!.id, r]));
  const roomUnits = mergeRoomGroups(
    rooms.map((room) => ({ room, ids: [room.id], name: room.name })),
    combosToday,
    (u) => (u.ids.length === 1 ? u.ids[0] : null),
    (members) => ({ room: members[0].room, ids: members.flatMap((m) => m.ids), name: `${members.map((m) => m.name).join(" + ")} (in ${members[0].name})` })
  );

  // Children with an allergy on file who are booked today, by room.
  let allergyByRoom: Map<string | null, number> | null = null;
  if (!allergyResult.error && !scheduleResult.error) {
    const centreDay = todayStatus?.centreDays[today];
    const booked = new Map<string, { startMin: number; endMin: number }>();
    ((scheduleResult.data ?? []) as any[]).forEach((row) => {
      const startMin = timeToMinutes(row[`${weekdayKey}_start`]);
      const endMin = timeToMinutes(row[`${weekdayKey}_end`]);
      if (startMin !== null && endMin !== null && endMin > startMin) booked.set(row.child_id, { startMin, endMin });
    });
    allergyByRoom = new Map();
    for (const c of (allergyResult.data ?? []) as Array<{ id: string; room_id: string | null; start_date: string | null }>) {
      const b = booked.get(c.id);
      if (!b || !hasStarted(c.start_date, today) || !bookingOverlapsOpenHours(b, centreDay)) continue;
      allergyByRoom.set(c.room_id ?? null, (allergyByRoom.get(c.room_id ?? null) ?? 0) + 1);
    }
  }

  const dashboardRooms: DashboardRoom[] = roomUnits.map(({ room, ids, name }) => {
    const r = rollByRoomId.get(room.id);
    const staffIds = Array.from(new Set(ids.flatMap((id) => Array.from(staffByRoom.get(id) ?? []))));
    const staffNames = staffIds.map(nameOf).sort();
    const childrenExpected = r?.enrolledTotal ?? 0;
    const unknownAge = r?.enrolledUnknown ?? 0;

    // Same ratio calculation as Roster → Coverage / Room ratios: the day's
    // peak minimum-staff figure across the ratio snapshot times, compared
    // with how many different people are rostered in the room. Children with
    // no date of birth can't be placed in an age group, so the requirement
    // is worked out both ways (counted as over-2 and as under-2); if the
    // answer depends on them, the dashboard says so instead of guessing.
    const snapshots = r?.snapshots ?? [];
    const required = snapshots.reduce((max, s) => Math.max(max, minStaffRequired(s.under2, s.over2 + s.unknown)), 0);
    const requiredIfUnder2 = snapshots.reduce(
      (max, s) => Math.max(max, minStaffRequired(s.under2 + s.unknown, s.over2)),
      0
    );
    const rostered = staffIds.length;

    let coverage: RoomCoverage;
    if (closedReason) coverage = { kind: "closed" };
    else if (!rosterEntered) coverage = { kind: "no_roster" };
    else if (childrenExpected === 0 && rostered === 0) coverage = { kind: "not_operating" };
    else if (rostered >= requiredIfUnder2) coverage = { kind: "met", required: requiredIfUnder2, rostered };
    else if (rostered >= required && unknownAge > 0)
      coverage = { kind: "check_ages", required: requiredIfUnder2, rostered, missingAges: unknownAge };
    else coverage = { kind: "short", required, rostered };

    return {
      id: room.id,
      name,
      color: room.color,
      childrenExpected,
      under2: r?.enrolledUnder2 ?? 0,
      over2: r?.enrolledOver2 ?? 0,
      unknownAge,
      staffNames,
      coverage,
      allergyCount: closedReason ? 0 : allergyByRoom ? ids.reduce((n, id) => n + (allergyByRoom!.get(id) ?? 0), 0) : null,
    };
  });

  // Enough adults across the whole centre, floats included, at each of the
  // roster's check times — going by bookings. Rooms share staff and floats
  // move to where they're needed, so Home judges the centre, not each room
  // (see lib/home/desk.ts). Room-by-room figures are on Roster → Coverage.
  const cover: TimeCover[] = closedReason || !rosterEntered ? [] : centreCoverByTime(centreNeeds(roll), timedShifts(todayShifts, floatRoomId), awayAllDay);
  const floatNames = Array.from(
    new Set(todayShifts.filter((s) => shiftActivity(s, floatRoomId).kind === "float" && !awayAllDay.has(s.staff_id)).map((s) => nameOf(s.staff_id)))
  ).sort();

  const away: AwayToday[] | null = leaveToday
    ? leaveToday
        .filter((l) => l.leave_type !== "unavailable" && l.leave_type !== "day_off" && l.leave_type !== "ph_worked")
        .map((l) => {
          const coverShift = todayShifts.find((s) => s.covering_for_staff_id === l.staff_id);
          return { staffId: l.staff_id, name: nameOf(l.staff_id), partDay: Boolean(l.start_time), coveredBy: coverShift ? nameOf(coverShift.staff_id) : null };
        })
        .filter((a, i, list) => list.findIndex((x) => x.staffId === a.staffId) === i)
        .sort((a, b) => a.name.localeCompare(b.name))
    : null;

  const checks = checkStatuses;
  const unassignedChildren = closedReason ? 0 : roll.filter((r) => !r.room).reduce((sum, r) => sum + r.enrolledTotal, 0);

  return {
    today,
    weekStart,
    closedReason,
    childrenExpected: closedReason ? null : dashboardRooms.reduce((sum, r) => sum + r.childrenExpected, 0) + unassignedChildren,
    rosterEntered,
    rosterFailed: Boolean(rosterCheck.error),
    staffRosteredToday: staffIdsToday.length,
    roomsOperating: closedReason
      ? 0
      : dashboardRooms.filter((r) => r.childrenExpected > 0 || r.staffNames.length > 0).length,
    roomsTotal: dashboardRooms.length,
    dailyChecks: checks.length > 0 ? { signedOff: checks.filter((c) => c.todaySignedOff === true).length, total: checks.length } : null,
    rooms: dashboardRooms,
    unassignedChildren,
    floatNames,
    unknownAges: closedReason ? 0 : roll.reduce((sum, r) => sum + r.enrolledUnknown, 0),
    away,
    cover,
    shortNow: shortSummary(cover),
  };
}

// ---------------------------------------------------------------------------
// Needs you
// ---------------------------------------------------------------------------

export type AttentionUrgency = "high" | "medium" | "low";

export type AttentionItem = {
  id: string;
  category: string;
  title: string;
  /** The room, person or record it's about. */
  context: string | null;
  /** Due date / urgency in words, e.g. "Overdue by 3 days", "Due in 5 days". */
  when: string | null;
  urgency: AttentionUrgency;
  actionLabel: string;
  href: string;
  /** Smaller sorts first within the same urgency. */
  sortKey: number;
};

export function dueWords(days: number): { when: string; urgency: AttentionUrgency } {
  if (days < 0) return { when: `Overdue by ${plural(Math.abs(days), "day", "days")}`, urgency: "high" };
  if (days === 0) return { when: "Due today", urgency: "high" };
  if (days <= 7) return { when: `Due in ${plural(days, "day", "days")}`, urgency: "medium" };
  return { when: `Due in ${plural(days, "day", "days")}`, urgency: "low" };
}

// The list itself is built in lib/data/home-desk.ts (getNeedsYou).

// ---------------------------------------------------------------------------
// Coming up
// ---------------------------------------------------------------------------

export type ComingUpKind = "centre_event" | "rooms_combined" | "child_birthday" | "starting" | "leaving" | "child_away" | "staff_birthday" | "staff_leave" | "public_holiday" | "milestone" | "settling_visit";

export type ComingUpItem = {
  key: string;
  date: string;
  /** Last day for a multi-day leave block, else null. */
  endDate: string | null;
  kind: ComingUpKind;
  title: string;
  detail: string | null;
  action: { label: string; href: string } | null;
  /** "HH:MM" start for a timed centre event — orders a day's events. */
  startTime?: string | null;
  /** Shown instead of the kind's usual label (a centre event's Calendar category). */
  label?: string;
  /** What changes on this date — set on a 2nd, 3rd or 5th birthday. */
  note?: string | null;
};

/** Whether this window's centre events loaded, and if any are on. */
export type CentreEventsState = "listed" | "none" | "error";

export type ComingUp = { items: ComingUpItem[]; centreEvents: CentreEventsState };

const COMING_UP_DAYS = 14;

type StaffBirthdayEmail = { id: string; status: string; scheduledFor: string | null; design: boolean };

/** Birthday emails to staff (linked to the birthday when prepared from
 * Home or scheduled), keyed "staffId|date". Never fails Home: anything
 * that can't load just shows "Prepare birthday email". */
async function loadStaffBirthdayEmails(from: string, to: string): Promise<Map<string, StaffBirthdayEmail>> {
  const out = new Map<string, StaffBirthdayEmail>();
  try {
    const supabase = createClient();
    const query = (cols: string) =>
      (supabase.from("email_messages") as any)
        .select(cols)
        .not("staff_id", "is", null)
        .is("child_id", null)
        .eq("reminder_kind", "birthday")
        .gte("reminder_event_date", from)
        .lte("reminder_event_date", to)
        .neq("status", "failed");
    let { data, error } = await query("id, staff_id, reminder_event_date, status, design, scheduled_for");
    if (error) ({ data, error } = await query("id, staff_id, reminder_event_date, status, design"));
    if (error) return out;
    const rank = (r: any) => (r.status === "sent" ? 3 : r.scheduled_for ? 2 : 1);
    ((data ?? []) as any[]).forEach((r) => {
      const key = `${r.staff_id}|${r.reminder_event_date}`;
      const had = out.get(key);
      const row: StaffBirthdayEmail = { id: r.id, status: r.status, scheduledFor: r.status === "draft" ? r.scheduled_for ?? null : null, design: Boolean(r.design) };
      if (!had || rank(r) > (had.status === "sent" ? 3 : had.scheduledFor ? 2 : 1)) out.set(key, row);
    });
  } catch {
    // Home still shows the birthday.
  }
  return out;
}

export async function getComingUp(today: string): Promise<ComingUp> {
  const end = addDays(today, COMING_UP_DAYS);
  const monthKeys = Array.from(new Set([today.slice(0, 7), end.slice(0, 7)]));

  const supabase = createClient();
  const [months, leave, reminders, centreEvents, childResult] = await Promise.all([
    Promise.all(monthKeys.map((m) => getCalendarMonth(m))),
    getStaffLeaveForRange(today, addDays(end, 1)),
    // Guarded like the sidebar badge: this depends on the email migration,
    // and Home must never fail just because that isn't in place.
    getUpcomingFamilyReminders(COMING_UP_DAYS).catch(() => []),
    // The same centre_events records the Calendar shows (NZ calendar dates),
    // read as the signed-in user.
    loadCentreEvents(today, addDays(end, 1)).catch((): CentreEventsResult => ({ ok: false })),
    // Dates of birth, for children turning 2, 3 or 5 (what changes is said
    // on the row).
    supabase.from("children").select("id, full_name, room_id, date_of_birth").eq("status", "active"),
  ]);

  const items: ComingUpItem[] = [];
  const seenDays = new Set<string>();
  const staffBirthdayEmails = await loadStaffBirthdayEmails(today, end);

  // Centre events: one row each, on its first day in the window. Opening
  // it goes to that same event in the Calendar.
  if (centreEvents.ok) {
    centreEvents.events.forEach((e) => {
      const startTime = e.all_day ? null : e.start_time?.slice(0, 5) ?? null;
      const label = CALENDAR_CATEGORY_LABEL[categoryOfCentreEvent(e.category)];
      items.push({
        key: `ce-${e.id}`,
        date: e.start_date < today ? today : e.start_date,
        endDate: e.end_date !== e.start_date ? e.end_date : null,
        kind: "centre_event",
        title: e.title,
        label,
        detail: [
          // Same wording as the Calendar: "All day", "9:30am" or "9:30am–11:00am".
          e.all_day || !startTime ? "All day" : e.end_time ? `${timeLabel(startTime)}–${timeLabel(e.end_time.slice(0, 5))}` : timeLabel(startTime),
          e.start_date < today ? `started ${formatShortDate(e.start_date)}` : null,
          e.location,
        ]
          .filter(Boolean)
          .join(" · "),
        action: { label: "Open in Calendar", href: `/calendar?date=${e.start_date}&open=${encodeURIComponent(`ce:${e.id}`)}` },
        startTime,
      });
    });
  }

  months
    .flat()
    .flatMap((w) => w.days)
    .filter((d) => d.date >= today && d.date <= end)
    .forEach((day) => {
      if (seenDays.has(day.date)) return; // the same day can appear in two months' padding weeks
      seenDays.add(day.date);
      day.events.forEach((e) => {
        if (e.kind === "public_holiday") {
          items.push({ key: `hol-${day.date}`, date: day.date, endDate: null, kind: "public_holiday", title: e.name, detail: null, action: null });
        } else if (e.kind === "staff_birthday") {
          const email = staffBirthdayEmails.get(`${e.staffId}|${day.date}`);
          const open = email ? (email.design ? `/email/design?draftId=${email.id}` : `/email/compose?draftId=${email.id}`) : null;
          items.push({
            key: `sbd-${e.staffId}-${day.date}`,
            date: day.date,
            endDate: null,
            kind: "staff_birthday",
            title: `${possessiveName(e.name)} birthday`,
            detail: !email ? null : email.status === "sent" ? "Email sent" : email.scheduledFor ? `Email scheduled ${formatNzDateTime(email.scheduledFor)}` : "Email drafted",
            action: !email
              ? { label: "Prepare birthday email", href: `/email/design?template=${STAFF_BIRTHDAY_TEMPLATE_KEY}&staffId=${e.staffId}&reminderKind=birthday&reminderDate=${day.date}` }
              : email.status === "sent"
                ? null
                : { label: email.scheduledFor ? "Open scheduled email" : "Continue email", href: open! },
          });
        }
        // Child birthdays come from the family reminders below (with their
        // email status); staff leave comes from the leave list (one row per
        // block, not one per day).
      });
    });

  reminders.forEach((r) => {
    // A first day opens the personalised welcome email (0141+), never the
    // general composer, and knows about its draft, part-sent or sent state.
    if (r.kind === "welcome") {
      const state = r.welcome ? (r.welcome.status === "sent" ? "Welcome sent" : r.welcome.status === "approved" ? "Welcome partly sent" : "Welcome draft saved") : r.alreadyHandled === "sent" ? "Email sent" : null;
      items.push({
        key: `${r.kind}-${r.childId}-${r.date}`,
        date: r.date,
        endDate: null,
        kind: "starting",
        title: `${displayName(r.childName)} starts`,
        detail: [r.roomName, state].filter(Boolean).join(" · ") || null,
        action: welcomeReminderAction(r),
      });
      return;
    }
    const composeHref =
      (r.alreadyHandled === "draft" || r.alreadyHandled === "scheduled") && r.draftEmailId
        ? `/email/compose?draftId=${r.draftEmailId}`
        : `/email/compose?template=${EMAIL_REMINDER_TEMPLATE_KEY[r.kind]}&childId=${r.childId}&reminderKind=${r.kind}&reminderDate=${r.date}`;
    const emailState = r.alreadyHandled === "sent" ? "Email sent" : r.alreadyHandled === "scheduled" ? (r.scheduledFor ? `Email scheduled ${formatNzDateTime(r.scheduledFor)}` : "Email scheduled") : r.alreadyHandled === "draft" ? "Email drafted" : null;
    const detailParts = [
      r.kind === "birthday" && r.turningAge !== null ? `Turning ${r.turningAge}` : null,
      r.roomName,
      emailState,
    ].filter(Boolean);
    items.push({
      key: `${r.kind}-${r.childId}-${r.date}`,
      date: r.date,
      endDate: null,
      kind: r.kind === "birthday" ? "child_birthday" : "leaving",
      title: r.kind === "birthday" ? `${possessiveName(r.childName)} birthday` : `${possessiveName(r.childName)} last day`,
      detail: detailParts.length > 0 ? detailParts.join(" · ") : null,
      action:
        r.alreadyHandled === "sent"
          ? null
          : {
              label:
                r.alreadyHandled === "scheduled"
                  ? "Open scheduled email"
                  : r.alreadyHandled === "draft"
                  ? "Continue email"
                  : r.kind === "birthday"
                    ? "Prepare birthday email"
                    : "Prepare farewell email",
              href: composeHref,
            },
    });
  });

  // Planned time away (0114): one row each, on its first day in the window.
  const childNames = new Map(((childResult.data ?? []) as Array<{ id: string; full_name: string }>).map((c) => [c.id, c.full_name]));
  (await getAwayRanges(today, end).catch(() => [])).forEach((a) => {
    const name = childNames.get(a.childId);
    if (!name) return;
    items.push({
      key: `away-${a.id}`,
      date: a.start < today ? today : a.start,
      endDate: a.end !== a.start ? a.end : null,
      kind: "child_away",
      title: `${displayName(name)} away`,
      detail: a.start < today ? `back after ${formatShortDate(a.end)}` : null,
      action: { label: "Open bookings", href: `/children/${a.childId}?tab=bookings` },
    });
  });

  // Combined rooms (0115): one row each, on its first day in the window.
  const [combos, roomList] = await Promise.all([getRoomCombinations(today, end).catch(() => []), getRosterRooms().catch(() => [])]);
  const roomName = (id: string) => roomList.find((r) => r.id === id)?.name ?? "Room";
  combos.forEach((c) => {
    items.push({
      key: `combined-${c.id}`,
      date: c.start < today ? today : c.start,
      endDate: c.end !== c.start ? c.end : null,
      kind: "rooms_combined",
      title: `${combinedLabel(c, roomName, roomList.map((r) => r.id)).replace(/ \(in /, " combined (in ")}`,
      detail: c.start < today ? `until ${formatShortDate(c.end)}` : null,
      action: { label: "Open ratios", href: "/roster/ratios#combined-rooms" },
    });
  });

  // Turning 2, 3 or 5: said on the child's birthday row; a row of its own
  // only if the birthday row isn't there (the reminders couldn't load).
  const milestones = childResult.error
    ? []
    : ageMilestones(
        ((childResult.data ?? []) as Array<{ id: string; full_name: string; room_id: string | null; date_of_birth: string | null }>).map((c) => ({ id: c.id, name: c.full_name, roomId: c.room_id, dateOfBirth: c.date_of_birth })),
        today,
        end
      );
  milestones.forEach((m) => {
    const birthday = items.find((i) => i.kind === "child_birthday" && i.key.startsWith(`birthday-${m.childId}-`));
    if (birthday) birthday.note = m.note;
    else
      items.push({
        key: `milestone-${m.childId}-${m.date}`,
        date: m.date,
        endDate: null,
        kind: "milestone",
        title: `${displayName(m.name)} turns ${m.age}`,
        detail: null,
        note: m.note,
        action: null,
      });
  });

  // Approved leave only. A request still waiting for a decision is in the
  // Leave job at the top of Home, not here.
  leave
    .filter((l) => l.status === "approved")
    .forEach((l) => {
      items.push({
        key: `leave-${l.id}`,
        date: l.start_date < today ? today : l.start_date,
        endDate: l.end_date !== l.start_date ? l.end_date : null,
        kind: "staff_leave",
        title: l.staff_name,
        detail: [
          ["annual", "sick", "unpaid", "other"].includes(l.leave_type)
            ? `${STAFF_LEAVE_TYPE_LABEL[l.leave_type]} leave`
            : STAFF_LEAVE_TYPE_LABEL[l.leave_type],
        ]
          .filter(Boolean)
          .join(" · "),
        action: null,
      });
    });

  // Settling visits (0146), from tomorrow (today's are in their own card). Manager and admin logins only.
  const settling = await getSettlingVisitsBetween(addDays(today, 1), end).catch(() => null);
  if (settling?.state === "ready")
    settling.visits.forEach((v) => {
      items.push({
        key: `settling-${v.id}`,
        date: v.date,
        endDate: null,
        kind: "settling_visit",
        title: `${v.childName}: settling visit`,
        detail: [timesWords(v.start, v.end) || "Times not set", v.roomName, v.parentNote || null].filter(Boolean).join(" · "),
        startTime: v.start,
        action: { label: "Open plan", href: `/children/${v.childId}?tab=bookings#settling-plan` },
      });
    });

  const kindOrder: Record<ComingUpKind, number> = {
    public_holiday: 0,
    centre_event: 1,
    staff_leave: 2,
    starting: 3,
    leaving: 4,
    child_away: 4.5,
    rooms_combined: 1.5,
    child_birthday: 5,
    milestone: 5,
    staff_birthday: 6,
    settling_visit: 3.5,
  };
  items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      kindOrder[a.kind] - kindOrder[b.kind] ||
      // All-day events first, then by start time.
      (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
      a.title.localeCompare(b.title)
  );
  const eventCount = items.filter((i) => i.kind === "centre_event").length;
  return { items, centreEvents: !centreEvents.ok ? "error" : eventCount > 0 ? "listed" : "none" };
}

// ---------------------------------------------------------------------------
// Recent activity
// ---------------------------------------------------------------------------

export type ActivityEntry = {
  id: string;
  text: string;
  context: { label: string; href: string } | null;
  at: string;
};

const COMPLIANCE_WORDS: Record<string, string> = {
  yes: "Marked as compliant",
  no: "Marked as not compliant",
  unsure: "Marked as unsure",
  na: "Marked as not applicable",
  not_assessed: "Assessment cleared",
};

const EVIDENCE_WORDS: Record<string, string> = {
  ready: "Evidence marked as ready",
  partial: "Evidence marked as partly complete",
  missing: "Evidence marked as missing",
  not_required: "Evidence marked as not required",
};

/** Turns the audit log's stored wording (which includes raw database values
 * like "not_required") into plain descriptions. Unknown event types fall
 * back to the stored description. */
function readableActivity(eventType: string, description: string): string {
  const quoted = description.match(/"([^"]*)"/)?.[1] ?? "";
  switch (eventType) {
    case "compliance_status_changed":
      return COMPLIANCE_WORDS[quoted] ?? description;
    case "evidence_status_changed":
      return EVIDENCE_WORDS[quoted] ?? description;
    case "evidence_uploaded":
      return quoted ? `Evidence uploaded: ${quoted}` : "Evidence uploaded";
    case "flagged":
      return description.replace(/^Flagged:\s*/i, "Flagged for follow-up: ");
    case "unflagged":
      return "Follow-up flag cleared";
    case "action_completed":
      return "Task marked complete";
    case "action_created":
      return quoted ? `Task created: ${quoted}` : "Task created";
    case "reviewed":
      return "Review details updated";
    default:
      return description;
  }
}

export async function getActivityEntries(limit = 6): Promise<ActivityEntry[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("activity_log")
    .select("id, event_type, description, created_at, criterion_id")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];

  const criterionIds = Array.from(new Set(data.map((r) => r.criterion_id).filter(Boolean))) as string[];
  const { data: criteria } =
    criterionIds.length > 0
      ? await supabase.from("ero_criteria").select("id, code").in("id", criterionIds)
      : { data: [] as { id: string; code: string }[] };
  const codeById = new Map((criteria ?? []).map((c) => [c.id as string, c.code as string]));

  return data.map((r) => {
    const code = r.criterion_id ? codeById.get(r.criterion_id as string) : undefined;
    return {
      id: r.id as string,
      text: readableActivity(r.event_type as string, (r.description as string) ?? ""),
      context: code ? { label: `ERO ${code}`, href: `/checklist/${code}` } : null,
      at: r.created_at as string,
    };
  });
}
