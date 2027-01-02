// What a kaiako sees for one day, one roster week, and their own leave —
// worked out from the cut-down records a kaiako login can read. Pure and
// client-safe (no database access here), so the rules can be tested alone.

import { hasStarted } from "@/lib/attending";
import { bookingOverlapsOpenHours, timeToMinutes } from "@/lib/expected-roll";
import { informationAnswer, limitsCollection, restrictionActive, type AllergyStatus, type RestrictionRow } from "@/lib/children/records";
import type { CentreDay } from "@/lib/centre-days";
import { onCallStatus, onCallTime, type OnCall } from "@/lib/on-call";
import { addDays, formatShortDate, formatTime } from "@/lib/utils";

// ---------------------------------------------------------------------------
// The day's children
// ---------------------------------------------------------------------------

export type DayChildRow = {
  id: string;
  full_name: string;
  preferred_name: string | null;
  room_id: string | null;
  start_date: string | null;
  allergy_status: string | null;
  uses_own_sunblock: boolean | null;
  dietary_preferences: string | null;
  photo_storage_path?: string | null;
};

export type DayScheduleRow = { child_id: string; start: string | null; end: string | null };

export type DayRoomRow = { id: string; name: string; color: string | null; sort_order: number | null };

export type DayChild = {
  id: string;
  name: string;
  /** "8.30am–3pm" */
  hours: string;
  startMin: number;
  /** What to show beside the name about allergies. */
  allergy: { tone: "alert" | "check" | "none"; text: string | null };
  /** A current access or collection restriction is on file. */
  restricted: boolean;
  /** A current restriction on sharing information or photos (0127). */
  noInformation?: boolean;
  ownSunblock: boolean;
  dietary: string | null;
  photoPath: string | null;
};

export type DayRoom = {
  id: string;
  name: string;
  color: string | null;
  children: DayChild[];
  /** Combined rooms today (0115): "Together in Pukewa today". */
  combinedNote?: string;
};

export type MyDay = { rooms: DayRoom[]; total: number; withAllergies: number; restricted: number };

export const NO_ROOM_ID = "no-room";

export function childDisplayName(c: { full_name: string; preferred_name?: string | null }): string {
  const preferred = c.preferred_name?.trim();
  const full = c.full_name.trim();
  if (!preferred || full.toLowerCase().startsWith(preferred.toLowerCase())) return full;
  return `${full} (${preferred})`;
}

export function allergyNote(status: string | null | undefined, allergens: string[]): DayChild["allergy"] {
  const list = allergens.map((a) => a.trim()).filter(Boolean);
  if (list.length > 0) return { tone: "alert", text: `Allergy: ${list.join(", ")}` };
  const s = (status ?? "not_confirmed") as AllergyStatus;
  if (s === "none_known") return { tone: "none", text: null };
  if (s === "recorded") return { tone: "check", text: "Allergy on file — open to check" };
  return { tone: "check", text: "Allergies not confirmed" };
}

/** Children booked in on `date`, by room, in arrival order. Same rule as
 * the roster's expected numbers: enrolled now, started by that date, booked
 * that weekday, and (on a short day) booked during the open hours. A closed
 * day has nobody. */
export function buildMyDay(input: {
  date: string;
  children: DayChildRow[];
  schedules: DayScheduleRow[];
  allergies: Array<{ child_id: string; allergen: string }>;
  restrictions: RestrictionRow[];
  rooms: DayRoomRow[];
  centreDay?: CentreDay;
}): MyDay {
  const scheduleByChild = new Map(input.schedules.map((s): [string, DayScheduleRow] => [s.child_id, s]));
  const allergensByChild = new Map<string, string[]>();
  input.allergies.forEach((a) => allergensByChild.set(a.child_id, [...(allergensByChild.get(a.child_id) ?? []), a.allergen]));
  const live = input.restrictions.filter((r) => restrictionActive(r, input.date));
  const restrictedChildren = new Set(live.filter((r) => limitsCollection(r.kind)).map((r) => r.child_id));
  const noInfoChildren = new Set(live.filter((r) => informationAnswer(r) === "yes").map((r) => r.child_id));

  const byRoom = new Map<string, DayChild[]>();
  for (const c of input.children) {
    if (!hasStarted(c.start_date, input.date)) continue;
    const s = scheduleByChild.get(c.id);
    const startMin = timeToMinutes(s?.start);
    const endMin = timeToMinutes(s?.end);
    if (startMin === null || endMin === null || endMin <= startMin) continue;
    if (!bookingOverlapsOpenHours({ startMin, endMin }, input.centreDay)) continue;
    const key = c.room_id ?? NO_ROOM_ID;
    const list = byRoom.get(key) ?? [];
    list.push({
      id: c.id,
      name: childDisplayName(c),
      hours: `${formatTime(s!.start)}–${formatTime(s!.end)}`,
      startMin,
      allergy: allergyNote(c.allergy_status, allergensByChild.get(c.id) ?? []),
      restricted: restrictedChildren.has(c.id),
      ...(noInfoChildren.has(c.id) ? { noInformation: true } : {}),
      ownSunblock: Boolean(c.uses_own_sunblock),
      dietary: c.dietary_preferences?.trim() || null,
      photoPath: c.photo_storage_path ?? null,
    });
    byRoom.set(key, list);
  }

  const sortKids = (list: DayChild[]) => list.slice().sort((a, b) => a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" }));
  // Only rooms that have children enrolled in them — a roster-only room
  // (such as Float) never has a list of children.
  const roomsWithChildren = new Set(input.children.map((c) => c.room_id).filter(Boolean));
  const rooms: DayRoom[] = input.rooms
    .filter((r) => roomsWithChildren.has(r.id))
    .sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.name.localeCompare(b.name))
    .map((r) => ({ id: r.id, name: r.name, color: r.color, children: sortKids(byRoom.get(r.id) ?? []) }));
  const known = new Set(input.rooms.map((r) => r.id));
  const stray = Array.from(byRoom.entries())
    .filter(([key]) => key === NO_ROOM_ID || !known.has(key))
    .flatMap(([, list]) => list);
  if (stray.length > 0) rooms.push({ id: NO_ROOM_ID, name: "No room set", color: null, children: sortKids(stray) });

  const all = rooms.flatMap((r) => r.children);
  return {
    rooms,
    total: all.length,
    withAllergies: all.filter((c) => c.allergy.tone === "alert").length,
    restricted: all.filter((c) => c.restricted).length,
  };
}

// ---------------------------------------------------------------------------
// The published roster for a week
// ---------------------------------------------------------------------------

export type RosterShiftRow = {
  id: string;
  staff_id: string;
  room_id: string | null;
  shift_date: string;
  start_time: string;
  end_time: string;
  role: string | null;
  cover_room_id?: string | null;
  cover_start?: string | null;
  cover_end?: string | null;
  covering_for_staff_id?: string | null;
};

export type AbsenceRow = { id: string; staff_id: string; start_date: string; end_date: string; start_time: string | null; end_time: string | null };

export type RosterEntry = {
  id: string;
  staffId: string;
  name: string;
  hours: string;
  startMin: number;
  isMe: boolean;
  /** "Float", "Admin", "Event" — null for an ordinary room shift. */
  tag: string | null;
  /** "Covering Tainui 12pm–1pm", "Covering for Sam" — null when there's nothing to add. */
  note: string | null;
};

export type RosterDayGroup = { id: string; name: string; color: string | null; entries: RosterEntry[] };

export type RosterDay = {
  date: string;
  /** "Mon 14 Dec" */
  label: string;
  isToday: boolean;
  groups: RosterDayGroup[];
  /** "Sam Example", "Kiri Example (until 12pm)" */
  away: string[];
  mine: RosterEntry[];
  /** Who's on call (0165), leaving out anyone away or already called in (they're listed with their shift). */
  onCall: Array<{ id: string; name: string; time: string; note: string | null; isMe: boolean }>;
  count: number;
};

const ROLE_TAG: Record<string, string> = { admin: "Admin", event: "Event", float: "Float" };
const OTHER_GROUP = "other";
const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** Monday–Friday of the week starting `weekStart`, from the shifts of a
 * published roster. People with no name on file are shown as "Staff member"
 * rather than left out. */
export function buildRosterWeek(input: {
  weekStart: string;
  today: string;
  shifts: RosterShiftRow[];
  staff: Array<{ id: string; full_name: string }>;
  rooms: DayRoomRow[];
  absences: AbsenceRow[];
  myStaffId: string | null;
  onCall?: OnCall[];
  /** Dates the centre is closed. */
  closed?: string[];
}): RosterDay[] {
  const nameOf = new Map(input.staff.map((s): [string, string] => [s.id, s.full_name]));
  const roomOf = new Map(input.rooms.map((r): [string, DayRoomRow] => [r.id, r]));
  const orderedRooms = input.rooms.slice().sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999) || a.name.localeCompare(b.name));

  return WEEKDAY_SHORT.map((wd, i) => {
    const date = addDays(input.weekStart, i);
    const dayShifts = input.shifts.filter((s) => s.shift_date === date);
    const entries = dayShifts.map((s): { groupId: string; entry: RosterEntry } => {
      const notes: string[] = [];
      if (s.cover_room_id && s.cover_start && s.cover_end && roomOf.has(s.cover_room_id)) {
        notes.push(`Covering ${roomOf.get(s.cover_room_id)!.name} ${formatTime(s.cover_start)}–${formatTime(s.cover_end)}`);
      }
      if (s.covering_for_staff_id) notes.push(`Covering for ${nameOf.get(s.covering_for_staff_id) ?? "a colleague"}`);
      return {
        groupId: s.room_id && roomOf.has(s.room_id) ? s.room_id : OTHER_GROUP,
        entry: {
          id: s.id,
          staffId: s.staff_id,
          name: nameOf.get(s.staff_id) ?? "Staff member",
          hours: `${formatTime(s.start_time)}–${formatTime(s.end_time)}`,
          startMin: timeToMinutes(s.start_time) ?? 0,
          isMe: Boolean(input.myStaffId) && s.staff_id === input.myStaffId,
          tag: s.role && ROLE_TAG[s.role] ? ROLE_TAG[s.role] : null,
          note: notes.length ? notes.join(" · ") : null,
        },
      };
    });
    const sortEntries = (list: RosterEntry[]) => list.slice().sort((a, b) => a.startMin - b.startMin || a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" }));
    const groups: RosterDayGroup[] = orderedRooms
      .map((r) => ({ id: r.id, name: r.name, color: r.color, entries: sortEntries(entries.filter((e) => e.groupId === r.id).map((e) => e.entry)) }))
      .filter((g) => g.entries.length > 0);
    const other = sortEntries(entries.filter((e) => e.groupId === OTHER_GROUP).map((e) => e.entry));
    if (other.length > 0) groups.push({ id: OTHER_GROUP, name: "Other duties", color: null, entries: other });

    const away = input.absences
      .filter((a) => a.start_date <= date && a.end_date >= date)
      .map((a) => {
        const name = nameOf.get(a.staff_id) ?? "Staff member";
        return a.start_time && a.end_time ? `${name} (${formatTime(a.start_time)}–${formatTime(a.end_time)})` : name;
      })
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
      .sort((a, b) => a.localeCompare(b, "en-NZ", { sensitivity: "base" }));

    return {
      date,
      label: `${wd} ${formatShortDate(date)}`,
      isToday: date === input.today,
      groups,
      away,
      mine: sortEntries(entries.map((e) => e.entry).filter((e) => e.isMe)),
      onCall: (input.onCall ?? [])
        .filter((o) => o.on_date === date && onCallStatus(o, { shifts: dayShifts, leave: input.absences, closed: Boolean(input.closed?.includes(date)) }) === "on_call")
        .map((o) => ({ id: o.id, name: nameOf.get(o.staff_id) ?? "Staff member", time: onCallTime(o), note: o.notes, isMe: Boolean(input.myStaffId) && o.staff_id === input.myStaffId }))
        .sort((a, b) => a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" })),
      count: entries.length,
    };
  });
}

// ---------------------------------------------------------------------------
// Own leave
// ---------------------------------------------------------------------------

export const MY_LEAVE_TYPES = [
  { value: "annual", label: "Annual leave" },
  { value: "unpaid", label: "Unpaid leave" },
  { value: "other", label: "Other leave" },
] as const;

export type MyLeaveType = (typeof MY_LEAVE_TYPES)[number]["value"];

export const MY_LEAVE_TYPE_LABEL: Record<string, string> = {
  annual: "Annual leave",
  sick: "Sick leave",
  unpaid: "Unpaid leave",
  other: "Other leave",
  unavailable: "Not available",
  day_off: "Day off",
  stat_taken: "Statutory Holiday Taken",
  alt_taken: "Alternative Holiday Taken",
  ph_worked: "Public Holiday Worked",
};

export const MY_LEAVE_STATUS: Record<string, { label: string; tone: "ready" | "attention" | "action" | "neutral" }> = {
  requested: { label: "Waiting for a decision", tone: "attention" },
  approved: { label: "Approved", tone: "ready" },
  declined: { label: "Declined", tone: "action" },
  cancelled: { label: "Withdrawn", tone: "neutral" },
};

export const MAX_LEAVE_DAYS = 120;
export const MAX_LEAVE_NOTE = 500;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** The same checks the database makes on a leave request, so the form can
 * say what's wrong before anything is sent. Null when it's fine. */
export function checkLeaveRequest(input: { start: string; end: string; type: string; today: string; note?: string | null }): string | null {
  if (!ISO.test(input.start) || !ISO.test(input.end) || Number.isNaN(Date.parse(`${input.start}T00:00:00Z`)) || Number.isNaN(Date.parse(`${input.end}T00:00:00Z`))) {
    return "Choose the first and last day of your leave.";
  }
  if (input.end < input.start) return "The last day needs to be on or after the first day.";
  if (input.start < input.today) return "Leave that has already started needs to be entered by a manager.";
  if (daysBetween(input.start, input.end) > MAX_LEAVE_DAYS) return "That's more than four months. Talk to a manager about long leave.";
  if (!MY_LEAVE_TYPES.some((t) => t.value === input.type)) return "Choose annual, unpaid or other leave.";
  if ((input.note ?? "").length > MAX_LEAVE_NOTE) return `Keep the note under ${MAX_LEAVE_NOTE} characters.`;
  return null;
}

/** "Mon 5 Apr – Fri 9 Apr 2027", or one date for a single day. */
export function leaveDatesLabel(start: string, end: string): string {
  const fmt = (d: string, withYear: boolean) =>
    new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  if (start === end) return fmt(start, true);
  return `${fmt(start, start.slice(0, 4) !== end.slice(0, 4))} – ${fmt(end, true)}`;
}

/** Weekdays (Mon–Fri) from start to end inclusive — how many working days a request covers. */
export function weekdaysIn(start: string, end: string): number {
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) n += 1;
    if (n > 400) break;
  }
  return n;
}

/** Plain words for a database refusal, so nobody sees a raw error. */
export function leaveErrorMessage(message: string | null | undefined): string {
  const m = message ?? "";
  const known = [
    "This login isn't linked to a staff member yet. Ask a manager to link it in Settings.",
    "Choose a first and last day, with the last day on or after the first.",
    "Leave that has already started needs to be entered by a manager.",
    "That's more than four months. Talk to a manager about long leave.",
    "Choose annual, unpaid or other leave.",
    "You already have leave requested or approved in those dates.",
    "Please sign in again.",
  ];
  const hit = known.find((k) => m.includes(k));
  if (hit) return hit;
  if (/request_my_leave|cancel_my_leave|schema cache|does not exist/i.test(m)) return "Leave requests aren't switched on yet. Ask your manager — Earlydesk needs a database update first.";
  return "Your request couldn't be saved just now. Check your connection and try again.";
}
