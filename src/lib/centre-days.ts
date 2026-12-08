// Which days the centre is actually operating — one shared, client-safe set
// of rules. The records come from where the Calendar already shows them
// (see lib/data/centre-days.ts for the loader):
//   - Calendar → Centre closure events. An all-day closure closes every
//     date it covers. A closure with times is a reduced-hours day: the
//     centre is closed between those times (no end time = closed from the
//     start time to the end of the day).
//   - Calendar → Reduced hours events: the opening hours (start–end time)
//     for every date they cover, e.g. 8:30am–2:30pm; the centre is closed
//     the rest of each of those days.
//   - Settings → Christmas closure (last day open / reopening date): the
//     days in between are closed. A Calendar closure overlapping it wins,
//     same as on the Calendar.
//   - NZ public holidays (calculated), which the charts already treated as
//     closed.
// Expected fees use the same rules: a closed day is not charged, and on a
// reduced-hours day only the part of the booked session while the centre
// is open is charged (see openSessionHours and lib/fees.ts). Confirmed
// hours and issued invoices are never recalculated from these.

import { addDays } from "@/lib/utils";

export type CentreDay =
  | { state: "closed"; reason: string }
  | {
      state: "reduced";
      reason: string;
      /** The parts of the day the centre is closed, as "HH:MM" pairs (end exclusive). */
      closed: Array<{ from: string; to: string }>;
    };

export type CentreClosureRecord = {
  /** "reduced_hours" records hold opening hours; anything else is a closure. */
  category?: string;
  title: string;
  start_date: string;
  end_date: string;
  all_day: boolean;
  start_time: string | null;
  end_time: string | null;
};

const DAY_START = "00:00";
const DAY_END = "24:00";
const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/** Every date from `start` to `endInclusive` mapped to how the centre is
 * operating that day. Dates not in the result are normal open days. */
export function buildCentreDays(input: {
  start: string;
  endInclusive: string;
  publicHolidays: Array<{ date: string; name: string }>;
  christmas: { lastDayOpen: string | null; reopening: string | null };
  closures: CentreClosureRecord[];
}): Record<string, CentreDay> {
  const { start, endInclusive } = input;
  const days: Record<string, CentreDay> = {};
  const inRange = (d: string) => d >= start && d <= endInclusive;

  const close = (date: string, reason: string) => {
    if (inRange(date)) days[date] = { state: "closed", reason };
  };
  const reduce = (date: string, reason: string, from: string, to: string) => {
    if (!inRange(date) || days[date]?.state === "closed") return;
    if (from <= DAY_START && to >= DAY_END) return close(date, reason);
    const existing = days[date];
    days[date] = {
      state: "reduced",
      reason: existing?.state === "reduced" && existing.reason !== reason ? `${existing.reason}; ${reason}` : reason,
      closed: [...(existing?.state === "reduced" ? existing.closed : []), { from, to }].sort((a, b) => a.from.localeCompare(b.from)),
    };
  };

  // Calendar closures first, so a full closure always wins over a part day.
  const reducedHours = input.closures.filter((c) => c.category === "reduced_hours");
  const closureRecords = input.closures.filter((c) => c.category !== "reduced_hours");
  const allDay = closureRecords.filter((c) => c.all_day || !hhmm(c.start_time));
  const timed = closureRecords.filter((c) => !(c.all_day || !hhmm(c.start_time)));
  for (const c of allDay) for (let d = c.start_date; d <= c.end_date; d = addDays(d, 1)) close(d, c.title);

  // The Christmas break from Settings, unless a Calendar closure already covers it.
  const { lastDayOpen, reopening } = input.christmas;
  if (lastDayOpen && reopening) {
    const from = addDays(lastDayOpen, 1);
    const to = addDays(reopening, -1);
    const covered = closureRecords.some((c) => c.start_date <= to && c.end_date >= from);
    if (!covered) for (let d = from; d <= to; d = addDays(d, 1)) if (!days[d]) close(d, "Christmas break");
  }

  for (const h of input.publicHolidays) if (!days[h.date]) close(h.date, h.name);

  for (const c of timed) {
    const startTime = hhmm(c.start_time)!;
    const endTime = hhmm(c.end_time);
    if (c.start_date === c.end_date) {
      reduce(c.start_date, c.title, startTime, endTime ?? DAY_END);
      continue;
    }
    // Over several days: closed from the start time on the first day, all
    // of any middle days, and until the end time on the last day.
    for (let d = c.start_date; d <= c.end_date; d = addDays(d, 1)) {
      if (d === c.start_date) reduce(d, c.title, startTime, DAY_END);
      else if (d === c.end_date && endTime) reduce(d, c.title, DAY_START, endTime);
      else close(d, c.title);
    }
  }

  // Reduced hours: open only between the times, on every date covered.
  for (const c of reducedHours) {
    const opens = hhmm(c.start_time);
    const closes = hhmm(c.end_time);
    if (!opens || !closes || closes <= opens) continue;
    for (let d = c.start_date; d <= c.end_date; d = addDays(d, 1)) {
      reduce(d, c.title, DAY_START, opens);
      reduce(d, c.title, closes, DAY_END);
    }
  }
  return days;
}

/** The parts of a reduced day the centre is open, as "HH:MM" pairs. */
export function openIntervals(day: CentreDay | undefined): Array<{ from: string; to: string }> {
  if (!day) return [{ from: DAY_START, to: DAY_END }];
  if (day.state === "closed") return [];
  const out: Array<{ from: string; to: string }> = [];
  let cursor = DAY_START;
  for (const c of day.closed) {
    if (c.from > cursor) out.push({ from: cursor, to: c.from });
    if (c.to > cursor) cursor = c.to;
  }
  if (cursor < DAY_END) out.push({ from: cursor, to: DAY_END });
  return out;
}

const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri"] as const;
export type CentreWeek = Partial<Record<(typeof WEEKDAY_KEYS)[number], CentreDay>>;

/** The closed / reduced days of one Mon–Fri week, keyed "mon"…"fri". */
export function centreWeek(weekStartDate: string, days: Record<string, CentreDay>): CentreWeek {
  const week: CentreWeek = {};
  WEEKDAY_KEYS.forEach((key, i) => {
    const day = days[addDays(weekStartDate, i)];
    if (day) week[key] = day;
  });
  return week;
}

const minutes = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
};

/** Hours of a booked session that fall while the centre is open: the whole
 * session on a normal day, none on a closed day, and only the open part on
 * a reduced-hours day (e.g. booked 8am–3pm, closing 12:30pm = 4.5). A
 * missing time, or an end that isn't after the start, counts as 0 — the
 * same as the fee calculation has always done. */
export function openSessionHours(day: CentreDay | undefined, start: string | null, end: string | null): number {
  if (!start || !end) return 0;
  const s = minutes(start);
  const e = minutes(end);
  if (!(e > s)) return 0;
  let total = 0;
  for (const o of openIntervals(day)) {
    const from = Math.max(s, minutes(o.from));
    const to = Math.min(e, minutes(o.to));
    if (to > from) total += to - from;
  }
  return total / 60;
}

/** "9:30am" from "09:30". */
export function clock(t: string): string {
  const [h, m] = t.split(":").map(Number);
  if (h === 24) return "midnight";
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

/** Plain wording for a reduced day: "Open 8:30am–2:30pm", "Open until
 * 12:30pm", "Opens 10am", or "Closed 11am–1pm". */
export function reducedHoursLabel(day: Extract<CentreDay, { state: "reduced" }>): string {
  const open = openIntervals(day);
  if (open.length === 1 && open[0].from === DAY_START) return `Open until ${clock(open[0].to)}`;
  if (open.length === 1 && open[0].to === DAY_END) return `Opens ${clock(open[0].from)}`;
  if (open.length === 1) return `Open ${clock(open[0].from)}–${clock(open[0].to)}`;
  return `Closed ${day.closed.map((c) => `${clock(c.from)}–${c.to === DAY_END ? "close" : clock(c.to)}`).join(", ")}`;
}

/** Morning / afternoon split used for the AM and PM writing spaces: a
 * session counts for the morning if it starts before 12:00, and for the
 * afternoon if it ends after 12:30 (the charts' existing rule). */
export function sessionHalves(start: string | null, end: string | null): { am: boolean; pm: boolean } {
  if (!start || !end) return { am: false, pm: false };
  const s = start.slice(0, 5);
  const e = end.slice(0, 5);
  if (e <= s) return { am: true, pm: true };
  return { am: s < "12:00", pm: e > "12:30" };
}

/** Which halves of a child's booked session fall while the centre is open.
 * `booked` is the child's session that day; null when no booking is on
 * file (then any open half counts). */
export function openHalves(day: CentreDay | undefined, booked: { start: string; end: string } | null): { am: boolean; pm: boolean } {
  const open = openIntervals(day);
  if (open.length === 0) return { am: false, pm: false };
  const pieces = booked
    ? open
        .map((o) => {
          // A session whose times don't make sense counts as the whole day,
          // so a data-entry slip never hides a writing space.
          const s = booked.end.slice(0, 5) <= booked.start.slice(0, 5) ? DAY_START : booked.start.slice(0, 5);
          const e = booked.end.slice(0, 5) <= booked.start.slice(0, 5) ? DAY_END : booked.end.slice(0, 5);
          return { from: s > o.from ? s : o.from, to: e < o.to ? e : o.to };
        })
        .filter((p) => p.to > p.from)
    : open;
  return pieces.reduce<{ am: boolean; pm: boolean }>(
    (acc, p) => {
      const h = sessionHalves(p.from, p.to === DAY_END ? "23:59" : p.to);
      return { am: acc.am || h.am, pm: acc.pm || h.pm };
    },
    { am: false, pm: false }
  );
}
