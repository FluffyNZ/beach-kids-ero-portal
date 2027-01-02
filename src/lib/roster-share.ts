// The roster as an image for staff (p218): who appears, and what each day
// says. Pure and client-safe, with no database access, so the rules can be
// tested alone.
//
// This is an allowlist. Only a shift's times and room or role, on call times,
// annual leave (AL), statutory holidays taken (STAT) and plain Leave ever leave here. Every
// other kind of absence (sick, unpaid, unavailable) is a plain dash, and pay, notes and paid hours are never read.

import { coverPeriod, floatRoomIdOf, ROLE_LABEL, shiftActivity, shiftRooms, type ShiftActivity, type ShiftRole } from "@/lib/roster-activity";
import { onCallStatus, type OnCall } from "@/lib/on-call";
import { pickDayLeave } from "@/lib/public-holiday-leave";
import { applyOrder } from "@/lib/roster-share-order";
import { addDays } from "@/lib/utils";

export type ShareTone = "mint" | "blue" | "rose" | "butter" | "slate" | "peach" | "sand";

export type ShareEntry =
  | { kind: "shift"; start: string; end: string; label: string; tone: ShareTone; cover: { label: string; start: string; end: string } | null }
  /** Part-day annual leave has times; a whole day has none. */
  | { kind: "AL"; start: string | null; end: string | null }
  | { kind: "STAT" }
  /** Leave recorded without a kind (p222): the word only, never a reason. */
  | { kind: "LEAVE"; start: string | null; end: string | null }
  /** On call (0165): no times means all day. Its note stays in Earlydesk. */
  | { kind: "on_call"; start: string | null; end: string | null }
  /** One room's image only: they're working, but in another room. */
  | { kind: "elsewhere" };

export type SharePerson = {
  /** The staff id: keeps people apart and remembers a name correction. Never drawn. */
  key: string;
  /** Null when their record couldn't be read. */
  fullName: string | null;
  /** The name saved on their profile for the roster (0166), if there is one. */
  rosterName: string | null;
  /** Monday to Friday. An empty day is a dash. */
  days: ShareEntry[][];
};

export type ShareCounts = { rooms: { name: string; tone: ShareTone; days: number[] }[]; total: number[] | null };

export type ShareRoster = {
  weekStartDate: string;
  dates: string[];
  centreName: string;
  /** The one room shown, or null for the whole centre. */
  room: { id: string; name: string } | null;
  status: "draft" | "approved";
  needsReview: boolean;
  notices: { when: string; text: string }[];
  /** Null when they couldn't be read. Never shown as zero. */
  counts: ShareCounts | null;
  people: SharePerson[];
  /** False before migration 0166, when there's nowhere to save a roster name. */
  savesNames: boolean;
  /** For the manager only, never in the image. */
  checks: string[];
};

export type ShareShift = {
  staff_id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  room_id: string | null;
  role?: string | null;
  notes: string | null;
  cover_room_id?: string | null;
  cover_start?: string | null;
  cover_end?: string | null;
};
export type ShareLeave = { staff_id: string; leave_type: string; status: string; start_date: string; end_date: string; start_time: string | null; end_time: string | null };
export type ShareDay = { kind: "open" | "reduced" | "holiday" | "closed"; opens: string | null; closes: string | null; christmas: boolean };

export type ShareInput = {
  weekStartDate: string;
  roomId: string | null;
  centreName: string;
  week: { status: string; needs_review: boolean } | null;
  shifts: ShareShift[];
  leave: ShareLeave[];
  onCall?: OnCall[];
  /** Everyone, former staff included, so an old week keeps its names. */
  staff: { id: string; full_name: string; room_id: string | null; roster_name?: string | null }[];
  rooms: { id: string; name: string; color: string | null }[];
  days: Record<string, ShareDay>;
  /** The roster's own booked counts, in Monday to Friday order. */
  booked: { rooms: { room: { id: string; name: string; color: string | null } | null; days: number[] }[]; total: number[] } | null;
};

const ROOM_TONE: Record<string, ShareTone> = { kelp: "mint", blue: "blue", pink: "rose", orange: "butter" };
const ROLE_TONE: Record<ShiftRole, ShareTone> = { float: "butter", admin: "slate", event: "peach" };
const roomTone = (color: string | null | undefined): ShareTone => ROOM_TONE[color ?? ""] ?? "sand";

/** The leave types that decide a day's code, with the roster's own order of
 * which one wins. Anything else never gets this far. */
const CODED = ["annual", "other", "stat_taken", "ph_worked"];

export const weekDates = (monday: string) => Array.from({ length: 5 }, (_, i) => addDays(monday, i));

const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const part = (date: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-NZ", { ...o, timeZone: "UTC" }).format(utc(date));
/** "Mon 4" */
export const dayHead = (date: string) => `${part(date, { weekday: "short" }).slice(0, 3)} ${utc(date).getUTCDate()}`;
/** "Mon 4 Jan" */
const dayLong = (date: string) => `${dayHead(date)} ${part(date, { month: "short" }).replace(".", "").slice(0, 3)}`;
/** "4–8 January 2027", "30 November – 4 December 2026", "28 December 2026 – 1 January 2027" */
export function weekRange(monday: string): string {
  const end = addDays(monday, 4);
  const month = (d: string) => part(d, { month: "long" });
  const year = (d: string) => d.slice(0, 4);
  const n = (d: string) => utc(d).getUTCDate();
  if (year(monday) !== year(end)) return `${n(monday)} ${month(monday)} ${year(monday)} – ${n(end)} ${month(end)} ${year(end)}`;
  if (month(monday) !== month(end)) return `${n(monday)} ${month(monday)} – ${n(end)} ${month(end)} ${year(end)}`;
  return `${n(monday)}–${n(end)} ${month(end)} ${year(end)}`;
}

const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return { h, text: `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, "0")}`, half: h >= 12 ? "pm" : "am" };
};
/** "8:30–2:30". Hours outside 7am to 6:59pm could be read either way, so those say am or pm. */
export function shareTimes(start: string, end: string): string {
  const a = clock(start), b = clock(end);
  const plain = [a, b].every((t) => t.h >= 7 && t.h < 19);
  return plain ? `${a.text}–${b.text}` : `${a.text}${a.half}–${b.text}${b.half}`;
}

function noticesFor(dates: string[], days: Record<string, ShareDay>): ShareRoster["notices"] {
  const out: { from: string; to: string; text: string }[] = [];
  for (const date of dates) {
    const d = days[date];
    if (!d || d.kind === "open") continue;
    // Plain facts only: a closure's own title can be private.
    const text =
      d.kind === "holiday" ? "Closed for the public holiday"
      : d.kind === "closed" ? (d.christmas ? "Closed for the Christmas break" : "Centre closed")
      : d.opens && d.closes ? `Open ${clock(d.opens).text}${clock(d.opens).half}–${clock(d.closes).text}${clock(d.closes).half}` : "Reduced hours";
    const last = out[out.length - 1];
    if (last && last.text === text && addDays(last.to, 1) === date) last.to = date;
    else out.push({ from: date, to: date, text });
  }
  return out.map((n) => ({ when: n.from === n.to ? dayLong(n.from) : `${dayLong(n.from)} – ${dayLong(n.to)}`, text: n.text }));
}

/** What someone's confirmed leave says on a date: STAT, AL (with times when
 * it's part of the day), Leave the same way, or nothing. A day recorded as a public holiday
 * worked is a working day, even inside annual leave. */
function leaveOn(leave: ShareLeave[], staffId: string, date: string): ShareEntry[] {
  const here = leave.filter((l) => l.staff_id === staffId && l.status === "approved" && CODED.includes(l.leave_type) && date >= l.start_date && date <= l.end_date);
  const winner = pickDayLeave(here)?.leave_type;
  if (winner === "stat_taken") return [{ kind: "STAT" }];
  if (!winner || winner === "ph_worked") return [];
  const code = (l: ShareLeave) => (l.leave_type === "annual" ? "AL" : "LEAVE") as "AL" | "LEAVE";
  const whole = here.filter((l) => !l.start_time || !l.end_time);
  // A whole day of either is the day. Annual leave is the more exact of the two.
  if (whole.length) return [{ kind: whole.some((l) => code(l) === "AL") ? "AL" : "LEAVE", start: null, end: null }];
  return here.map((l) => ({ kind: code(l), start: l.start_time!.slice(0, 5), end: l.end_time!.slice(0, 5) }));
}

/** Everyone with a shift, leave, a statutory holiday or a day on call that week, one
 * row each, in the roster's order. Starts from the records, not from who
 * worked, so a week of leave still appears. */
export function buildShareRoster(input: ShareInput): ShareRoster {
  const dates = weekDates(input.weekStartDate);
  const floatRoomId = floatRoomIdOf(input.rooms.map((r) => ({ id: r.id, name: r.name })));
  const realRooms = shiftRooms(input.rooms);
  const roomById = new Map(input.rooms.map((r) => [r.id, r]));
  const staffById = new Map(input.staff.map((s) => [s.id, s]));
  const room = input.roomId ? roomById.get(input.roomId) ?? null : null;

  const sections = [...realRooms.map((r) => `room:${r.id}`), "float", "admin", "event"];
  const sectionOf = (a: ShiftActivity) => {
    const i = sections.indexOf(a.kind === "room" ? `room:${a.roomId}` : a.kind);
    return i < 0 ? sections.length : i;
  };
  const usualRoom = (id: string) => {
    const r = staffById.get(id)?.room_id ?? null;
    return r && r !== floatRoomId && roomById.has(r) ? r : null;
  };

  const shifts = input.shifts
    .filter((s) => dates.includes(s.shift_date))
    .map((s) => ({ ...s, activity: shiftActivity({ room_id: s.room_id, notes: s.notes, role: s.role }, floatRoomId) }));
  const inScope = (s: (typeof shifts)[number]) =>
    !room || (s.activity.kind === "room" ? s.activity.roomId === room.id : s.activity.kind === "float" && s.cover_room_id === room.id && coverPeriod({ cover_start: s.cover_start ?? null, cover_end: s.cover_end ?? null }) !== null);

  const ids = new Set<string>(shifts.filter(inScope).map((s) => s.staff_id));
  for (const id of Array.from(new Set(input.leave.map((l) => l.staff_id)))) {
    if (room && usualRoom(id) !== room.id) continue;
    if (dates.some((d) => leaveOn(input.leave, id, d).length > 0)) ids.add(id);
  }

  // Left out once they've been called in (their shift is there instead), or if they're away or the centre is closed.
  const onCall = (input.onCall ?? []).filter(
    (o) => dates.includes(o.on_date) && onCallStatus(o, { shifts: input.shifts, leave: input.leave, closed: ["holiday", "closed"].includes(input.days[o.on_date]?.kind ?? "open") }) === "on_call"
  );
  // On call is for the whole centre, so it adds nobody to one room's image.
  if (!room) onCall.forEach((o) => ids.add(o.staff_id));

  const checks: string[] = [];
  const people = Array.from(ids).map((id) => {
    const mine = shifts.filter((s) => s.staff_id === id);
    const fullName = staffById.get(id)?.full_name?.trim() || null;
    const days = dates.map((date) => {
      const today = mine.filter((s) => s.shift_date === date);
      const coded = leaveOn(input.leave, id, date);
      const entries: ShareEntry[] = today.filter(inScope).map((s) => {
        const a = s.activity;
        const r = a.kind === "room" ? roomById.get(a.roomId) : null;
        const c = a.kind === "float" ? coverPeriod({ cover_start: s.cover_start ?? null, cover_end: s.cover_end ?? null }) : null;
        const coverRoom = c && s.cover_room_id ? roomById.get(s.cover_room_id) : null;
        return {
          kind: "shift",
          start: s.start_time.slice(0, 5),
          end: s.end_time.slice(0, 5),
          label: a.kind === "room" ? r?.name ?? "Room" : ROLE_LABEL[a.kind],
          tone: a.kind === "room" ? roomTone(r?.color) : ROLE_TONE[a.kind],
          cover: c && coverRoom ? { label: coverRoom.name, start: c.from, end: c.to } : null,
        };
      });
      if (today.length && coded.some((c) => c.kind === "STAT" || ((c.kind === "AL" || c.kind === "LEAVE") && !c.start)))
        checks.push(`${fullName ?? "Someone"} has a shift and ${coded[0].kind === "STAT" ? "a statutory holiday" : coded[0].kind === "AL" ? "annual leave" : "leave"} on ${dayLong(date)}. Both are shown.`);
      entries.push(...coded);
      onCall.filter((o) => o.staff_id === id && o.on_date === date).forEach((o) => entries.push({ kind: "on_call", start: o.start_time?.slice(0, 5) ?? null, end: o.end_time?.slice(0, 5) ?? null }));
      if (today.some((s) => !inScope(s))) entries.push({ kind: "elsewhere" });
      const at = (e: ShareEntry) => (e.kind === "elsewhere" ? "99" : e.kind === "STAT" ? "" : e.start ?? "");
      return entries.sort((a, b) => at(a).localeCompare(at(b)));
    });
    // The first section of the roster they're listed in, the same as the grid.
    const usual = usualRoom(id);
    const listedIn = mine.map((s) => sectionOf(s.activity));
    if (days.some((d) => d.some((e) => e.kind === "AL" || e.kind === "STAT" || e.kind === "LEAVE"))) listedIn.push(usual ? sections.indexOf(`room:${usual}`) : sections.indexOf("float"));
    return { key: id, fullName, days, rank: Math.min(...listedIn, sections.length + 1) }; // only on call: after everyone else
  });
  people.sort((a, b) => a.rank - b.rank || Number(!a.fullName) - Number(!b.fullName) || (a.fullName ?? "").localeCompare(b.fullName ?? "", "en-NZ") || a.key.localeCompare(b.key));
  if (people.some((p) => !p.fullName)) checks.push("A name couldn't be found for someone on this roster. They're shown as “Staff member”. You can type their name below.");

  let counts: ShareCounts | null = null;
  if (input.booked) {
    const rows = input.booked.rooms.filter((r) => (room ? r.room?.id === room.id : r.room === null || r.room.id === floatRoomId ? r.days.some((n) => n > 0) : true));
    counts = { rooms: rows.map((r) => ({ name: r.room?.name ?? "No room set", tone: roomTone(r.room?.color), days: r.days })), total: room ? null : input.booked.total };
  }

  return {
    weekStartDate: input.weekStartDate,
    dates,
    centreName: input.centreName,
    room: room ? { id: room.id, name: room.name } : null,
    status: input.week?.status === "approved" ? "approved" : "draft",
    needsReview: input.week?.status === "approved" && Boolean(input.week.needs_review),
    notices: noticesFor(dates, input.days),
    counts,
    people: people.map(({ key, fullName, days }) => ({ key, fullName, rosterName: staffById.get(key)?.roster_name?.trim() || null, days })),
    savesNames: input.staff.some((s) => "roster_name" in s),
    checks,
  };
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** The name on each row: what the manager typed, then the roster name saved
 * on their profile, otherwise a first name and last initial: "Jules L".
 * Two people who'd still look the same get full names, then numbers, so
 * every row can be told apart. */
type Named = Pick<SharePerson, "key" | "fullName"> & { rosterName?: string | null };
export function shareNames(people: Named[], corrections: Record<string, string> = {}): Record<string, string> {
  const words = (p: { fullName: string | null }) => (p.fullName ?? "").trim().split(/\s+/).filter(Boolean);
  const fixed = (p: { key: string }) => corrections[p.key]?.trim() || null;
  const forms = [
    (p: Named) => { const w = words(p); return p.rosterName?.trim() || (w.length > 1 ? `${w[0]} ${Array.from(w[w.length - 1])[0].toLocaleUpperCase("en-NZ")}` : w[0] ?? "Staff member"); },
    (p: Named) => words(p).join(" ") || "Staff member",
  ];
  const step = new Map(people.map((p) => [p.key, 0]));
  const name = (p: Named) => fixed(p) ?? forms[step.get(p.key)!](p);
  const same = (x: string) => x.toLocaleLowerCase("en-NZ");
  for (let i = 1; i < forms.length; i++) {
    const seen = new Map<string, number>();
    people.forEach((p) => seen.set(same(name(p)), (seen.get(same(name(p))) ?? 0) + 1));
    people.filter((p) => !fixed(p) && seen.get(same(name(p)))! > 1).forEach((p) => step.set(p.key, i));
  }
  const out: Record<string, string> = {};
  const total = new Map<string, number>(), used = new Map<string, number>();
  people.forEach((p) => total.set(same(name(p)), (total.get(same(name(p))) ?? 0) + 1));
  for (const p of people) {
    const n = name(p), k = same(n);
    used.set(k, (used.get(k) ?? 0) + 1);
    out[p.key] = total.get(k)! > 1 ? `${n} ${used.get(k)}` : n;
  }
  return out;
}

// ---------------------------------------------------------------------------
// What is drawn
// ---------------------------------------------------------------------------

/** Everything the image holds, and nothing else: no ids, no full records. */
export type RosterSheet = {
  centre: string;
  range: string;
  roomOnly: string | null;
  status: "Draft" | "Approved";
  needsReview: boolean;
  notices: { when: string; text: string }[];
  heads: string[];
  counts: ShareCounts | null;
  rows: { name: string; days: ShareEntry[][] }[];
};

/** `order` is the manager's own order for the week, as staff ids. Names are
 * settled first, so moving someone never changes what anyone is called. */
export function rosterSheet(r: ShareRoster, o: { showCounts: boolean; corrections?: Record<string, string>; order?: readonly string[] | null }): RosterSheet {
  const names = shareNames(r.people, o.corrections);
  return {
    centre: r.centreName,
    range: weekRange(r.weekStartDate),
    roomOnly: r.room?.name ?? null,
    status: r.status === "approved" ? "Approved" : "Draft",
    needsReview: r.needsReview,
    notices: r.notices,
    heads: r.dates.map(dayHead),
    counts: o.showCounts ? r.counts : null,
    rows: applyOrder(r.people, o.order ?? null).map((p) => ({ name: names[p.key], days: p.days })),
  };
}

/** One day in words, for people using a screen reader. */
export function entryText(e: ShareEntry): string {
  if (e.kind === "STAT") return "Statutory holiday";
  if (e.kind === "elsewhere") return "In another room";
  if (e.kind === "on_call") return `On call, ${e.start && e.end ? shareTimes(e.start, e.end) : "all day"}`;
  if (e.kind === "AL" || e.kind === "LEAVE") {
    const what = e.kind === "AL" ? "Annual leave" : "Leave";
    return e.start && e.end ? `${what} ${shareTimes(e.start, e.end)}` : what;
  }
  return `${shareTimes(e.start, e.end)} ${e.label}${e.cover ? `, covering ${e.cover.label} ${shareTimes(e.cover.start, e.cover.end)}` : ""}`;
}

/** "Beach-Kids-Waihi-Weekly-Roster-2027-01-04-Draft.jpg" */
export function shareFileName(r: Pick<ShareRoster, "centreName" | "weekStartDate" | "status" | "needsReview" | "room">): string {
  const clean = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return [clean(r.centreName) || "Centre", "Weekly-Roster", r.weekStartDate, r.room ? clean(r.room.name) : null, r.status === "approved" ? "Approved" : "Draft", r.needsReview ? "Needs-Review" : null].filter(Boolean).join("-") + ".jpg";
}
