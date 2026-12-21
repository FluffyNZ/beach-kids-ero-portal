import "server-only";
// First aid bookings (0152), read as the signed-in person: the database only
// returns bookings, attendees and email links to management logins, so a
// kaiako login (or a mistake here) gets nothing.

import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { COURSE_LABEL, namesAnd, type CourseType, type StaffOption } from "@/lib/first-aid/booking";
import type { CalendarItem } from "@/lib/calendar/types";

export type FirstAidBooking = {
  id: string;
  version: number;
  status: "active" | "cancelled";
  provider: string;
  course: CourseType;
  date: string;
  start: string;
  end: string;
  venue: string;
  note: string;
  /** Active attendees, in the order they were added. */
  attendees: Array<{ staffId: string; name: string; email: string | null }>;
};

export type FirstAidEmail = {
  emailId: string;
  staffId: string;
  bookingVersion: number;
  status: string;
  subject: string;
  previewText: string;
  design: unknown;
  recipientEmail: string;
  sentAt: string | null;
  errorMessage: string | null;
};

type Db = ReturnType<typeof createClient>;
const notReady = (m: string | undefined) => /first_aid_booking|does not exist|schema cache/i.test(m ?? "");
const hm = (t: string | null) => String(t ?? "").slice(0, 5);

/** Whether 0152 is in (and the person may see bookings). */
export async function firstAidState(): Promise<"ready" | "needs_update" | "hidden"> {
  if (!(await isManagementLogin())) return "hidden";
  const { error } = await (createClient() as any).from("first_aid_bookings").select("id").limit(1);
  if (error) return notReady(error.message) ? "needs_update" : "hidden";
  return "ready";
}

/** Active staff, for "Staff member" and "Attending with". */
export async function firstAidStaffOptions(db: Db = createClient()): Promise<StaffOption[]> {
  const { data } = await (db as any).from("staff").select("id, full_name, email, status").eq("status", "active").order("full_name");
  return ((data ?? []) as any[]).map((s) => ({ id: s.id, name: String(s.full_name ?? "").trim(), firstName: String(s.full_name ?? "").trim().split(/\s+/)[0] ?? "", email: s.email ?? null }));
}

function toBooking(b: any, attendees: any[], staff: Map<string, any>): FirstAidBooking {
  return {
    id: b.id,
    version: b.version,
    status: b.status,
    provider: b.provider,
    course: b.course_type,
    date: String(b.course_date).slice(0, 10),
    start: hm(b.start_time),
    end: hm(b.end_time),
    venue: b.venue,
    note: b.note ?? "",
    attendees: attendees
      .filter((a) => a.booking_id === b.id && !a.removed_at)
      .sort((x, y) => String(x.added_at).localeCompare(String(y.added_at)))
      .map((a) => ({ staffId: a.staff_id, name: String(staff.get(a.staff_id)?.full_name ?? "A staff member").trim(), email: staff.get(a.staff_id)?.email ?? null })),
  };
}

async function load(db: Db, filter: (q: any) => any): Promise<FirstAidBooking[]> {
  const { data: bookings, error } = await filter((db as any).from("first_aid_bookings").select("*"));
  if (error || !bookings?.length) return [];
  const ids = (bookings as any[]).map((b) => b.id);
  const { data: attendees } = await (db as any).from("first_aid_booking_attendees").select("booking_id, staff_id, added_at, removed_at").in("booking_id", ids);
  const staffIds = Array.from(new Set(((attendees ?? []) as any[]).map((a) => a.staff_id)));
  const { data: staff } = staffIds.length ? await (db as any).from("staff").select("id, full_name, email").in("id", staffIds) : { data: [] };
  const byId = new Map(((staff ?? []) as any[]).map((s) => [s.id, s]));
  return (bookings as any[]).map((b) => toBooking(b, (attendees ?? []) as any[], byId));
}

export async function getFirstAidBooking(id: string, db: Db = createClient()): Promise<FirstAidBooking | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await load(db, (q) => q.eq("id", id)))[0] ?? null;
}

/** A staff member's active bookings from today on (for their First aid card). */
export async function getStaffFirstAidBookings(staffId: string, today: string, db: Db = createClient()): Promise<FirstAidBooking[]> {
  const { data: links } = await (db as any).from("first_aid_booking_attendees").select("booking_id").eq("staff_id", staffId).is("removed_at", null);
  const ids = ((links ?? []) as any[]).map((l) => l.booking_id);
  if (!ids.length) return [];
  return (await load(db, (q) => q.in("id", ids).eq("status", "active").gte("course_date", today).order("course_date"))).filter((b) => b.attendees.some((a) => a.staffId === staffId));
}

/** One read-only Calendar item per active booking (managers and admins only). */
export async function getFirstAidCalendarItems(from: string, toInclusive: string): Promise<CalendarItem[]> {
  if (!(await isManagementLogin())) return [];
  const bookings = await load(createClient(), (q) => q.eq("status", "active").gte("course_date", from).lte("course_date", toInclusive));
  return bookings.map(firstAidCalendarItem);
}

export function firstAidCalendarItem(b: FirstAidBooking): CalendarItem {
  const names = b.attendees.map((a) => a.name);
  return {
    key: `first-aid:${b.id}`,
    category: "staff_training",
    title: `First aid ${b.course === "recertification" ? "recertification" : "course"}`,
    startDate: b.date,
    endDate: b.date,
    allDay: false,
    startTime: b.start,
    endTime: b.end,
    location: b.venue,
    notes: null,
    detail: [b.provider, COURSE_LABEL[b.course], namesAnd(names)].filter(Boolean).join(" · "),
    source: "First aid booking",
    sourceHref: `/staff/first-aid/${b.id}`,
    sourceLinkLabel: "Open booking",
    editable: null,
    marketingIdeaKey: null,
  };
}

/** The email drafts and sent emails prepared for a booking. */
export async function getFirstAidEmails(bookingId: string, db: Db = createClient()): Promise<FirstAidEmail[]> {
  const { data: links } = await (db as any).from("first_aid_booking_emails").select("email_id, staff_id, booking_version, created_at").eq("booking_id", bookingId);
  const ids = ((links ?? []) as any[]).map((l) => l.email_id);
  if (!ids.length) return [];
  const { data: rows } = await (db as any).from("email_messages").select("id, status, subject, preview_text, design, recipient_email, sent_at, error_message").in("id", ids);
  const byId = new Map(((rows ?? []) as any[]).map((r) => [r.id, r]));
  return ((links ?? []) as any[])
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .filter((l) => byId.has(l.email_id))
    .map((l) => {
      const r = byId.get(l.email_id);
      return {
        emailId: l.email_id, staffId: l.staff_id, bookingVersion: l.booking_version, status: r.status, subject: r.subject, previewText: r.preview_text ?? "",
        design: r.design, recipientEmail: r.recipient_email, sentAt: r.sent_at ?? null, errorMessage: r.error_message ?? null,
      };
    });
}

/** Each active attendee's private calendar link token (management only; never sent to the browser). */
export async function attendeeTokens(bookingId: string, db: Db = createClient()): Promise<Map<string, string>> {
  const { data } = await (db as any).from("first_aid_booking_attendees").select("staff_id, calendar_token").eq("booking_id", bookingId).is("removed_at", null);
  return new Map(((data ?? []) as any[]).map((a) => [a.staff_id, a.calendar_token]));
}

export const firstAidNotReady = notReady;
