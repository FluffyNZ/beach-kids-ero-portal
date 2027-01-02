import "server-only";
import { getIeCalendar } from "@/lib/data/evaluation";
import { createClient } from "@/lib/supabase/server";
import { getAwayRanges } from "@/lib/data/time-away";
import { awayDatesLabel } from "@/lib/time-away";
import { getRoomCombinations } from "@/lib/data/room-combinations";
import { combinedLabel } from "@/lib/room-combinations";
import { hoursLabel, isPhLeaveType } from "@/lib/public-holiday-leave";
import { getProfilesMap } from "@/lib/data/profiles";
import { addDays, addMonths, mondayOfDateString } from "@/lib/utils";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { leaveInWords, STAFF_DOCUMENT_CATEGORY_LABEL, STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { PUBLIC_SUGGESTION_CATEGORIES, categoryOfCentreEvent } from "@/lib/calendar/categories";
import type { CalendarItem, CentreEvent, CentreNote } from "@/lib/calendar/types";
import { shortDate } from "@/lib/calendar/dates";
import { certificateRecords, CERTIFICATE_DOC_SELECT, CERTIFICATE_QUAL_SELECT } from "@/lib/certificates/records";
import { mergeCertificates, NO_RECORDS } from "@/lib/certificates/current";
import { loadRegisterRecords } from "@/lib/certificates/load";
import type { CalendarDay, CalendarEvent, StaffLeave } from "@/lib/types";
import type { StaffLeaveType, StaffLeaveStatus } from "@/lib/supabase/database.types";
import { displayName, possessiveName } from "@/lib/name-format";

export type CalendarWeek = {
  weekStartDate: string;
  days: CalendarDay[];
};

const STAFF_PHOTO_BUCKET = process.env.NEXT_PUBLIC_STAFF_PHOTOS_BUCKET || "staff-photos";
const CHILD_PHOTO_BUCKET = process.env.NEXT_PUBLIC_CHILD_PHOTOS_BUCKET || "child-photos";
const PHOTO_SIGNED_URL_TTL_SECONDS = 60 * 60; // 1 hour — matches the profile pages' own photo links

type StaffLeaveRow = {
  id: string;
  staff_id: string;
  leave_type: StaffLeaveType;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
  private_notes: string | null;
  status: StaffLeaveStatus;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  /** 0116 — absent before it's run. */
  paid_hours?: number | string | null;
};

/** Declined/cancelled leave didn't happen — it's kept in the table as a
 * record (and still shown in the editable Staff leave list so there's a
 * history of what was asked for and what was decided), but it's excluded
 * from anything that treats leave as a fact: the Calendar grid/list, the
 * Home dashboard's "upcoming" list, and the Roster week grid. */
function isVisibleLeaveStatus(status: StaffLeaveStatus): boolean {
  return status === "requested" || status === "approved";
}

/** True when a YYYY-MM-DD date's month/day matches a stored date of birth's
 * month/day — the year is deliberately ignored, since a birthday recurs
 * every year regardless of when someone was born. */
function isBirthdayOn(dateOfBirth: string, date: string): boolean {
  return dateOfBirth.slice(5, 10) === date.slice(5, 10);
}

/** One calendar month, laid out as a real Monday–Sunday grid (padded with
 * the trailing days of the previous/next month, same convention as the
 * hazard-check room calendar) with every event — NZ public holidays,
 * booked staff leave, and staff/child birthdays — attached to the day it
 * falls on. Public holidays are computed on the fly (see
 * nz-public-holidays.ts); nothing here is stored or seeded. Birthdays only
 * appear once a real date of birth has been entered on a profile — nothing
 * is inferred from a child's stored age. */
export async function getCalendarMonth(monthKey: string): Promise<CalendarWeek[]> {
  const monthStart = `${monthKey}-01`;
  const monthEnd = addMonths(monthStart, 1); // first day of the following month (exclusive)
  const gridStart = mondayOfDateString(monthStart);

  const weekStarts: string[] = [];
  let w = gridStart;
  while (w < monthEnd) {
    weekStarts.push(w);
    w = addDays(w, 7);
  }
  const gridEnd = addDays(weekStarts[weekStarts.length - 1], 7); // exclusive end of the whole grid

  const supabase = createClient();
  const [{ data: leaveRows }, { data: staffRows }, { data: childRows }, profiles] = await Promise.all([
    supabase
      .from("staff_leave")
      .select("*")
      .lt("start_date", gridEnd)
      .gte("end_date", gridStart),
    supabase.from("staff").select("id, full_name, date_of_birth, photo_storage_path"),
    supabase
      .from("children")
      .select("id, full_name, date_of_birth, photo_storage_path")
      .eq("status", "active"),
    getProfilesMap(),
  ]);

  const staffNameById = new Map((staffRows ?? []).map((s) => [s.id as string, s.full_name as string]));

  // Only sign photos for people whose birthday actually falls somewhere in
  // this grid — there's no reason to mint a signed URL for every staff
  // member and child on every single month view.
  const staffWithBirthdayInGrid = (staffRows ?? []).filter(
    (s) => s.date_of_birth && weekStarts.some((ws) => Array.from({ length: 7 }, (_, i) => isBirthdayOn(s.date_of_birth as string, addDays(ws, i))).some(Boolean))
  );
  const childrenWithBirthdayInGrid = (childRows ?? []).filter(
    (c) => c.date_of_birth && weekStarts.some((ws) => Array.from({ length: 7 }, (_, i) => isBirthdayOn(c.date_of_birth as string, addDays(ws, i))).some(Boolean))
  );

  const staffPhotoUrlById = new Map<string, string>();
  const staffPhotoPaths = staffWithBirthdayInGrid
    .map((s) => s.photo_storage_path as string | null)
    .filter((p): p is string => Boolean(p));
  if (staffPhotoPaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from(STAFF_PHOTO_BUCKET)
      .createSignedUrls(staffPhotoPaths, PHOTO_SIGNED_URL_TTL_SECONDS);
    const urlByPath = new Map<string, string>();
    (signed ?? []).forEach((s) => {
      if (s.signedUrl && !s.error) urlByPath.set(s.path ?? "", s.signedUrl);
    });
    staffWithBirthdayInGrid.forEach((s) => {
      const path = s.photo_storage_path as string | null;
      if (path && urlByPath.has(path)) staffPhotoUrlById.set(s.id as string, urlByPath.get(path)!);
    });
  }

  const childPhotoUrlById = new Map<string, string>();
  const childPhotoPaths = childrenWithBirthdayInGrid
    .map((c) => c.photo_storage_path as string | null)
    .filter((p): p is string => Boolean(p));
  if (childPhotoPaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from(CHILD_PHOTO_BUCKET)
      .createSignedUrls(childPhotoPaths, PHOTO_SIGNED_URL_TTL_SECONDS);
    const urlByPath = new Map<string, string>();
    (signed ?? []).forEach((s) => {
      if (s.signedUrl && !s.error) urlByPath.set(s.path ?? "", s.signedUrl);
    });
    childrenWithBirthdayInGrid.forEach((c) => {
      const path = c.photo_storage_path as string | null;
      if (path && urlByPath.has(path)) childPhotoUrlById.set(c.id as string, urlByPath.get(path)!);
    });
  }

  const holidays = getNzPublicHolidaysInRange(gridStart, gridEnd);
  const holidaysByDate = new Map<string, CalendarEvent[]>();
  holidays.forEach((h) => {
    const list = holidaysByDate.get(h.date) ?? [];
    list.push({ kind: "public_holiday", date: h.date, name: h.name });
    holidaysByDate.set(h.date, list);
  });

  // Declined/cancelled leave is deliberately left out of the calendar grid
  // and event list — see isVisibleLeaveStatus above.
  const leave: StaffLeave[] = ((leaveRows ?? []) as StaffLeaveRow[])
    .filter((r) => isVisibleLeaveStatus(r.status))
    .map((r) => ({
      id: r.id,
      staff_id: r.staff_id,
      staff_name: staffNameById.get(r.staff_id) ?? "Former/unknown staff member",
      leave_type: r.leave_type,
      start_date: r.start_date,
      end_date: r.end_date,
      start_time: r.start_time,
      end_time: r.end_time,
      notes: r.notes,
      private_notes: r.private_notes,
      paid_hours: r.paid_hours === null || r.paid_hours === undefined ? null : Number(r.paid_hours),
      status: r.status,
      decided_by_name: r.decided_by ? profiles.get(r.decided_by)?.full_name ?? null : null,
      decided_at: r.decided_at,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

  return weekStarts.map((weekStartDate) => {
    const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(weekStartDate, i);
      const inMonth = date >= monthStart && date < monthEnd;
      const events: CalendarEvent[] = [...(holidaysByDate.get(date) ?? [])];

      leave.forEach((l) => {
        if (date >= l.start_date && date <= l.end_date) {
          events.push({ kind: "staff_leave", date, leave: l });
        }
      });

      (staffRows ?? []).forEach((s) => {
        if (s.date_of_birth && isBirthdayOn(s.date_of_birth as string, date)) {
          events.push({
            kind: "staff_birthday",
            date,
            staffId: s.id as string,
            name: displayName(s.full_name as string),
            photoUrl: staffPhotoUrlById.get(s.id as string) ?? null,
          });
        }
      });

      (childRows ?? []).forEach((c) => {
        if (c.date_of_birth && isBirthdayOn(c.date_of_birth as string, date)) {
          events.push({
            kind: "child_birthday",
            date,
            childId: c.id as string,
            name: displayName(c.full_name as string),
            photoUrl: childPhotoUrlById.get(c.id as string) ?? null,
          });
        }
      });

      return { date, inMonth, events };
    });
    return { weekStartDate, days };
  });
}

/** Staff leave booked within [startDate, endDate) — used for the editable
 * "Staff leave" list under the calendar grid and on Roster → Leave &
 * availability, so a booked block that started before this month/week (or
 * runs past it) still shows up while it overlaps.
 *
 * Unlike getCalendarMonth's events, this deliberately returns every status
 * including declined/cancelled — the editable list is where Ethan manages
 * requests, so it needs to show what's pending and what's been decided, not
 * just what's confirmed. Callers that treat leave as a fact about the
 * roster (the Roster week grid) filter by status themselves. */
export async function getStaffLeaveForRange(startDate: string, endDate: string): Promise<StaffLeave[]> {
  const supabase = createClient();
  const [{ data: leaveRows }, { data: staffRows }, profiles] = await Promise.all([
    supabase.from("staff_leave").select("*").lt("start_date", endDate).gte("end_date", startDate),
    supabase.from("staff").select("id, full_name"),
    getProfilesMap(),
  ]);

  const staffNameById = new Map((staffRows ?? []).map((s) => [s.id as string, s.full_name as string]));

  return ((leaveRows ?? []) as StaffLeaveRow[])
    .map((r) => ({
      id: r.id,
      staff_id: r.staff_id,
      staff_name: staffNameById.get(r.staff_id) ?? "Former/unknown staff member",
      leave_type: r.leave_type,
      start_date: r.start_date,
      end_date: r.end_date,
      start_time: r.start_time,
      end_time: r.end_time,
      notes: r.notes,
      private_notes: r.private_notes,
      paid_hours: r.paid_hours === null || r.paid_hours === undefined ? null : Number(r.paid_hours),
      status: r.status,
      decided_by_name: r.decided_by ? profiles.get(r.decided_by)?.full_name ?? null : null,
      decided_at: r.decided_at,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
}

/** Leave that staff have asked for and nobody has decided yet — every
 * request that hasn't finished, whatever week it falls in — earliest first.
 * (The week view above only shows leave overlapping that week, so a request
 * for a later month would otherwise be easy to miss.) */
export async function getPendingLeaveRequests(today: string): Promise<StaffLeave[]> {
  const supabase = createClient();
  const [{ data: leaveRows }, { data: staffRows }] = await Promise.all([
    supabase.from("staff_leave").select("*").eq("status", "requested").gte("end_date", today).order("start_date", { ascending: true }),
    supabase.from("staff").select("id, full_name"),
  ]);
  const staffNameById = new Map<string, string>(((staffRows ?? []) as Array<{ id: string; full_name: string }>).map((s): [string, string] => [s.id, s.full_name]));
  return ((leaveRows ?? []) as StaffLeaveRow[]).map((r) => ({
    id: r.id,
    staff_id: r.staff_id,
    staff_name: staffNameById.get(r.staff_id) ?? "Former/unknown staff member",
    leave_type: r.leave_type,
    start_date: r.start_date,
    end_date: r.end_date,
    start_time: r.start_time,
    end_time: r.end_time,
    notes: r.notes,
    private_notes: r.private_notes,
      paid_hours: r.paid_hours === null || r.paid_hours === undefined ? null : Number(r.paid_hours),
    status: r.status,
    decided_by_name: null,
    decided_at: r.decided_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

// ---------------------------------------------------------------------------
// Calendar redesign — one list of items from every place a centre date is
// actually recorded. Nothing is copied: each item points back to its own
// record, and only centre events and staff leave can be changed from the
// Calendar itself (everything else is edited on its own page).
// ---------------------------------------------------------------------------

export type CentreEventsResult = { ok: true; events: CentreEvent[] } | { ok: false };

/** Rows of centre_events overlapping [start, endExclusive), read with the
 * signed-in user's own session (so the table's access rules apply), and
 * saying whether the read worked — Home tells "none" and "couldn't load"
 * apart. */
export async function loadCentreEvents(
  start: string,
  endExclusive: string,
  client?: ReturnType<typeof createClient>
): Promise<CentreEventsResult> {
  const supabase = client ?? createClient();
  const columns = "id, title, category, start_date, end_date, all_day, start_time, end_time, location, notes, created_at, updated_at";
  const load = (cols: string) => (supabase.from("centre_events") as any).select(cols).lt("start_date", endExclusive).gte("end_date", start).order("start_date", { ascending: true });
  let { data, error } = await load(`${columns}, staff_update, staff_update_title, staff_update_note`);
  // Before 0167 those three columns aren't there.
  if (error && /staff_update/.test(error.message ?? "")) ({ data, error } = await load(columns));
  if (error) return { ok: false };
  return { ok: true, events: (data ?? []) as CentreEvent[] };
}

/** `available` is false until migration 0073 has been run; `loadFailed`
 * means the table is there but couldn't be read this time. */
export type CalendarNotesResult = { available: boolean; loadFailed: boolean; items: CalendarItem[] };

/** Centre notes in [start, endExclusive), as Calendar items. Only the
 * Calendar page calls this — notes are deliberately not part of
 * getCalendarItems or anything Marketing, Home or notifications read.
 */
export async function getCalendarNotes(start: string, endExclusive: string): Promise<CalendarNotesResult> {
  const supabase = createClient();
  const [{ data, error }, profiles] = await Promise.all([
    supabase
      .from("centre_notes")
      .select("id, note_date, body, created_at, updated_at, created_by")
      .gte("note_date", start)
      .lt("note_date", endExclusive)
      .order("created_at", { ascending: true }),
    getProfilesMap(),
  ]);
  if (error) {
    const missing = /42P01|PGRST205|does not exist|could not find the table/i.test(`${error.code ?? ""} ${error.message ?? ""}`);
    return { available: !missing, loadFailed: !missing, items: [] };
  }
  const items = ((data ?? []) as CentreNote[]).map((n): CalendarItem => {
    const by = n.created_by ? profiles.get(n.created_by)?.full_name ?? null : null;
    return {
      key: `note:${n.id}`,
      category: "note",
      title: n.body,
      startDate: n.note_date,
      endDate: n.note_date,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: null,
      detail: by ? `Added by ${by}` : null,
      source: "Calendar note",
      sourceHref: null,
      sourceLinkLabel: null,
      editable: "centre_note",
      centreNote: n,
      marketingIdeaKey: null,
    };
  });
  return { available: true, loadFailed: false, items };
}

/** Rows of centre_events overlapping [start, endExclusive). Returns [] if
 * the table isn't there (migration 0067 not run), so the page still works. */
export async function getCentreEvents(start: string, endExclusive: string): Promise<CentreEvent[]> {
  const result = await loadCentreEvents(start, endExclusive);
  return result.ok ? result.events : [];
}

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

function yearsBetween(dob: string, onDate: string): number {
  let age = Number(onDate.slice(0, 4)) - Number(dob.slice(0, 4));
  if (onDate.slice(5) < dob.slice(5)) age -= 1;
  return age;
}

/** Each yearly occurrence of a month/day within [start, endExclusive).
 * Same rule as the existing calendar: the month and day must match, so a
 * 29 February birthday shows only in leap years. */
function anniversariesIn(date: string, start: string, endExclusive: string): string[] {
  const out: string[] = [];
  const md = date.slice(5, 10);
  for (let y = Number(start.slice(0, 4)); y <= Number(endExclusive.slice(0, 4)); y++) {
    const d = `${y}-${md}`;
    const valid = new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
    if (valid && d >= start && d < endExclusive) out.push(d);
  }
  return out;
}

export async function getCalendarItems(start: string, endExclusive: string, todayNz: string): Promise<CalendarItem[]> {
  const supabase = createClient();
  const [awayRanges, combos, { data: roomRows }] = await Promise.all([
    getAwayRanges(start, addDays(endExclusive, -1)).catch(() => []),
    getRoomCombinations(start, addDays(endExclusive, -1)).catch(() => []),
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order", { ascending: true }),
  ]);
  const [events, leaveRows, staffRes, childRes, policyRes, docRes, qualRes, growthRes, settingsRes, profiles, registerRecords, checkinRes] = await Promise.all([
    getCentreEvents(start, endExclusive),
    supabase.from("staff_leave").select("*").lt("start_date", endExclusive).gte("end_date", start),
    supabase.from("staff").select("id, full_name, status, date_of_birth"),
    supabase.from("children").select("id, full_name, status, date_of_birth, start_date, leaving_date"),
    supabase.from("policies").select("id, title, status, next_review_date").gte("next_review_date", start).lt("next_review_date", endExclusive),
    supabase.from("staff_documents").select(CERTIFICATE_DOC_SELECT).not("expiry_date", "is", null),
    supabase.from("staff_qualifications").select(`id, next_review_date, ${CERTIFICATE_QUAL_SELECT}` as const),
    supabase.from("staff_growth_cycles").select("id, staff_id, title, status, review_date").gte("review_date", start).lt("review_date", endExclusive),
    supabase.from("marketing_settings").select("christmas_closure_start, christmas_reopening_date").eq("id", "default").maybeSingle(),
    getProfilesMap(),
    // Teaching Council records (0140): a person's newest certificate replaces what their notes say.
    loadRegisterRecords(supabase).catch(() => NO_RECORDS),
    // Growth check-ins (0156): the database returns only the ones this login takes part in.
    (supabase.from("growth_checkins" as any) as any)
      .select("id, staff_id, scheduled_on, scheduled_time, status")
      .gte("scheduled_on", start)
      .lt("scheduled_on", endExclusive)
      .in("status", ["proposed", "agreed"])
      .then((r: any) => r, () => ({ data: [] })),
  ]);

  const items: CalendarItem[] = [];
  const staff = (staffRes.data ?? []) as { id: string; full_name: string; status: string; date_of_birth: string | null }[];
  const staffById = new Map(staff.map((s) => [s.id, s]));
  const activeStaff = (id: string) => staffById.get(id)?.status === "active";
  const staffName = (id: string) => staffById.get(id)?.full_name ?? "Former staff member";

  // Combined rooms (0115): one item over its days.
  const roomRowsList = (roomRows ?? []) as Array<{ id: string; name: string }>;
  for (const c of combos) {
    const label = combinedLabel(c, (id) => roomRowsList.find((r) => r.id === id)?.name ?? "Room", roomRowsList.map((r) => r.id));
    items.push({
      key: `combined:${c.id}`,
      category: "rooms_combined",
      title: `Combined: ${label}`,
      startDate: c.start < start ? start : c.start,
      endDate: c.end,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: c.note,
      detail: `Together ${awayDatesLabel(c.start, c.end)}. Counted as one group for ratios and the roll; everyone keeps their own room.`,
      source: "Roster → Room ratios (combined rooms)",
      sourceHref: "/roster/ratios#combined-rooms",
      sourceLinkLabel: "Open combined rooms",
      editable: null,
    });
  }

  // Centre events — the only items created on the Calendar.
  for (const e of events) {
    const category = categoryOfCentreEvent(e.category);
    const isPublic = PUBLIC_SUGGESTION_CATEGORIES.includes(e.category);
    items.push({
      key: `ce:${e.id}`,
      category,
      title: e.title,
      startDate: e.start_date,
      endDate: e.end_date,
      allDay: e.all_day,
      startTime: hhmm(e.start_time),
      endTime: hhmm(e.end_time),
      location: e.location,
      notes: e.notes,
      detail: null,
      source: "Centre event",
      sourceHref: null,
      sourceLinkLabel: null,
      editable: "centre_event",
      centreEvent: e,
      marketingIdeaKey: isPublic && e.start_date >= todayNz ? `centre_event:${e.id}` : null,
    });
  }

  // The Christmas break, as entered in Marketing settings — shown, not copied.
  const settings = settingsRes.data as { christmas_closure_start: string | null; christmas_reopening_date: string | null } | null;
  if (settings?.christmas_closure_start && settings.christmas_reopening_date) {
    const from = addDays(settings.christmas_closure_start, 1);
    const to = addDays(settings.christmas_reopening_date, -1);
    const alreadyAnEvent = events.some((e) => e.category === "closure" && e.start_date <= to && e.end_date >= from);
    if (to >= from && from < endExclusive && to >= start && !alreadyAnEvent) {
      items.push({
        key: `xmas:${from}`,
        category: "closure",
        title: "Christmas break — centre closed",
        startDate: from,
        endDate: to,
        allDay: true,
        startTime: null,
        endTime: null,
        location: null,
        notes: null,
        detail: `Last day open ${shortDate(settings.christmas_closure_start)} · back on ${shortDate(settings.christmas_reopening_date)}`,
        source: "Marketing settings (Christmas break)",
        sourceHref: "/marketing/settings#centre-dates",
        sourceLinkLabel: "Edit in Marketing settings",
        editable: null,
      });
    }
  }

  // NZ public holidays — reference dates, never confirmed closures.
  for (const h of getNzPublicHolidaysInRange(start, endExclusive)) {
    items.push({
      key: `ph:${h.date}`,
      category: "public_holiday",
      title: h.name,
      startDate: h.date,
      endDate: h.date,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: null,
      detail: "Public holiday. Add a centre closure if Beach Kids is closed.",
      source: "NZ public holidays (Auckland Anniversary region, which includes Waihi)",
      sourceHref: null,
      sourceLinkLabel: null,
      editable: null,
    });
  }

  // Staff leave — requested and approved only (same rule as before).
  for (const r of ((leaveRows.data ?? []) as StaffLeaveRow[]).filter((x) => isVisibleLeaveStatus(x.status))) {
    const leave: StaffLeave = {
      id: r.id,
      staff_id: r.staff_id,
      staff_name: staffName(r.staff_id),
      leave_type: r.leave_type,
      start_date: r.start_date,
      end_date: r.end_date,
      start_time: r.start_time,
      end_time: r.end_time,
      notes: r.notes,
      private_notes: r.private_notes,
      paid_hours: r.paid_hours === null || r.paid_hours === undefined ? null : Number(r.paid_hours),
      status: r.status,
      decided_by_name: r.decided_by ? profiles.get(r.decided_by)?.full_name ?? null : null,
      decided_at: r.decided_at,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
    items.push({
      key: `leave:${r.id}`,
      category: "staff_leave",
      title: `${leave.staff_name} — ${isPhLeaveType(r.leave_type) ? `${STAFF_LEAVE_TYPE_LABEL[r.leave_type]}${leave.paid_hours ? ` (${hoursLabel(leave.paid_hours)})` : ""}` : r.leave_type === "unavailable" || r.leave_type === "day_off" ? STAFF_LEAVE_TYPE_LABEL[r.leave_type].toLowerCase() : leaveInWords(r.leave_type).toLowerCase()}`,
      startDate: r.start_date,
      endDate: r.end_date,
      allDay: !r.start_time,
      startTime: hhmm(r.start_time),
      endTime: hhmm(r.end_time),
      location: null,
      notes: r.notes,
      detail: r.status === "requested" ? "Requested — not yet approved" : "Approved",
      source: "Staff leave",
      sourceHref: `/staff/${r.staff_id}`,
      sourceLinkLabel: "Open staff profile",
      editable: "staff_leave",
      leave,
    });
  }

  // Birthdays — active staff and children with a date of birth on file.
  for (const s of staff) {
    if (s.status !== "active" || !s.date_of_birth) continue;
    for (const d of anniversariesIn(s.date_of_birth, start, endExclusive)) {
      items.push({
        key: `bs:${s.id}:${d}`,
        category: "birthday",
        title: `${possessiveName(s.full_name)} birthday`,
        startDate: d,
        endDate: d,
        allDay: true,
        startTime: null,
        endTime: null,
        location: null,
        notes: null,
        detail: "Staff birthday",
        source: "Staff profile (date of birth)",
        sourceHref: `/staff/${s.id}`,
        sourceLinkLabel: "Open staff profile",
        editable: null,
      });
    }
  }
  const children = (childRes.data ?? []) as { id: string; full_name: string; status: string; date_of_birth: string | null; start_date: string | null; leaving_date: string | null }[];
  for (const c of children) {
    if (c.status === "active" && c.date_of_birth) {
      for (const d of anniversariesIn(c.date_of_birth, start, endExclusive)) {
        items.push({
          key: `bc:${c.id}:${d}`,
          category: "birthday",
          title: `${possessiveName(c.full_name)} birthday`,
          startDate: d,
          endDate: d,
          allDay: true,
          startTime: null,
          endTime: null,
          location: null,
          notes: null,
          detail: `Turns ${yearsBetween(c.date_of_birth, d)}`,
          source: "Child profile (date of birth)",
          sourceHref: `/children/${c.id}`,
          sourceLinkLabel: "Open child profile",
          editable: null,
        });
      }
    }
    for (const a of awayRanges.filter((r) => r.childId === c.id && c.status === "active")) {
      items.push({
        key: `away:${a.id}`,
        category: "child_away",
        title: `Away: ${c.full_name}`,
        startDate: a.start < start ? start : a.start,
        endDate: a.end,
        allDay: true,
        startTime: null,
        endTime: null,
        location: null,
        notes: null,
        detail: `Away ${awayDatesLabel(a.start, a.end)}`,
        source: "Child profile (time away)",
        sourceHref: `/children/${c.id}?tab=bookings`,
        sourceLinkLabel: "Open bookings",
        editable: null,
      });
    }
    for (const [field, label] of [["start_date", "First day"], ["leaving_date", "Last day"]] as const) {
      const d = c[field];
      if (!d || d < start || d >= endExclusive) continue;
      items.push({
        key: `cd:${c.id}:${field}`,
        category: "child_dates",
        title: `${label}: ${c.full_name}`,
        startDate: d,
        endDate: d,
        allDay: true,
        startTime: null,
        endTime: null,
        location: null,
        notes: null,
        detail: field === "start_date" ? "Starting at Beach Kids" : "Leaving Beach Kids",
        source: "Child profile",
        sourceHref: `/children/${c.id}`,
        sourceLinkLabel: "Open child profile",
        editable: null,
      });
    }
  }

  // Reviews and renewals.
  for (const p of (policyRes.data ?? []) as { id: string; title: string; status: string; next_review_date: string }[]) {
    if (p.status !== "active") continue;
    items.push({
      key: `pol:${p.id}`,
      category: "review",
      title: `Policy review: ${p.title}`,
      startDate: p.next_review_date,
      endDate: p.next_review_date,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: null,
      detail: p.next_review_date < todayNz ? "Review date has passed" : "Policy due for review",
      source: "Policy",
      sourceHref: `/policies/${p.id}`,
      sourceLinkLabel: "Open policy",
      editable: null,
    });
  }
  const docs = docRes.data ?? [];
  const qualifications = qualRes.data ?? [];
  const { certificates, documentIds } = mergeCertificates(certificateRecords(docs, qualifications), registerRecords);
  for (const { staffId, expiry } of Array.from(certificates.values())) {
    if (!activeStaff(staffId) || expiry < start || expiry >= endExclusive) continue;
    items.push({
      key: `certificate:${staffId}`,
      category: "review",
      title: `Practising certificate expires: ${staffName(staffId)}`,
      startDate: expiry,
      endDate: expiry,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: null,
      detail: "Teaching Council practising certificate",
      source: "Staff qualifications",
      sourceHref: `/staff/${staffId}?tab=qualifications`,
      sourceLinkLabel: "Open qualifications",
      editable: null,
    });
  }
  // Staff documents: only the latest expiry per person and document type,
  // so an old, replaced certificate doesn't show as a renewal.
  const latestDoc = new Map<string, { id: string; staff_id: string; category: string; expiry_date: string }>();
  for (const d of docs) {
    if (!d.expiry_date || documentIds.has(d.id)) continue;
    const k = `${d.staff_id}:${d.category}`;
    const cur = latestDoc.get(k);
    if (!cur || d.expiry_date > cur.expiry_date) latestDoc.set(k, { ...d, expiry_date: d.expiry_date });
  }
  for (const d of Array.from(latestDoc.values())) {
    if (!activeStaff(d.staff_id) || d.expiry_date < start || d.expiry_date >= endExclusive) continue;
    const label = STAFF_DOCUMENT_CATEGORY_LABEL[d.category as keyof typeof STAFF_DOCUMENT_CATEGORY_LABEL] ?? "Document";
    items.push({
      key: `doc:${d.id}`,
      category: "review",
      title: `${label} expires: ${staffName(d.staff_id)}`,
      startDate: d.expiry_date,
      endDate: d.expiry_date,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: null,
      detail: "Staff document expiry",
      source: "Staff documents",
      sourceHref: `/staff/${d.staff_id}?tab=documents`,
      sourceLinkLabel: "Open staff documents",
      editable: null,
    });
  }
  for (const q of qualifications) {
    if (!activeStaff(q.staff_id) || !q.next_review_date || q.next_review_date < start || q.next_review_date >= endExclusive) continue;
    if (certificates.get(q.staff_id)?.expiry === q.next_review_date) continue;
    items.push({
      key: `qual:${q.id}`,
      category: "review",
      title: `Qualification review: ${staffName(q.staff_id)}`,
      startDate: q.next_review_date,
      endDate: q.next_review_date,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: null,
      detail: "Qualification or registration review",
      source: "Staff qualifications",
      sourceHref: `/staff/${q.staff_id}?tab=qualifications`,
      sourceLinkLabel: "Open qualifications",
      editable: null,
    });
  }
  for (const g of (growthRes.data ?? []) as { id: string; staff_id: string; title: string | null; status: string | null; review_date: string }[]) {
    // One review per open cycle. Closed cycles drop off; reopening brings the same item back.
    if (!activeStaff(g.staff_id) || g.status !== "open") continue;
    items.push({
      key: `growth:${g.id}`,
      category: "review",
      title: `Growth cycle review: ${staffName(g.staff_id)}`,
      startDate: g.review_date,
      endDate: g.review_date,
      allDay: true,
      startTime: null,
      endTime: null,
      location: null,
      notes: null,
      detail: g.title ?? "Professional growth cycle",
      source: "Professional growth",
      sourceHref: `/staff/${g.staff_id}?tab=growth`,
      sourceLinkLabel: "Open professional growth",
      editable: null,
    });
  }

  // Only the two people in a check-in see it, with no notes or purpose.
  for (const c of ((checkinRes as any)?.data ?? []) as { id: string; staff_id: string; scheduled_on: string; scheduled_time: string | null; status: string }[]) {
    if (!activeStaff(c.staff_id)) continue;
    items.push({
      key: `growth-checkin:${c.id}`,
      category: "review",
      title: `Growth check-in: ${staffName(c.staff_id)}`,
      startDate: c.scheduled_on,
      endDate: c.scheduled_on,
      allDay: !c.scheduled_time,
      startTime: c.scheduled_time ? c.scheduled_time.slice(0, 5) : null,
      endTime: null,
      location: null,
      notes: null,
      detail: c.status === "proposed" ? "Proposed check-in" : "Check-in",
      source: "Professional growth",
      sourceHref: `/staff/${c.staff_id}?tab=growth`,
      sourceLinkLabel: "Open professional growth",
      editable: null,
    });
  }

  // Internal evaluation (0157): hui, trial reviews and follow-ups, for
  // management only (the database returns nothing to anyone else). Generic
  // titles; moving a date moves the same item.
  for (const it of await getIeCalendar(start, addDays(endExclusive, -1))) {
    const title = it.kind === "korero" ? "Team kōrero: internal evaluation" : it.kind === "trial_review" ? "Trial review: internal evaluation" : "Impact review: internal evaluation";
    items.push({
      key: `ie:${it.key}`,
      category: "review",
      title,
      startDate: it.date,
      endDate: it.date,
      allDay: !it.time,
      startTime: it.time ? String(it.time).slice(0, 5) : null,
      endTime: null,
      location: null,
      notes: null,
      detail: it.kind === "korero" ? "Team discussion" : "Planned review",
      source: "Internal evaluation",
      sourceHref: `/internal-evaluation/${it.evaluationId}?tab=${it.kind === "korero" ? "korero" : "actions"}`,
      sourceLinkLabel: "Open internal evaluation",
      editable: null,
    });
  }

  return items.sort(
    (a, b) =>
      a.startDate.localeCompare(b.startDate) ||
      Number(b.allDay) - Number(a.allDay) ||
      (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
      a.title.localeCompare(b.title)
  );
}

/** Upcoming public-facing centre events (events and closures) for
 * Marketing ideas. Staff-only categories are never returned. */
export async function getPublicCentreEvents(fromNz: string, toNzExclusive: string): Promise<CentreEvent[]> {
  const events = await getCentreEvents(fromNz, toNzExclusive);
  return events.filter((e) => PUBLIC_SUGGESTION_CATEGORIES.includes(e.category) && e.start_date >= fromNz);
}
