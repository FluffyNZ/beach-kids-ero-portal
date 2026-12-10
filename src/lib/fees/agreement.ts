// A child's weekly fee from their recorded fee agreement — the ONE
// calculation used by Bookings, Fee settings, Finance → Fees and invoices.
// Pure and client-safe, so the edit previews use exactly the same rules.
//
// Rules:
//  • A fixed weekly fee is the agreed amount (less any agreed discount and
//    this week's waiver). No hourly breakdown is invented for it.
//  • Otherwise: hours charged = hours booked (or confirmed attendance) less
//    the 20 Hours ECE recorded for that day, times the hourly rate; then the
//    sibling discount, the agreed discount and any waiver for the week.
//  • 20 Hours ECE only counts when a confirmed allocation is recorded, day
//    by day. Nothing is assumed from age. A child aged 3+ whose allocation
//    isn't verified has their fee ON HOLD — never shown or invoiced as $0
//    or as a guess. Unused funded hours are never moved to another day.
//  • Closures and reduced-hours days come off booked hours (not a fixed
//    fee). Confirmed attendance, when entered, is used as it is.

import { openIntervals, openSessionHours, type CentreWeek } from "@/lib/centre-days";
import type { FeeSettings, WeekdayHours } from "@/lib/types";

export const DAYS = ["mon", "tue", "wed", "thu", "fri"] as const;
export type Day = (typeof DAYS)[number];
export const DAY_LABEL: Record<Day, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday" };
export const DAY_SHORT: Record<Day, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri" };

export type EceStatus = "not_verified" | "confirmed_allocation" | "confirmed_not_using";
export const ECE_STATUS_LABEL: Record<EceStatus, string> = {
  confirmed_allocation: "Confirmed allocation",
  confirmed_not_using: "Confirmed not using 20 Hours ECE at Beach Kids",
  not_verified: "Not yet verified",
};

export type PerDay<T> = Record<Day, T>;

export type FeeAgreement = {
  id: string | null;
  /** Monday this applies from; null = carried over ("before records began"). */
  effective_from: string | null;
  created_at: string;
  created_by_name?: string | null;
  fee_type: "hourly" | "fixed";
  fixed_weekly_fee: number | null;
  /** null = the centre's standard rate. */
  hourly_rate: number | null;
  discount_kind: "amount" | "percent" | null;
  discount_value: number | null;
  discount_reason: string | null;
  ece_status: EceStatus;
  ece_reference: string | null;
  here: PerDay<number | null>;
  other: PerDay<number | null>;
  funded_from: PerDay<string | null>;
  funded_to: PerDay<string | null>;
  notes: string | null;
};

export type BookingVersion = {
  id: string | null;
  effective_from: string | null;
  created_at: string;
  times: PerDay<{ start: string | null; end: string | null }>;
  tbc: boolean;
};

export type FeeWaiver = {
  id: string;
  week_start: string;
  kind: "full" | "amount";
  amount: number | null;
  reason: string;
  created_at: string;
  created_by_name?: string | null;
};

export type FeeContext = {
  weekStart: string;
  settings: FeeSettings;
  /** Closed / reduced days this week. */
  centre: CentreWeek;
  /** Confirmed attendance for the week, if entered. */
  actualHours: WeekdayHours | null;
  siblingDiscountEligible: boolean;
  winzWeekly: number | null;
  /** Age in months at the end of the week; null = unknown. */
  ageMonthsAtWeek: number | null;
  /** When the child turns 3, if known. */
  turnsThreeOn: string | null;
  waiver: FeeWaiver | null;
};

export type DayLine = {
  day: Day;
  bookedStart: string | null;
  bookedEnd: string | null;
  /** Hours of the booked session. */
  bookedHours: number;
  /** Hours counted this week (after closures, or confirmed attendance). */
  countedHours: number;
  /** 20 Hours ECE recorded for this day here (agreement). */
  allocatedHere: number | null;
  allocatedOther: number | null;
  fundedFrom: string | null;
  fundedTo: string | null;
  /** 20 Hours ECE used this day here. */
  fundedHours: number;
  /** Hours the family is charged for. */
  chargedHours: number;
  note: string | null;
};

export type FeeStatus = "ok" | "on_hold" | "needs_checking";

export type FeeCalc = {
  status: FeeStatus;
  /** Plain-language reasons when not ok. */
  problems: string[];
  feeType: "hourly" | "fixed";
  eceStatus: EceStatus;
  /** Whether 20 Hours ECE needs a decision for this child (aged 3+ or age unknown). */
  eceApplies: boolean;
  days: DayLine[];
  bookedHours: number;
  countedHours: number;
  fundedHours: number;
  chargedHours: number;
  hourlyRate: number;
  baseFee: number;
  siblingDiscount: number;
  agreementDiscount: number;
  waiverAmount: number;
  /** Fee for the week before WINZ; null when on hold / needs checking. */
  feeTotal: number | null;
  winz: number;
  /** What the family pays; null when on hold / needs checking. */
  parentPays: number | null;
  /** Why this week differs from the usual week. */
  differences: string[];
  usedConfirmedHours: boolean;
};

export const ON_HOLD_TEXT = "Fee on hold — check signed 20 Hours ECE allocation";

export const round2 = (n: number) => Math.round(n * 100) / 100;
const r2h = (n: number) => Math.round(n * 100) / 100;

const minutes = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
};
export function hoursOf(start: string | null, end: string | null): number {
  if (!start || !end) return 0;
  const d = minutes(end) - minutes(start);
  return d > 0 ? d / 60 : 0;
}
export const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

export function fmtHours(h: number): string {
  const v = r2h(h);
  return `${Number.isInteger(v) ? v : v.toFixed(2).replace(/0$/, "")} h`;
}

/** The version in force for a week: the latest dated on or before that
 * Monday (carried-over versions count as "always"); later-entered versions
 * win a tie. */
export function inEffect<T extends { effective_from: string | null; created_at: string }>(versions: T[], weekStart: string): T | null {
  const sorted = versions
    .filter((v) => v.effective_from === null || v.effective_from <= weekStart)
    .sort((a, b) => (a.effective_from ?? "").localeCompare(b.effective_from ?? "") || a.created_at.localeCompare(b.created_at));
  return sorted.length ? sorted[sorted.length - 1] : null;
}

/** Hours of the funded time that fall inside the booked session and while
 * the centre is open that day. */
function fundedTimeHours(day: CentreWeek[Day], from: string, to: string, bookedStart: string | null, bookedEnd: string | null): number {
  if (!bookedStart || !bookedEnd) return 0;
  const s = Math.max(minutes(from), minutes(bookedStart));
  const e = Math.min(minutes(to), minutes(bookedEnd));
  if (e <= s) return 0;
  let total = 0;
  for (const o of openIntervals(day)) {
    const a = Math.max(s, minutes(o.from));
    const b = Math.min(e, minutes(o.to));
    if (b > a) total += b - a;
  }
  return total / 60;
}

export function eceApplies(ctx: Pick<FeeContext, "ageMonthsAtWeek">): boolean {
  return ctx.ageMonthsAtWeek === null || ctx.ageMonthsAtWeek >= 36;
}

/** Problems with an agreement against the booking it goes with — the same
 * rules the database checks, plus "funded hours can't be more than the
 * booked session". Used to block saving and to flag records that no longer
 * fit (e.g. after a booking was shortened). */
export function agreementProblems(a: FeeAgreement, booking: BookingVersion | null, settings: FeeSettings): string[] {
  const out: string[] = [];
  if (a.fee_type === "fixed" && (a.fixed_weekly_fee === null || !(a.fixed_weekly_fee >= 0))) out.push("Enter the fixed weekly fee.");
  if (a.hourly_rate !== null && !(a.hourly_rate >= 0)) out.push("Check the hourly rate.");
  if (a.discount_kind) {
    if (!(Number(a.discount_value) > 0)) out.push("Enter the discount amount.");
    if (a.discount_kind === "percent" && Number(a.discount_value) > 100) out.push("A percentage discount can't be more than 100%.");
    if (!a.discount_reason?.trim()) out.push("Add a reason for the discount or waiver.");
  }
  if (a.ece_status !== "not_verified" && !a.ece_reference?.trim()) out.push("Add the reference to the signed 20 Hours ECE agreement (or Discover record).");
  if (a.ece_status === "confirmed_allocation") {
    let total = 0;
    for (const d of DAYS) {
      const here = a.here[d] ?? 0;
      const other = a.other[d] ?? 0;
      if (here < 0 || other < 0) out.push(`${DAY_LABEL[d]}: hours can't be negative.`);
      if (here + other > settings.ece_daily_max_hours + 1e-9)
        out.push(`${DAY_LABEL[d]}: ${fmtHours(here + other)} of 20 Hours ECE (here and at other services) is more than the ${settings.ece_daily_max_hours}-hour daily limit.`);
      const booked = booking ? hoursOf(booking.times[d].start, booking.times[d].end) : 0;
      if (here > booked + 1e-9) out.push(`${DAY_LABEL[d]}: ${fmtHours(here)} funded here is more than the ${fmtHours(booked)} booked.`);
      const from = a.funded_from[d];
      const to = a.funded_to[d];
      if (!!from !== !!to) out.push(`${DAY_LABEL[d]}: enter both the funded start and finish, or neither.`);
      if (from && to) {
        if (minutes(to) <= minutes(from)) out.push(`${DAY_LABEL[d]}: the funded finish must be after the start.`);
        else if (Math.abs(hoursOf(from, to) - here) > 0.01) out.push(`${DAY_LABEL[d]}: the funded times (${fmtHours(hoursOf(from, to))}) don't match the ${fmtHours(here)} funded.`);
        const bs = booking?.times[d].start;
        const be = booking?.times[d].end;
        if (bs && be && (minutes(from) < minutes(bs) || minutes(to) > minutes(be))) out.push(`${DAY_LABEL[d]}: the funded times are outside the booked session.`);
      }
      total += here + other;
    }
    if (total > settings.ece_weekly_max_hours + 1e-9)
      out.push(`${fmtHours(total)} of 20 Hours ECE in the week (here and at other services) is more than the ${settings.ece_weekly_max_hours}-hour weekly limit.`);
  } else {
    for (const d of DAYS) {
      if (a.here[d] || a.other[d] || a.funded_from[d] || a.funded_to[d]) {
        out.push("Funded hours can only be recorded with a confirmed allocation.");
        break;
      }
    }
  }
  return Array.from(new Set(out));
}

/**
 * One child's fee for one week.
 * mode "usual": the agreement on a normal week — booked hours, no closures,
 *   no confirmed attendance, no waiver.
 * mode "week": the selected week — closures, confirmed attendance and any
 *   waiver for that week.
 */
export function calculateFee(agreement: FeeAgreement | null, booking: BookingVersion | null, ctx: FeeContext, mode: "usual" | "week"): FeeCalc {
  const settings = ctx.settings;
  const problems: string[] = [];
  const week = mode === "week";
  const centre: CentreWeek = week ? ctx.centre : {};
  const actual = week ? ctx.actualHours : null;
  const waiver = week ? ctx.waiver : null;
  const applies = eceApplies(ctx);
  const a = agreement;
  const feeType = a?.fee_type ?? "hourly";
  const eceStatus: EceStatus = a?.ece_status ?? "not_verified";
  const allocation = eceStatus === "confirmed_allocation" && a ? a : null;

  if (!a) problems.push("No fee agreement is recorded for this child.");
  if (!booking) problems.push("No booked sessions are recorded.");
  else if (booking.tbc) problems.push("Booked times are marked “to be confirmed”.");

  const days: DayLine[] = DAYS.map((d) => {
    const bookedStart = hhmm(booking?.times[d].start);
    const bookedEnd = hhmm(booking?.times[d].end);
    const bookedHours = hoursOf(bookedStart, bookedEnd);
    let counted = bookedHours;
    let note: string | null = null;
    if (actual) {
      counted = Number(actual[`${d}_hours` as keyof WeekdayHours]) || 0;
      if (Math.abs(counted - bookedHours) > 0.001) note = `Confirmed attendance: ${fmtHours(counted)}`;
    } else if (week && centre[d]) {
      counted = openSessionHours(centre[d], bookedStart, bookedEnd);
      const day = centre[d]!;
      if (bookedHours > 0) note = day.state === "closed" ? `Centre closed — ${day.reason}` : `Reduced hours — ${day.reason}`;
    }
    const here = allocation ? allocation.here[d] ?? 0 : null;
    const other = allocation ? allocation.other[d] ?? 0 : null;
    const from = allocation ? hhmm(allocation.funded_from[d]) : null;
    const to = allocation ? hhmm(allocation.funded_to[d]) : null;
    let funded = 0;
    if (allocation && here) {
      funded = from && to && !actual ? Math.min(here, fundedTimeHours(centre[d], from, to, bookedStart, bookedEnd)) : Math.min(here, counted);
    }
    funded = r2h(funded);
    return {
      day: d,
      bookedStart,
      bookedEnd,
      bookedHours: r2h(bookedHours),
      countedHours: r2h(counted),
      allocatedHere: here,
      allocatedOther: other,
      fundedFrom: from,
      fundedTo: to,
      fundedHours: funded,
      chargedHours: r2h(Math.max(0, counted - funded)),
      note,
    };
  });

  const sum = (f: (l: DayLine) => number) => r2h(days.reduce((s, l) => s + f(l), 0));
  const bookedHours = sum((l) => l.bookedHours);
  const countedHours = sum((l) => l.countedHours);
  const fundedHours = sum((l) => l.fundedHours);
  const chargedHours = sum((l) => l.chargedHours);
  const hourlyRate = a?.hourly_rate ?? settings.standard_hourly_rate;

  // Is the fee safe to state?
  let status: FeeStatus = "ok";
  if (feeType === "hourly" && applies && eceStatus === "not_verified") {
    status = "on_hold";
    problems.unshift(ON_HOLD_TEXT);
  }
  if (a) {
    const agreementIssues = agreementProblems(a, booking, settings);
    if (agreementIssues.length) problems.push(...agreementIssues);
  }
  if (feeType === "hourly" && booking && !booking.tbc && bookedHours === 0 && !actual) problems.push("No booked hours are recorded, so there's nothing to charge for.");
  if (status === "ok" && problems.length) status = "needs_checking";

  // Money.
  let baseFee = 0;
  let siblingDiscount = 0;
  let agreementDiscount = 0;
  let fee = 0;
  if (feeType === "fixed") {
    fee = round2(a?.fixed_weekly_fee ?? 0);
  } else {
    baseFee = round2(chargedHours * hourlyRate);
    siblingDiscount = ctx.siblingDiscountEligible ? round2(baseFee * settings.sibling_discount_percent) : 0;
    fee = round2(baseFee - siblingDiscount);
  }
  if (a?.discount_kind === "amount") agreementDiscount = round2(Math.min(Number(a.discount_value) || 0, fee));
  else if (a?.discount_kind === "percent") agreementDiscount = round2((fee * (Number(a.discount_value) || 0)) / 100);
  fee = round2(fee - agreementDiscount);
  const waiverAmount = waiver ? round2(waiver.kind === "full" ? fee : Math.min(Number(waiver.amount) || 0, fee)) : 0;
  fee = round2(fee - waiverAmount);
  const winz = round2(ctx.winzWeekly ?? 0);
  const ok = status === "ok";

  // What makes this week different from the usual week.
  const differences: string[] = [];
  if (week) {
    for (const l of days) {
      if (l.note && Math.abs(l.countedHours - l.bookedHours) > 0.001) {
        const fewer = r2h(l.bookedHours - l.countedHours);
        differences.push(
          `${DAY_LABEL[l.day]}: ${l.note}${feeType === "fixed" ? " (the fixed weekly fee doesn't change)" : fewer > 0 ? ` — ${fmtHours(fewer)} fewer than booked` : ` — ${fmtHours(-fewer)} more than booked`}.`
        );
      }
    }
    if (waiver) differences.push(`Fee ${waiver.kind === "full" ? "waived for this week" : `reduced by a ${waiver.amount !== null ? `$${Number(waiver.amount).toFixed(2)}` : ""} waiver`}: ${waiver.reason}.`);
  }

  return {
    status,
    problems: Array.from(new Set(problems)),
    feeType,
    eceStatus,
    eceApplies: applies,
    days,
    bookedHours,
    countedHours,
    fundedHours,
    chargedHours,
    hourlyRate,
    baseFee,
    siblingDiscount,
    agreementDiscount,
    waiverAmount,
    feeTotal: ok ? fee : null,
    winz,
    parentPays: ok ? round2(Math.max(0, fee - winz)) : null,
    differences,
    usedConfirmedHours: !!actual,
  };
}

/** An empty allocation (for new agreements). */
export function emptyPerDay<T>(v: T): PerDay<T> {
  return { mon: v, tue: v, wed: v, thu: v, fri: v };
}

/** Agreement fields as stored (database row ↔ FeeAgreement). */
export function agreementFromRow(r: any, createdByName: string | null = null): FeeAgreement {
  const num = (v: any) => (v === null || v === undefined ? null : Number(v));
  const per = <T>(prefix: string, f: (v: any) => T): PerDay<T> => ({
    mon: f(r[`${prefix}_mon`]),
    tue: f(r[`${prefix}_tue`]),
    wed: f(r[`${prefix}_wed`]),
    thu: f(r[`${prefix}_thu`]),
    fri: f(r[`${prefix}_fri`]),
  });
  return {
    id: r.id ?? null,
    effective_from: r.effective_from ? String(r.effective_from).slice(0, 10) : null,
    created_at: r.created_at ?? new Date(0).toISOString(),
    created_by_name: createdByName,
    fee_type: r.fee_type === "fixed" ? "fixed" : "hourly",
    fixed_weekly_fee: num(r.fixed_weekly_fee),
    hourly_rate: num(r.hourly_rate),
    discount_kind: r.discount_kind ?? null,
    discount_value: num(r.discount_value),
    discount_reason: r.discount_reason ?? null,
    ece_status: (r.ece_status ?? "not_verified") as EceStatus,
    ece_reference: r.ece_reference ?? null,
    here: per("here", num),
    other: per("other", num),
    funded_from: per("funded_from", (v) => hhmm(v)),
    funded_to: per("funded_to", (v) => hhmm(v)),
    notes: r.notes ?? null,
  };
}

export function agreementToRow(a: FeeAgreement): Record<string, unknown> {
  const out: Record<string, unknown> = {
    effective_from: a.effective_from,
    fee_type: a.fee_type,
    fixed_weekly_fee: a.fee_type === "fixed" ? a.fixed_weekly_fee : null,
    hourly_rate: a.hourly_rate,
    discount_kind: a.discount_kind,
    discount_value: a.discount_kind ? a.discount_value : null,
    discount_reason: a.discount_kind ? a.discount_reason?.trim() || null : null,
    ece_status: a.ece_status,
    ece_reference: a.ece_status === "not_verified" ? a.ece_reference?.trim() || null : a.ece_reference?.trim() || null,
    notes: a.notes?.trim() || null,
  };
  const confirmed = a.ece_status === "confirmed_allocation";
  for (const d of DAYS) {
    out[`here_${d}`] = confirmed ? a.here[d] ?? null : null;
    out[`other_${d}`] = confirmed ? a.other[d] ?? null : null;
    out[`funded_from_${d}`] = confirmed ? a.funded_from[d] || null : null;
    out[`funded_to_${d}`] = confirmed ? a.funded_to[d] || null : null;
  }
  return out;
}

export function bookingFromRow(r: any): BookingVersion {
  return {
    id: r.id ?? null,
    effective_from: r.effective_from ? String(r.effective_from).slice(0, 10) : null,
    created_at: r.created_at ?? r.updated_at ?? new Date(0).toISOString(),
    times: {
      mon: { start: hhmm(r.mon_start), end: hhmm(r.mon_end) },
      tue: { start: hhmm(r.tue_start), end: hhmm(r.tue_end) },
      wed: { start: hhmm(r.wed_start), end: hhmm(r.wed_end) },
      thu: { start: hhmm(r.thu_start), end: hhmm(r.thu_end) },
      fri: { start: hhmm(r.fri_start), end: hhmm(r.fri_end) },
    },
    tbc: !!r.tbc,
  };
}
