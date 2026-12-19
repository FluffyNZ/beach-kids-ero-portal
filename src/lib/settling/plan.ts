// Settling-in Plans (0146): the pure rules both the child's profile and the
// welcome email use, so they always agree. No database, no dates from the
// clock (today is passed in). Settling visits are kept apart from bookings,
// attendance, fees and 20 Hours ECE: nothing here reads or changes those,
// it only compares dates with them to point out clashes.

export const VISIT_STATUSES = ["planned", "confirmed", "attended", "cancelled", "did_not_attend", "rescheduled"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const STATUS_LABEL: Record<VisitStatus, string> = {
  planned: "Planned", confirmed: "Confirmed", attended: "Attended", cancelled: "Cancelled", did_not_attend: "Did not attend", rescheduled: "Rescheduled",
};
/** Visits that are still going ahead (they show to the family and on the plan). */
export const ACTIVE: VisitStatus[] = ["planned", "confirmed"];

export const DURATIONS = [
  { value: "none", label: "No settling visits" },
  { value: "1", label: "1 week" },
  { value: "2", label: "2 weeks" },
  { value: "3", label: "3 weeks" },
  { value: "4", label: "4 weeks" },
  { value: "custom", label: "Custom" },
] as const;
export type Duration = (typeof DURATIONS)[number]["value"];

export const QUICK_NOTES = ["Parent staying", "Short drop-off", "Staying for morning tea", "Staying for lunch", "Trial sleep", "Staying for afternoon tea", "Bring a lunchbox"];

export type SettlingVisit = {
  /** Null until saved. */
  id: string | null;
  date: string;
  start: string | null;
  end: string | null;
  status: VisitStatus;
  /** Shown to the family. */
  parentNote: string;
  /** For teachers only. Never in an email. */
  teacherNote: string;
  rescheduledFrom: string | null;
};

export type SettlingPlan = {
  childId: string;
  /** Null when nothing has been saved yet. */
  version: number | null;
  free: boolean;
  duration: Duration;
  firstVisit: string | null;
  internalNote: string;
  visits: SettlingVisit[];
  /** What the family's welcome showed when it was sent. */
  sent: { fingerprint: string; at: string } | null;
};

export const emptyPlan = (childId: string): SettlingPlan => ({ childId, version: null, free: true, duration: "custom", firstVisit: null, internalNote: "", visits: [], sent: null });

// ---------------------------------------------------------------------------
// Dates (UTC arithmetic on plain YYYY-MM-DD: no time zones involved)
// ---------------------------------------------------------------------------
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const toUtc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => fromUtc(toUtc(iso) + n * DAY_MS);
/** 0 = Monday … 6 = Sunday. */
export const weekday = (iso: string) => (new Date(toUtc(iso)).getUTCDay() + 6) % 7;
export const mondayOf = (iso: string) => addDays(iso, -weekday(iso));
const WEEKDAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SHORT_DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dayName = (iso: string) => WEEKDAY[weekday(iso)];
export const shortDayName = (iso: string) => SHORT_DAY[weekday(iso)];
/** "Monday 11 January" (with the year when asked). */
export const longDay = (iso: string, withYear = false) => `${dayName(iso)} ${Number(iso.slice(8, 10))} ${MONTH[Number(iso.slice(5, 7)) - 1]}${withYear ? ` ${iso.slice(0, 4)}` : ""}`;
export const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTH[Number(iso.slice(5, 7)) - 1].slice(0, 3)}`;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const timeOk = (t: string | null | undefined) => !t || TIME.test(t);
/** "9am to 11:30am". */
export function clockWords(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}
export const timesWords = (start: string | null, end: string | null) => (start && end ? `${clockWords(start)} to ${clockWords(end)}` : start ? `From ${clockWords(start)}` : end ? `Until ${clockWords(end)}` : "");

// ---------------------------------------------------------------------------
// Building and changing a plan
// ---------------------------------------------------------------------------
export const isActive = (v: SettlingVisit) => ACTIVE.includes(v.status);
const blank = (date: string, start: string | null = null, end: string | null = null, parentNote = ""): SettlingVisit => ({ id: null, date, start, end, status: "planned", parentNote, teacherNote: "", rescheduledFrom: null });

/** The Mondays the plan covers: from the first visit's week, for the chosen number of weeks, plus any week a visit is in. */
export function planWeeks(plan: Pick<SettlingPlan, "duration" | "firstVisit" | "visits">, extraWeeks = 0): string[] {
  const set = new Set<string>();
  const n = plan.duration === "none" ? 0 : plan.duration === "custom" ? 0 : Number(plan.duration);
  if (plan.firstVisit && ISO.test(plan.firstVisit)) for (let i = 0; i < n + extraWeeks; i++) set.add(addDays(mondayOf(plan.firstVisit), i * 7));
  for (const v of plan.visits) if (v.status !== "rescheduled" && v.status !== "cancelled") set.add(mondayOf(v.date));
  return Array.from(set).sort();
}

/** Ticks or unticks a day: ticking adds a planned visit (or brings back one that was taken out); unticking takes it out. */
export function toggleDay(visits: SettlingVisit[], date: string, on: boolean, defaults?: { start: string | null; end: string | null }): SettlingVisit[] {
  const has = visits.find((v) => v.date === date && isActive(v));
  if (on && !has) return [...visits, blank(date, defaults?.start ?? null, defaults?.end ?? null)].sort(byDate);
  if (!on && has) return visits.filter((v) => v !== has);
  return visits;
}
export const byDate = (a: SettlingVisit, b: SettlingVisit) => a.date.localeCompare(b.date) || (a.start ?? "").localeCompare(b.start ?? "");

/** Copies one week's visits (days, times, family notes) into the next week, replacing what's planned there. */
export function copyWeek(visits: SettlingVisit[], fromMonday: string): SettlingVisit[] {
  const to = addDays(fromMonday, 7);
  const src = visits.filter((v) => isActive(v) && mondayOf(v.date) === fromMonday);
  const kept = visits.filter((v) => !(mondayOf(v.date) === to && v.status === "planned"));
  const taken = new Set(kept.filter((v) => isActive(v) && mondayOf(v.date) === to).map((v) => v.date));
  const added = src.map((v) => blank(addDays(v.date, 7), v.start, v.end, v.parentNote)).filter((v) => !taken.has(v.date));
  return [...kept, ...added].sort(byDate);
}

/** Sets the same times on the chosen days (only visits still going ahead). */
export function applyTimes(visits: SettlingVisit[], dates: string[], start: string | null, end: string | null): SettlingVisit[] {
  const set = new Set(dates);
  return visits.map((v) => (set.has(v.date) && isActive(v) ? { ...v, start, end } : v));
}

/** Moves a visit to another day: the old one is kept as rescheduled, the new one points back to it. */
export function reschedule(visits: SettlingVisit[], from: SettlingVisit, toDate: string, start?: string | null, end?: string | null): SettlingVisit[] {
  const moved: SettlingVisit = { ...blank(toDate, start ?? from.start, end ?? from.end, from.parentNote), teacherNote: from.teacherNote, rescheduledFrom: from.id };
  if (!from.id) return [...visits.filter((v) => v !== from), { ...moved, rescheduledFrom: null }].sort(byDate);
  return [...visits.map((v) => (v === from ? { ...v, status: "rescheduled" as VisitStatus } : v)), moved].sort(byDate);
}

// ---------------------------------------------------------------------------
// Checks: things to look at, never changes
// ---------------------------------------------------------------------------
export type Closure = { start: string; end: string; title: string; allDay: boolean; startTime: string | null; endTime: string | null; category: "closure" | "reduced_hours" };
export type CentreHours = { opens: string | null; closes: string | null; byDay: Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri", { opens: string; closes: string }>> };
export type PlanContext = {
  today: string;
  /** The official start of regular attendance (never changed here). */
  startDate: string | null;
  /** Weekdays with a regular booking, 0 = Monday. */
  bookedWeekdays: number[];
  closures: Closure[];
  hours: CentreHours;
};
export type PlanFlag = { date: string | null; text: string; serious: boolean };

const WD = ["mon", "tue", "wed", "thu", "fri"] as const;
function hoursOn(date: string, ctx: PlanContext): { opens: string; closes: string } | null {
  const wd = weekday(date);
  if (wd > 4) return null;
  const by = ctx.hours.byDay[WD[wd]];
  if (by) return by;
  return ctx.hours.opens && ctx.hours.closes ? { opens: ctx.hours.opens, closes: ctx.hours.closes } : null;
}

export function planFlags(plan: Pick<SettlingPlan, "visits" | "free">, ctx: PlanContext): PlanFlag[] {
  const out: PlanFlag[] = [];
  const active = plan.visits.filter(isActive).sort(byDate);
  for (const v of active) {
    const d = longDay(v.date, v.date.slice(0, 4) !== ctx.today.slice(0, 4));
    if (v.date < ctx.today && v.status === "planned") out.push({ date: v.date, text: `${d} has passed. Mark how it went, or take it out.`, serious: false });
    if (weekday(v.date) > 4) out.push({ date: v.date, text: `${d} is a weekend.`, serious: true });
    const closed = ctx.closures.find((c) => c.category === "closure" && c.start <= v.date && c.end >= v.date && (c.allDay || !c.startTime));
    if (closed) out.push({ date: v.date, text: `${d}: the centre is closed (${closed.title}).`, serious: true });
    const reduced = ctx.closures.find((c) => c.start <= v.date && c.end >= v.date && !closed && (c.category === "reduced_hours" || !c.allDay) && c.startTime && c.endTime);
    const open = reduced ? { opens: reduced.startTime!.slice(0, 5), closes: reduced.endTime!.slice(0, 5) } : hoursOn(v.date, ctx);
    if (open && ((v.start && v.start < open.opens) || (v.end && v.end > open.closes)))
      out.push({ date: v.date, text: `${d}: ${timesWords(v.start, v.end)} is outside ${reduced ? `the reduced hours${reduced.title ? ` for ${reduced.title}` : ""}` : "opening hours"} (${timesWords(open.opens, open.closes)}).`, serious: true });
    if (!v.start || !v.end) out.push({ date: v.date, text: `${d} has no ${!v.start && !v.end ? "times" : !v.start ? "start time" : "finish time"} yet.`, serious: false });
    if (ctx.startDate && v.date >= ctx.startDate && ctx.bookedWeekdays.includes(weekday(v.date)))
      out.push({ date: v.date, text: `${d} is on or after the regular start date and is already a booked day. Check it isn't the same session twice.`, serious: true });
  }
  if (!active.length && plan.visits.length) out.push({ date: null, text: "Every visit is cancelled or moved.", serious: false });
  return out;
}

// ---------------------------------------------------------------------------
// For the family
// ---------------------------------------------------------------------------
/** Visits still going ahead, from today on, in order. */
export const familyVisits = (visits: SettlingVisit[], today: string) => visits.filter((v) => isActive(v) && v.date >= today).sort(byDate);

export type FamilyWeek = { label: string; visits: Array<{ date: string; times: string; note?: string }> };
/** Grouped by week for the email: "Week 1 · from Monday 11 January". */
export function familyWeeks(visits: SettlingVisit[], today: string): FamilyWeek[] {
  const list = familyVisits(visits, today);
  const mondays = Array.from(new Set(list.map((v) => mondayOf(v.date)))).sort();
  const many = mondays.length > 1;
  return mondays.map((m, i) => ({
    label: many ? `Week ${i + 1} · from ${longDay(m)}` : "",
    visits: list.filter((v) => mondayOf(v.date) === m).map((v) => ({ date: longDay(v.date), times: timesWords(v.start, v.end), ...(v.parentNote.trim() ? { note: v.parentNote.trim() } : {}) })),
  }));
}

/** What the family was shown, for "changed since it was sent". Teacher notes don't count. */
// Every visit that was or still is happening, whatever today's date: a visit simply passing, or being
// marked attended, isn't a change the family needs to hear about. Cancelling, moving or retiming one is.
export function visitsFingerprint(visits: SettlingVisit[], free: boolean): string {
  const kept = visits.filter((v) => v.status !== "cancelled" && v.status !== "rescheduled").sort(byDate);
  const s = JSON.stringify([free, kept.map((v) => [v.date, v.start, v.end, v.parentNote.trim()])]);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `v1:${s.length}:${h.toString(36)}`;
}

/** Turns the stored rows into plan visits. */
export function rowToVisit(r: { id: string; visit_date: string; start_time: string | null; end_time: string | null; status: string; parent_note: string | null; teacher_note: string | null; rescheduled_from: string | null }): SettlingVisit {
  return {
    id: r.id, date: String(r.visit_date).slice(0, 10), start: r.start_time ? String(r.start_time).slice(0, 5) : null, end: r.end_time ? String(r.end_time).slice(0, 5) : null,
    status: (VISIT_STATUSES as readonly string[]).includes(r.status) ? (r.status as VisitStatus) : "planned",
    parentNote: r.parent_note ?? "", teacherNote: r.teacher_note ?? "", rescheduledFrom: r.rescheduled_from ?? null,
  };
}

/** A plan's visits in the order the database function wants them, with anything wrong spelled out. */
export function planProblems(visits: SettlingVisit[]): string[] {
  const out: string[] = [];
  const seen = new Map<string, number>();
  for (const v of visits) {
    if (!ISO.test(v.date)) out.push("A visit has no date.");
    if (!timeOk(v.start) || !timeOk(v.end)) out.push(`${longDay(v.date)}: times need to be like 09:30.`);
    if (v.start && v.end && v.end <= v.start) out.push(`${longDay(v.date)}: the finish time is before the start time.`);
    if (v.parentNote.length > 300) out.push(`${longDay(v.date)}: the note for the family is too long (300 characters at most).`);
    if (v.teacherNote.length > 500) out.push(`${longDay(v.date)}: the teacher note is too long (500 characters at most).`);
    if (isActive(v) || v.status === "attended" || v.status === "did_not_attend") seen.set(v.date, (seen.get(v.date) ?? 0) + 1);
  }
  for (const [d, n] of Array.from(seen.entries())) if (n > 1) out.push(`${longDay(d)} has two visits. A child can have one visit a day.`);
  if (visits.length > 150) out.push("That's more than 150 visits.");
  return Array.from(new Set(out));
}
