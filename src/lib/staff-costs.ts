// Roster → Staff costs: an ESTIMATE of base wages for the roster on screen,
// for planning. Pure and client-safe (the shift editor previews changes
// with it). Smartly calculates the final pay; nothing here goes to it.
//
// Where the figures come from:
// - Paid hours: the same per-day rules as Hours & pay (lib/payroll-week's
//   payDay): each person's shifts that day together, less ONE 30-minute
//   unpaid break when the day is over 5 hours; leave at the hours Hours &
//   pay uses (recorded hours, or their usual hours that day).
// - Rate: the hourly pay rate on their staff profile (Staff → Employment →
//   Pay rate), the agreed rate — never a pay parity step minimum. Earlydesk
//   keeps no rate history, so every date uses the current rate and the
//   estimate says so.
// - Money: exact minutes and whole cents. Each payable amount (one person's
//   shifts on one day, or one kind of leave on one day) is paid minutes ×
//   hourly rate ÷ 60, rounded once to the cent (half up), and every total is
//   the sum of those same amounts — so the days and the people both add up
//   to the week exactly.
// - Left out: employer KiwiSaver and ACC, allowances, public holiday
//   premiums (time and a half), overtime and other payroll adjustments.
import { payDay, WEEKDAY_KEYS, type PayLeave, type WeekdayKey } from "@/lib/payroll-week";
import { dayMinutes } from "@/lib/public-holiday-leave";

// ---- Money and time ---------------------------------------------------------

/** An hourly rate in ten-thousandths of a dollar, or null when it isn't a
 * usable rate (missing, zero, negative or not a number). */
export function rateUnits(rate: number | string | null | undefined): number | null {
  if (rate === null || rate === undefined || rate === "") return null;
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0 || n > 10000) return null;
  return Math.round(n * 10000);
}

/** Time in hundredths of a minute, so leave recorded to two decimals of an
 * hour (7.33 h) and shift minutes are both whole numbers. */
export const minutesToUnits = (m: number) => Math.round(m * 100);
export const hoursToUnits = (h: number) => Math.round(h * 6000);
/** Paid hours to show: two decimals at most ("7.5", "4.75", "33.5"). */
export const unitsToHours = (u: number) => Math.round(u / 60) / 100;

/** Cents for `units` of time at `rate4` (half up, rounded once). */
export function centsFor(units: number, rate4: number): number {
  const num = BigInt(units) * BigInt(rate4);
  const den = BigInt(600000); // 100 (units per minute) × 60 (minutes per hour) × 10000 (rate units) ÷ 100 (cents)
  return Number((num * BigInt(2) + den) / (den * BigInt(2)));
}

export function formatMoney(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return "—";
  return new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}

export function formatRate(rate4: number | null): string {
  return rate4 === null ? "—" : formatMoney(Math.round(rate4 / 100));
}

export function formatHours(units: number): string {
  return String(unitsToHours(units));
}

// ---- Inputs -----------------------------------------------------------------

export type CostShift = {
  id: string;
  date: string;
  start: string; // "HH:MM"
  end: string;
  /** "Pukewa", "Float", "Admin", "Event". */
  activity: string;
  kind: "room" | "float" | "admin" | "event";
  roomId: string | null;
  /** The room's colour, for its badge. */
  color?: string | null;
  /** The person this shift covers (Arrange cover), by name. */
  coveringFor: string | null;
  /** A float's recorded room cover inside the shift, e.g. "Covers Tainui 9:00–11:00". */
  note: string | null;
};

export type CostPersonInput = {
  id: string;
  name: string;
  /** Profile pay rate (agreed hourly rate), as stored. */
  rate: number | string | null;
  contractType: string | null;
  shifts: CostShift[];
  /** Approved leave that touches the week. */
  leave: PayLeave[];
  /** Usual paid hours on each date (for annual, sick or unpaid leave). */
  usualHours: Record<string, number | null>;
  /** Confirmed hours worked (Hours & pay), shown beside the estimate only. */
  confirmed?: Record<WeekdayKey, number> | null;
};

export type CostWeekInput = {
  dates: string[]; // Mon–Fri
  people: CostPersonInput[];
  holidays: Record<string, string>;
  /** A closed or holiday day's label ("Centre closed", "Christmas Day"). */
  closed: Record<string, string | null>;
};

// ---- Results ----------------------------------------------------------------

export type EntryKind = "shifts" | "annual" | "sick" | "stat" | "alt" | "ph_worked" | "unpaid";
export const ENTRY_LABEL: Record<EntryKind, string> = {
  shifts: "Rostered",
  annual: "Annual leave",
  sick: "Sick leave",
  stat: "Statutory Holiday Taken",
  alt: "Alternative Holiday Taken",
  ph_worked: "Public Holiday Worked",
  unpaid: "Unpaid leave",
};
export const isLeaveEntry = (k: EntryKind) => k !== "shifts";

export type CostEntry = {
  kind: EntryKind;
  /** Paid time (unpaid leave: the hours away, paid at $0). */
  units: number;
  /** Cents, or null when it can't be priced (no usable rate). */
  cents: number | null;
};

export type ShiftLine = CostShift & { counted: boolean };

export type CostDay = {
  date: string;
  key: WeekdayKey;
  shifts: ShiftLine[];
  /** Exact minutes of the counted shifts. */
  minutes: { gross: number; unpaidBreak: number; paid: number };
  entries: CostEntry[];
  /** Paid time: shifts and paid leave (not unpaid leave). */
  units: number;
  shiftUnits: number;
  leaveUnits: number;
  /** Known cents (anything that couldn't be priced is left out, and `incomplete` set). */
  cents: number;
  shiftCents: number;
  leaveCents: number;
  rate4: number | null;
  incomplete: boolean;
  /** Why it's incomplete: missing rate, usual hours unknown, leave not counted. */
  problems: string[];
  /** Worth a look, but priced: premium not included, closed day, overlap… */
  notes: string[];
  /** What the day was when there's no shift: "Annual leave", "Day off",
   * "Unpaid leave", "Not available", a holiday or closure. */
  label: string | null;
};

export type CostPersonWeek = {
  id: string;
  name: string;
  contractType: string | null;
  rate4: number | null;
  rateProblem: string | null;
  days: CostDay[];
  units: number;
  shiftUnits: number;
  leaveUnits: number;
  cents: number;
  shiftCents: number;
  leaveCents: number;
  incomplete: boolean;
  /** Days with any rostered (counted) shift. */
  daysRostered: number;
  confirmed: Record<WeekdayKey, number> | null;
};

export type CostDayTotal = {
  date: string;
  key: WeekdayKey;
  units: number;
  shiftUnits: number;
  leaveUnits: number;
  cents: number;
  shiftCents: number;
  leaveCents: number;
  unpaidBreakMinutes: number;
  staffCount: number;
  incomplete: boolean;
  leaveByKind: Partial<Record<EntryKind, number>>;
  closed: string | null;
  holiday: string | null;
};

export type CostWeek = {
  dates: string[];
  people: CostPersonWeek[];
  days: CostDayTotal[];
  totals: {
    units: number;
    shiftUnits: number;
    leaveUnits: number;
    cents: number;
    shiftCents: number;
    leaveCents: number;
    staffCount: number;
    incomplete: boolean;
    incompletePeople: number;
    /** Hours of each kind of paid leave. */
    leaveByKind: Partial<Record<EntryKind, number>>;
  };
  /** Every date uses the profile's current rate (no rate history kept). */
  rateBasis: "current";
};

// ---- The calculation ----------------------------------------------------------

const mins = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Overlapping times are paid once: the shifts merged into one span. */
export function mergeSpans(spans: Array<{ start: string; end: string }>): { spans: Array<{ start: string; end: string }>; overlapped: boolean } {
  const sorted = spans.map((s) => [mins(s.start), mins(s.end)] as [number, number]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  let overlapped = false;
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a < last[1]) {
      overlapped = true;
      last[1] = Math.max(last[1], b);
    } else out.push([a, b]);
  }
  return { spans: out.map(([a, b]) => ({ start: hhmm(a), end: hhmm(b) })), overlapped };
}

export function rateProblemFor(rate: number | string | null, contractType: string | null): string | null {
  if (rateUnits(rate) !== null) return null;
  if (rate === null || rate === undefined || rate === "") return contractType === "director" ? "No hourly pay rate (director)" : "No pay rate on their profile";
  return "Pay rate on their profile isn't a valid hourly rate";
}

/** One person's day: their shifts together (one break rule), their leave,
 * priced at the rate for that date. Used for the week and for previews. */
export function costPersonDay(input: {
  date: string;
  key: WeekdayKey;
  shifts: CostShift[];
  leave: PayLeave[];
  usualHours: number | null | undefined;
  holiday: string | null;
  closed: string | null;
  rate: number | string | null;
  contractType: string | null;
}): CostDay {
  // Each shift once, by id (a shift is never counted twice, however it's listed).
  const seen = new Set<string>();
  const shifts = input.shifts
    .filter((s) => s.date === input.date && !seen.has(s.id) && (seen.add(s.id), true))
    .sort((a, b) => a.start.localeCompare(b.start));
  const merged = mergeSpans(shifts);
  const pd = payDay({ date: input.date, key: input.key, shifts: merged.spans, leave: input.leave, usualHours: input.usualHours, holiday: input.holiday });
  const rate4 = rateUnits(input.rate);
  const problems: string[] = [];
  const notes: string[] = [];
  const entries: CostEntry[] = [];
  const add = (kind: EntryKind, units: number) => {
    if (units <= 0) return;
    const paid = kind !== "unpaid";
    entries.push({ kind, units, cents: !paid ? 0 : rate4 === null ? null : centsFor(units, rate4) });
  };
  if (pd.counted) add("shifts", minutesToUnits(pd.minutes.paid));
  add("annual", hoursToUnits(pd.annual));
  add("sick", hoursToUnits(pd.sick));
  add("stat", hoursToUnits(pd.stat));
  add("alt", hoursToUnits(pd.alt));
  add("ph_worked", hoursToUnits(pd.phWorkedHours));
  add("unpaid", hoursToUnits(pd.unpaid));

  if (rate4 === null && entries.some((e) => e.kind !== "unpaid")) problems.push(rateProblemFor(input.rate, input.contractType) ?? "No pay rate");
  if (pd.unknownLeave && pd.unknownLeave !== "unpaid") problems.push(`${pd.unknownLeave === "annual" ? "Annual" : "Sick"} leave: their usual hours that day aren't known, so it isn't costed`);
  if (pd.otherLeave) problems.push("Other leave: whether it's paid, and for how long, isn't recorded, so it isn't costed");
  if (merged.overlapped) notes.push("Shifts overlap: the overlapping time is counted once. Check the roster.");
  if (pd.phWorkedHours > 0) notes.push("Public Holiday Worked: base rate only. The public holiday premium (at least time and a half) isn't included.");
  for (const f of pd.flags) notes.push(f);
  if (input.closed && pd.counted) notes.push(`${input.closed}: rostered, so it's costed. Check the shift.`);
  if (input.closed && !entries.length && !shifts.length) notes.push(`${input.closed}: nothing recorded, so nothing is costed. A closed day isn't assumed to be unpaid: check whether they're paid for it.`);
  if (entries.some((e) => e.kind === "annual" || e.kind === "sick" || e.kind === "stat" || e.kind === "alt"))
    notes.push("Leave is estimated at their base hourly rate. Smartly works out the actual leave pay.");

  const shiftEntry = entries.find((e) => e.kind === "shifts");
  const paidEntries = entries.filter((e) => e.kind !== "unpaid");
  const sum = (xs: CostEntry[]) => xs.reduce((n, e) => n + (e.cents ?? 0), 0);
  const leaveEntries = paidEntries.filter((e) => e.kind !== "shifts");
  return {
    date: input.date,
    key: input.key,
    shifts: shifts.map((s) => ({ ...s, counted: pd.counted && !pd.phWorked })),
    minutes: pd.minutes,
    entries,
    units: paidEntries.reduce((n, e) => n + e.units, 0),
    shiftUnits: shiftEntry?.units ?? 0,
    leaveUnits: leaveEntries.reduce((n, e) => n + e.units, 0),
    cents: sum(paidEntries),
    shiftCents: shiftEntry?.cents ?? 0,
    leaveCents: sum(leaveEntries),
    rate4,
    incomplete: problems.length > 0,
    problems,
    notes,
    label: pd.label ?? (input.closed && !shifts.length ? input.closed : null),
  };
}

function personWeek(p: CostPersonInput, input: CostWeekInput): CostPersonWeek {
  const days = input.dates.map((date, i) =>
    costPersonDay({
      date,
      key: WEEKDAY_KEYS[i],
      shifts: p.shifts,
      leave: p.leave,
      usualHours: p.usualHours[date],
      holiday: input.holidays[date] ?? null,
      closed: input.closed[date] ?? null,
      rate: p.rate,
      contractType: p.contractType,
    })
  );
  return summarisePerson(p, days);
}

export function summarisePerson(p: Pick<CostPersonInput, "id" | "name" | "rate" | "contractType" | "confirmed">, days: CostDay[]): CostPersonWeek {
  const s = (f: (d: CostDay) => number) => days.reduce((n, d) => n + f(d), 0);
  return {
    id: p.id,
    name: p.name,
    contractType: p.contractType,
    rate4: rateUnits(p.rate),
    rateProblem: rateProblemFor(p.rate, p.contractType),
    days,
    units: s((d) => d.units),
    shiftUnits: s((d) => d.shiftUnits),
    leaveUnits: s((d) => d.leaveUnits),
    cents: s((d) => d.cents),
    shiftCents: s((d) => d.shiftCents),
    leaveCents: s((d) => d.leaveCents),
    incomplete: days.some((d) => d.incomplete),
    daysRostered: days.filter((d) => d.shiftUnits > 0).length,
    confirmed: p.confirmed ?? null,
  };
}

/** Everyone with a shift or leave this week, once each (someone with
 * nothing at all isn't listed). */
export function costWeek(input: CostWeekInput): CostWeek {
  const people = input.people
    .map((p) => personWeek(p, input))
    .filter((w) => w.days.some((d) => d.shifts.length > 0 || d.entries.length > 0 || d.problems.length > 0) || hasLeaveRecord(input.people.find((p) => p.id === w.id)!, input.dates))
    .sort((a, b) => a.name.localeCompare(b.name));
  return summariseWeek(input.dates, people, input);
}

function hasLeaveRecord(p: CostPersonInput, dates: string[]): boolean {
  return p.leave.some((l) => dates.some((d) => l.start <= d && d <= l.end));
}

export function summariseWeek(dates: string[], people: CostPersonWeek[], input: Pick<CostWeekInput, "holidays" | "closed">): CostWeek {
  const days: CostDayTotal[] = dates.map((date, i) => {
    const ds = people.map((p) => p.days[i]);
    const leaveByKind: Partial<Record<EntryKind, number>> = {};
    for (const d of ds) for (const e of d.entries) if (e.kind !== "shifts" && e.kind !== "unpaid") leaveByKind[e.kind] = (leaveByKind[e.kind] ?? 0) + e.units;
    return {
      date,
      key: WEEKDAY_KEYS[i],
      units: ds.reduce((n, d) => n + d.units, 0),
      shiftUnits: ds.reduce((n, d) => n + d.shiftUnits, 0),
      leaveUnits: ds.reduce((n, d) => n + d.leaveUnits, 0),
      cents: ds.reduce((n, d) => n + d.cents, 0),
      shiftCents: ds.reduce((n, d) => n + d.shiftCents, 0),
      leaveCents: ds.reduce((n, d) => n + d.leaveCents, 0),
      unpaidBreakMinutes: ds.reduce((n, d) => n + d.minutes.unpaidBreak, 0),
      staffCount: ds.filter((d) => d.units > 0 || d.incomplete).length,
      incomplete: ds.some((d) => d.incomplete),
      leaveByKind,
      closed: input.closed[date] ?? null,
      holiday: input.holidays[date] ?? null,
    };
  });
  const leaveByKind: Partial<Record<EntryKind, number>> = {};
  for (const d of days) for (const [k, v] of Object.entries(d.leaveByKind)) leaveByKind[k as EntryKind] = (leaveByKind[k as EntryKind] ?? 0) + (v ?? 0);
  const s = (f: (p: CostPersonWeek) => number) => people.reduce((n, p) => n + f(p), 0);
  return {
    dates,
    people,
    days,
    totals: {
      units: s((p) => p.units),
      shiftUnits: s((p) => p.shiftUnits),
      leaveUnits: s((p) => p.leaveUnits),
      cents: s((p) => p.cents),
      shiftCents: s((p) => p.shiftCents),
      leaveCents: s((p) => p.leaveCents),
      staffCount: people.filter((p) => p.units > 0 || p.incomplete).length,
      incomplete: people.some((p) => p.incomplete),
      incompletePeople: people.filter((p) => p.incomplete).length,
      leaveByKind,
    },
    rateBasis: "current",
  };
}

// ---- Previewing a change in the shift editor -----------------------------------

/** What the shift editor needs to preview one person's day: everything
 * that goes into costPersonDay, plus the totals it changes. Sent to the
 * browser only for an admin login with Show costs on. */
export type CostPreviewContext = {
  weekStart: string;
  dates: string[];
  holidays: Record<string, string>;
  closed: Record<string, string | null>;
  weekCents: number;
  weekIncomplete: boolean;
  dayCents: Record<string, number>;
  people: Record<
    string,
    {
      name: string;
      rate: number | string | null;
      contractType: string | null;
      shifts: CostShift[];
      leave: PayLeave[];
      usualHours: Record<string, number | null>;
      weekCents: number;
      dayCents: Record<string, number>;
    }
  >;
};

export type PreviewSide = {
  /** This shift's own cost when it's their only shift that day; otherwise null (the day's break is shared). */
  shiftCents: number | null;
  dayUnits: number;
  personDayCents: number;
  personWeekCents: number;
  dayTotalCents: number;
  weekCents: number;
  unpaidBreak: number;
  incomplete: boolean;
};

export type ShiftPreview = { before: PreviewSide; after: PreviewSide; rate4: number | null; problems: string[]; onlyShift: boolean };

/** Old and proposed figures for a shift being added, changed or removed.
 * Recalculates the person's whole day (so the break, their other shifts and
 * their leave are all handled), then moves the totals by the difference.
 * Never writes anything. */
export function previewShift(
  ctx: CostPreviewContext,
  change: { staffId: string; date: string; shiftId: string | null; proposed: Omit<CostShift, "id" | "date"> | null; staffName?: string }
): ShiftPreview | null {
  const i = ctx.dates.indexOf(change.date);
  if (i < 0) return null;
  const p = ctx.people[change.staffId] ?? {
    name: change.staffName ?? "",
    rate: null,
    contractType: null,
    shifts: [],
    leave: [],
    usualHours: {},
    weekCents: 0,
    dayCents: {},
  };
  const base = { date: change.date, key: WEEKDAY_KEYS[i], leave: p.leave, usualHours: p.usualHours[change.date], holiday: ctx.holidays[change.date] ?? null, closed: ctx.closed[change.date] ?? null, rate: p.rate, contractType: p.contractType };
  const dayShifts = p.shifts.filter((s) => s.date === change.date);
  const beforeDay = costPersonDay({ ...base, shifts: dayShifts });
  const others = dayShifts.filter((s) => s.id !== change.shiftId);
  const afterShifts = change.proposed && mins(change.proposed.end) > mins(change.proposed.start) ? [...others, { ...change.proposed, id: change.shiftId ?? "__new", date: change.date }] : others;
  const afterDay = costPersonDay({ ...base, shifts: afterShifts });
  const delta = afterDay.cents - beforeDay.cents;
  const own = (day: CostDay, list: CostShift[], present: boolean) => (present && list.length === 1 ? day.shiftCents : null);
  const side = (day: CostDay, list: CostShift[], present: boolean, d: number, incompleteWeek: boolean): PreviewSide => ({
    shiftCents: own(day, list, present),
    dayUnits: day.units,
    personDayCents: day.cents,
    personWeekCents: p.weekCents + d,
    dayTotalCents: (ctx.dayCents[change.date] ?? 0) + d,
    weekCents: ctx.weekCents + d,
    unpaidBreak: day.minutes.unpaidBreak,
    incomplete: incompleteWeek || day.incomplete,
  });
  return {
    before: side(beforeDay, dayShifts, Boolean(change.shiftId), 0, ctx.weekIncomplete),
    after: side(afterDay, afterShifts, Boolean(change.proposed), delta, ctx.weekIncomplete),
    rate4: afterDay.rate4,
    problems: afterDay.problems,
    onlyShift: afterShifts.length <= 1 && dayShifts.filter((s) => s.id !== change.shiftId).length === 0,
  };
}

/** The preview context for a week (server side, then sent to an admin's browser). */
export function previewContext(weekStart: string, input: CostWeekInput, week: CostWeek): CostPreviewContext {
  const byId = new Map(week.people.map((w) => [w.id, w]));
  return {
    weekStart,
    dates: input.dates,
    holidays: input.holidays,
    closed: input.closed,
    weekCents: week.totals.cents,
    weekIncomplete: week.totals.incomplete,
    dayCents: Object.fromEntries(week.days.map((d) => [d.date, d.cents])),
    people: Object.fromEntries(
      input.people.map((p) => {
        const w = byId.get(p.id);
        return [
          p.id,
          {
            name: p.name,
            rate: p.rate,
            contractType: p.contractType,
            shifts: p.shifts,
            leave: p.leave,
            usualHours: p.usualHours,
            weekCents: w?.cents ?? 0,
            dayCents: Object.fromEntries((w?.days ?? []).map((d) => [d.date, d.cents])),
          },
        ];
      })
    ),
  };
}

/** Weekday name for a date ("Thursday"). */
export function weekdayName(date: string): string {
  return new Intl.DateTimeFormat("en-NZ", { weekday: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

// ---- What the weekly roster grid shows ------------------------------------------

export type RosterGridCosts = {
  totals: { cents: number; units: number; incomplete: boolean };
  days: Record<string, { cents: number; units: number; incomplete: boolean }>;
  people: Record<string, { cents: number; units: number; incomplete: boolean }>;
  preview: CostPreviewContext;
};

/** Totals only (no rates) for the grid, plus the preview context for the shift editor. */
export function rosterCostsForGrid(week: CostWeek, preview: CostPreviewContext): RosterGridCosts {
  return {
    totals: { cents: week.totals.cents, units: week.totals.units, incomplete: week.totals.incomplete },
    days: Object.fromEntries(week.days.map((d) => [d.date, { cents: d.cents, units: d.units, incomplete: d.incomplete }])),
    people: Object.fromEntries(week.people.map((p) => [p.id, { cents: p.cents, units: p.units, incomplete: p.incomplete }])),
    preview,
  };
}
