// First aid bookings (0152): the shape of a booking, how it's written in
// words, the staff email's personalised values and the calendar file.
// Pure and client-safe: the booking page's live preview, the server actions
// and the "Add to calendar" download all use these, so they always agree.

export const FIRST_AID_TEMPLATE_KEY = "first_aid_booking";
export const DEFAULT_PROVIDER = "MediTrain";

export type CourseType = "recertification" | "full";
export const COURSE_LABEL: Record<CourseType, string> = { recertification: "Recertification", full: "Full course" };

export type FirstAidBookingInput = {
  provider: string;
  course: CourseType;
  date: string; // YYYY-MM-DD (NZ calendar date)
  start: string; // HH:MM
  end: string; // HH:MM
  venue: string;
  note: string;
  /** One or two active staff ids; the first is the person the booking was started from. */
  staffIds: string[];
};

export type StaffOption = { id: string; name: string; firstName: string; email: string | null };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** What's wrong with a booking before it can be saved (null = nothing). */
export function bookingProblem(b: FirstAidBookingInput): string | null {
  if (!b.provider.trim()) return "Add the provider.";
  if (b.provider.trim().length > 80) return "Shorten the provider's name.";
  if (b.course !== "recertification" && b.course !== "full") return "Choose the course type.";
  if (!ISO.test(b.date) || Number.isNaN(Date.parse(`${b.date}T00:00:00Z`))) return "Choose the course date.";
  if (!HM.test(b.start)) return "Add the start time.";
  if (!HM.test(b.end)) return "Add the finish time.";
  if (b.end <= b.start) return "The finish time needs to be after the start time.";
  if (!b.venue.trim()) return "Add the venue.";
  if (b.venue.trim().length > 160) return "Shorten the venue.";
  if (b.note.trim().length > 1000) return "Keep the note under 1,000 characters.";
  const ids = b.staffIds.filter(Boolean);
  if (ids.length < 1) return "Choose who's attending.";
  if (ids.length > 2) return "A booking is for one or two people.";
  if (new Set(ids).size !== ids.length) return "Choose a different colleague: they're already on this booking.";
  return null;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Wednesday, 27 January 2027". */
export function longDate(iso: string): string {
  if (!ISO.test(iso)) return "";
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "9:00 am", "1:00 pm", "12:30 pm". */
export function clockTime(hm: string): string {
  const m = HM.exec(hm);
  if (!m) return "";
  const h = Number(hm.slice(0, 2));
  const min = hm.slice(3, 5);
  return `${h % 12 === 0 ? 12 : h % 12}:${min} ${h < 12 ? "am" : "pm"}`;
}

/** "9:00 am – 1:00 pm". */
export const timeRange = (start: string, end: string) => `${clockTime(start)} – ${clockTime(end)}`;

/** "MB" for Michelle Baker. */
export function initials(name: string): string {
  const parts = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export const firstNameOf = (name: string) => name.replace(/\(.*?\)/g, "").trim().split(/\s+/)[0] ?? "";

/** "Michelle Baker and Samantha Brown". */
export const namesAnd = (names: string[]) => (names.length <= 1 ? names[0] ?? "" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** "first aid recertification" / "first aid course" (as written in a sentence). */
export function courseInSentence(course: CourseType): string {
  return course === "recertification" ? "first aid recertification" : "first aid course";
}

export function subjectFor(provider: string, course: CourseType): string {
  return `Your ${provider.trim() || DEFAULT_PROVIDER} ${courseInSentence(course)}`;
}

export function previewFor(b: Pick<FirstAidBookingInput, "date" | "start" | "end">): string {
  return `${longDate(b.date)}, ${timeRange(b.start, b.end)}.`;
}

/** The {{fields}} for one attendee's copy. `colleague` is the other person on the booking (or null). */
export function emailValues(input: {
  booking: Pick<FirstAidBookingInput, "provider" | "course" | "date" | "start" | "end" | "venue">;
  person: { name: string };
  colleague: { name: string } | null;
  calendarUrl: string;
  sender: Record<string, string | null | undefined>;
}): Record<string, string> {
  const b = input.booking;
  return {
    preferred_name: firstNameOf(input.person.name),
    provider: b.provider.trim(),
    course_label: COURSE_LABEL[b.course],
    course_sentence: courseInSentence(b.course),
    course_date: longDate(b.date),
    course_time: timeRange(b.start, b.end),
    venue: b.venue.trim(),
    attending_label: input.colleague ? "Attending with" : "Attending",
    attending_value: input.colleague ? input.colleague.name.replace(/\s*\(.*?\)\s*/g, " ").trim() : "On your own",
    calendar_url: input.calendarUrl,
    sender_name: String(input.sender.sender_name ?? ""),
    sender_role: String(input.sender.sender_role ?? ""),
    centre_name: String(input.sender.centre_name ?? ""),
  };
}

// ---------------------------------------------------------------------------
// The calendar file (.ics). Times are written in Pacific/Auckland with the
// zone's own daylight saving rules, so Apple Calendar, Google Calendar and
// Outlook all show the right local time in either season. No names, notes,
// organiser or guests: it's a reminder for one person's own calendar.
// ---------------------------------------------------------------------------

export type CalendarBooking = { id: string; version: number; provider: string; course: CourseType; date: string; start: string; end: string; venue: string; updatedAt: string };

const NZ_TIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Pacific/Auckland",
  "X-LIC-LOCATION:Pacific/Auckland",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+1200",
  "TZOFFSETTO:+1300",
  "TZNAME:NZDT",
  "DTSTART:19700927T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=9;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+1300",
  "TZOFFSETTO:+1200",
  "TZNAME:NZST",
  "DTSTART:19700405T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

/** Escapes a text value for iCalendar (RFC 5545 §3.3.11). */
function icsText(s: string): string {
  return s.replace(/[\r\n]+/g, " ").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,");
}
/** Folds long lines at 75 octets (RFC 5545 §3.1). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}
const stamp = (iso: string) => {
  const d = new Date(iso);
  const t = Number.isNaN(d.getTime()) ? new Date(0) : d;
  return t.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
};
const local = (date: string, hm: string) => `${date.replace(/-/g, "")}T${hm.replace(":", "")}00`;

export function calendarFile(b: CalendarBooking): string {
  const title = `First aid ${b.course === "recertification" ? "recertification" : "course"} (${b.provider})`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Earlydesk//First aid booking//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...NZ_TIMEZONE,
    "BEGIN:VEVENT",
    `UID:first-aid-${b.id}@earlydesk.nz`,
    `SEQUENCE:${Math.max(0, b.version - 1)}`,
    `DTSTAMP:${stamp(b.updatedAt)}`,
    `DTSTART;TZID=Pacific/Auckland:${local(b.date, b.start)}`,
    `DTEND;TZID=Pacific/Auckland:${local(b.date, b.end)}`,
    `SUMMARY:${icsText(title)}`,
    `LOCATION:${icsText(b.venue)}`,
    `DESCRIPTION:${icsText(`First aid training with ${b.provider}: ${COURSE_LABEL[b.course].toLowerCase()}.`)}`,
    "TRANSP:OPAQUE",
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** The UTC instant of a Pacific/Auckland wall-clock time (for tests and checks). */
export function nzInstant(date: string, hm: string): Date {
  // Try both offsets; the one that formats back to the same wall clock wins.
  for (const off of [13, 12]) {
    const d = new Date(`${date}T${hm}:00Z`);
    d.setUTCHours(d.getUTCHours() - off);
    const back = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
    const g = (t: string) => back.find((p) => p.type === t)?.value ?? "";
    if (`${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}` === `${date}T${hm}`) return d;
  }
  return new Date(`${date}T${hm}:00Z`);
}
