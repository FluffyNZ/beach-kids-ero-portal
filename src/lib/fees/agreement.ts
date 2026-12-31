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
//  • 20 Hours ECE: a confirmed allocation (or a recorded decision not to use
//    it here) is used as recorded, every week. From a child's third
//    birthday, without one, Earlydesk SUGGESTS an allocation from the booked
//    days — up to the daily and weekly limits, less any hours recorded at
//    other services — and the fee is an ESTIMATE until someone confirms it
//    against the signed agreement. A suggestion is never stored as signed.
//    Unused funded hours are never moved to another day.
//  • Closures and reduced-hours days come off booked hours (not a fixed
//    fee). A planned absence can preserve the normal booked charge or
//    waive that day only. Actual attendance above zero always wins.

import { openIntervals, openSessionHours, type CentreWeek } from "@/lib/centre-days";
import type { FeeSettings, WeekdayHours } from "@/lib/types";
import { hasStarted, notStartedNote } from "@/lib/attending";
import { addDays } from "@/lib/utils";
import type { NoCharge } from "@/lib/fees/pause";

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
  /** What families see (0160). Older waivers have none: the reason above may be private. */
  public_reason?: string | null;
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
  /** Per-date choices for this week only. Never change the regular agreement. */
  absenceCharges?: Partial<Record<Day, "charge" | "waive">>;
  absenceChargesUnavailable?: boolean;
  siblingDiscountEligible: boolean;
  winzWeekly: number | null;
  /** Age in months at the end of the week; null = unknown. */
  ageMonthsAtWeek: number | null;
  /** When the child turns 3, if known. */
  turnsThreeOn: string | null;
  waiver: FeeWaiver | null;
  /** The child's start date, if recorded: booked days before it aren't charged. */
  startsOn?: string | null;
  /** Weekly fees are paused for the whole centre this week (0160): nothing is charged. */
  pause?: { reason: string } | null;
  /** Pauses or waivers couldn't be read, so the fee can't be relied on. */
  feeStateUnavailable?: boolean;
};

/** Where this week's 20 Hours ECE figures come from. */
export type EceSource =
  /** A confirmed allocation, as recorded. */
  | "confirmed"
  /** Worked out from the booked days — not confirmed (an estimate). */
  | "suggested"
  /** Recorded decision: not using 20 Hours ECE at Beach Kids. */
  | "not_using"
  /** Under 3 all week — no 20 Hours ECE. */
  | "none"
  /** No date of birth or age recorded, so nothing can be suggested. */
  | "unknown_age";

export type DayLine = {
  day: Day;
  bookedStart: string | null;
  bookedEnd: string | null;
  /** Hours of the booked session. */
  bookedHours: number;
  /** Hours used for the fee, including any normally charged absence. */
  countedHours: number;
  /** Applied choice, or an absence superseded by positive attendance. */
  absenceCharge?: "charge" | "waive" | "attended";
  /** 20 Hours ECE recorded for this day here (agreement). */
  allocatedHere: number | null;
  allocatedOther: number | null;
  fundedFrom: string | null;
  fundedTo: string | null;
  /** 20 Hours ECE used this day here. */
  fundedHours: number;
  /** Suggested 20 Hours ECE here for this day (only when not confirmed). */
  suggestedHere: number | null;
  /** Hours the family is charged for. */
  chargedHours: number;
  note: string | null;
};

/** "ok": the fee is settled. "estimate": the fee uses a suggested (not yet
 * confirmed) 20 Hours ECE allocation — shown, labelled Estimate, and the
 * family's draft is flagged until it's confirmed. "needs_checking": the
 * fee can't be worked out (e.g. no booked sessions). */
export type FeeStatus = "ok" | "estimate" | "needs_checking";

export type FeeCalc = {
  status: FeeStatus;
  /** Plain-language reasons when not ok. */
  problems: string[];
  feeType: "hourly" | "fixed";
  eceStatus: EceStatus;
  /** Whether 20 Hours ECE needs a decision for this child (aged 3+ or age unknown). */
  eceApplies: boolean;
  /** Where the 20 Hours ECE figures come from. */
  eceSource: EceSource;
  /** An allocation needs confirming against the signed agreement. */
  needsConfirmation: boolean;
  /** Why, in plain words. */
  confirmReason: string | null;
  /** The suggested allocation here (and hours at other services it allows
   * for) — what "Matches signed agreement" would record. */
  suggestion: { here: PerDay<number>; other: PerDay<number> } | null;
  days: DayLine[];
  bookedHours: number;
  countedHours: number;
  fundedHours: number;
  chargedHours: number;
  hourlyRate: number;
  baseFee: number;
  siblingDiscount: number;
  agreementDiscount: number;
  fixedAbsenceDiscount?: number;
  waiverAmount: number;
  /** Things a person should look at before this week's fee is billed. The amount is not changed by these (p210). */
  review?: Array<{ code: "fixed_fee_closed_week"; text: string }>;
  /** The fee not charged because weekly fees are paused (0 otherwise). */
  pauseAmount?: number;
  /** Set when the whole week is free for this child: a centre-wide pause, or a full waiver. */
  noCharge?: NoCharge | null;
  /** Booked (or counted) hours not covered by 20 Hours ECE. */
  remainingHours: number;
  /** Fee for the week before WINZ (an estimate when status is "estimate");
   * null only when it needs checking. */
  feeTotal: number | null;
  winz: number;
  /** What the family pays; null when it needs checking. */
  parentPays: number | null;
  /** Why this week differs from the usual week. */
  differences: string[];
  usedConfirmedHours: boolean;
};

export const ESTIMATE_TEXT = "Estimate — 20 Hours ECE not confirmed yet";

export const round2 = (n: number) => Math.round(n * 100) / 100;
const r2h = (n: number) => Math.round(n * 100) / 100;

/** From this billing week (fees from bookings, stage F2), hours entered for
 * a booked day can add to the booking but never reduce it, and nothing is
 * charged on a day the centre is closed. Charging less is a deliberate
 * choice: a planned absence marked waive, or a fee waiver. Earlier weeks are
 * worked out exactly as before, so their invoices never show as changed. */
export const BOOKED_MINIMUM_FROM = "2026-12-14";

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

const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Which days of the week the child is 3 or older: from the third birthday
 * when the date of birth is known, otherwise from the recorded age (all
 * week). null = age unknown. */
export function eceDays(ctx: Pick<FeeContext, "weekStart" | "ageMonthsAtWeek" | "turnsThreeOn">): PerDay<boolean> | null {
  if (ctx.turnsThreeOn) {
    const out = {} as PerDay<boolean>;
    DAYS.forEach((d, i) => (out[d] = plusDays(ctx.weekStart, i) >= ctx.turnsThreeOn!));
    return out;
  }
  if (ctx.ageMonthsAtWeek === null) return null;
  const yes = ctx.ageMonthsAtWeek >= 36;
  return { mon: yes, tue: yes, wed: yes, thu: yes, fri: yes };
}

/** The suggested 20 Hours ECE here: each booked day (from the third
 * birthday) up to the daily limit, Monday first, until the weekly limit —
 * less any hours recorded at other services. Never more than booked. */
export function suggestAllocation(
  booking: BookingVersion | null,
  eligible: PerDay<boolean>,
  other: PerDay<number | null>,
  settings: Pick<FeeSettings, "ece_daily_max_hours" | "ece_weekly_max_hours">
): PerDay<number> {
  const out = emptyPerDay(0);
  const otherWeek = DAYS.reduce((s, d) => s + (other[d] ?? 0), 0);
  let left = Math.max(0, settings.ece_weekly_max_hours - otherWeek);
  for (const d of DAYS) {
    if (!eligible[d] || !booking) continue;
    const booked = hoursOf(booking.times[d].start, booking.times[d].end);
    const dayRoom = Math.max(0, settings.ece_daily_max_hours - (other[d] ?? 0));
    const h = r2h(Math.max(0, Math.min(booked, dayRoom, left)));
    out[d] = h;
    left = r2h(left - h);
  }
  return out;
}

/** Ways a confirmed allocation no longer fits the booked sessions (e.g.
 * after a day was dropped or shortened) — the only booking changes that
 * mean asking again. */
export function allocationFitProblems(a: FeeAgreement, booking: BookingVersion | null): string[] {
  if (a.ece_status !== "confirmed_allocation") return [];
  const out: string[] = [];
  for (const d of DAYS) {
    const here = a.here[d] ?? 0;
    const booked = booking ? hoursOf(booking.times[d].start, booking.times[d].end) : 0;
    if (here > booked + 1e-9) out.push(`${DAY_LABEL[d]}: ${fmtHours(here)} funded here is more than the ${fmtHours(booked)} booked.`);
    const from = a.funded_from[d];
    const to = a.funded_to[d];
    const bs = booking?.times[d].start;
    const be = booking?.times[d].end;
    if (from && to && bs && be && (minutes(from) < minutes(bs) || minutes(to) > minutes(be))) out.push(`${DAY_LABEL[d]}: the funded times are outside the booked session.`);
  }
  return out;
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
  const absences = week ? ctx.absenceCharges : undefined;
  const waiver = week ? ctx.waiver : null;
  const pause = week ? ctx.pause ?? null : null;
  const applies = eceApplies(ctx);
  const a = agreement;
  const feeType = a?.fee_type ?? "hourly";
  const eceStatus: EceStatus = a?.ece_status ?? "not_verified";
  const eligible = eceDays(ctx);
  const anyEligible = eligible ? DAYS.some((d) => eligible[d]) : false;

  // Where this week's 20 Hours ECE comes from.
  const fit = a ? allocationFitProblems(a, booking) : [];
  let eceSource: EceSource;
  let confirmReason: string | null = null;
  if (eceStatus === "confirmed_not_using") eceSource = "not_using";
  else if (eceStatus === "confirmed_allocation" && fit.length === 0) eceSource = "confirmed";
  else if (!eligible) {
    eceSource = "unknown_age";
    confirmReason = "No date of birth is recorded, so 20 Hours ECE can't be suggested. Add it, or record the signed allocation.";
  } else if (!anyEligible && eceStatus !== "confirmed_allocation") eceSource = "none";
  else {
    eceSource = "suggested";
    confirmReason =
      eceStatus === "confirmed_allocation"
        ? `The booked sessions changed, so the agreed allocation no longer fits (${fit.join(" ")}).`
        : "Suggested from the booked sessions — check it against the signed 20 Hours ECE agreement.";
  }
  const otherRecorded: PerDay<number> = emptyPerDay(0);
  if (a && a.ece_status === "confirmed_allocation") for (const d of DAYS) otherRecorded[d] = a.other[d] ?? 0;
  const suggested = eceSource === "suggested" ? suggestAllocation(booking, eligible!, otherRecorded, settings) : null;
  const allocation = eceSource === "confirmed" && a ? a : null;

  if (week && ctx.absenceChargesUnavailable) problems.push("Planned absences could not be checked. Reload before drafting fees.");
  if (week && ctx.feeStateUnavailable) problems.push("Fee pauses and waivers could not be checked. Reload before drafting fees.");
  if (!a) problems.push("No fee agreement is recorded for this child.");
  if (!booking) problems.push("No booked sessions are recorded.");
  else if (booking.tbc) problems.push("Booked times are marked “to be confirmed”.");

  let openBookedDays = 0;
  const days: DayLine[] = DAYS.map((d, i) => {
    const bookedStart = hhmm(booking?.times[d].start);
    const bookedEnd = hhmm(booking?.times[d].end);
    const bookedHours = hoursOf(bookedStart, bookedEnd);
    const confirmed = actual ? Number(actual[`${d}_hours`]) || 0 : null;
    const absence = absences?.[d];
    const notStarted = week && Boolean(ctx.startsOn) && !hasStarted(ctx.startsOn, addDays(ctx.weekStart, i));
    const openHours = notStarted ? 0 : centre[d] ? openSessionHours(centre[d], bookedStart, bookedEnd) : bookedHours;
    if (openHours > 0) openBookedDays++;
    const absenceCharge = absence && confirmed !== null && confirmed > 0 ? "attended" : openHours > 0 ? absence : undefined;
    const useConfirmed = confirmed !== null && (!absence || confirmed > 0);
    // F2: entered hours only add to the booking; a closed day is never charged.
    const bookedMinimum = week && ctx.weekStart >= BOOKED_MINIMUM_FROM;
    const closedDay = bookedMinimum && centre[d]?.state === "closed";
    let counted = useConfirmed ? (bookedMinimum ? (closedDay ? 0 : Math.max(confirmed, openHours)) : confirmed) : openHours;
    let note: string | null = null;
    if (absenceCharge === "attended") {
      note = `Confirmed attendance of ${fmtHours(confirmed ?? 0)} overrides the planned absence`;
    } else if (useConfirmed && bookedMinimum) {
      if (closedDay) note = `Centre closed — ${centre[d]!.reason} (not charged)`;
      else if (confirmed > openHours + 0.001) note = `Extra hours: ${fmtHours(confirmed)} attended, ${fmtHours(openHours)} booked`;
      else if (confirmed < openHours - 0.001) note = `Booked hours charged (${fmtHours(confirmed)} attended)`;
    } else if (useConfirmed) {
      if (Math.abs(counted - bookedHours) > 0.001) note = `Confirmed attendance: ${fmtHours(counted)}`;
    } else if (notStarted) {
      if (bookedHours > 0) note = notStartedNote(ctx.startsOn!);
    } else if (centre[d]) {
      const day = centre[d]!;
      if (bookedHours > 0) note = day.state === "closed" ? `Centre closed — ${day.reason}` : `Reduced hours — ${day.reason}`;
    }
    if (absenceCharge === "charge" || absenceCharge === "waive") {
      if (absenceCharge === "waive") counted = 0;
      note = `Planned absence — ${absenceCharge === "waive" ? "no charge" : "usual charge"}${note ? ` · ${note}` : ""}`;
    }
    const here = allocation ? allocation.here[d] ?? 0 : null;
    const other = allocation ? allocation.other[d] ?? 0 : suggested ? otherRecorded[d] || null : null;
    const from = allocation ? hhmm(allocation.funded_from[d]) : null;
    const to = allocation ? hhmm(allocation.funded_to[d]) : null;
    let funded = 0;
    if (allocation && here) {
      funded = from && to && !useConfirmed ? Math.min(here, counted, fundedTimeHours(centre[d], from, to, bookedStart, bookedEnd)) : Math.min(here, counted);
    } else if (suggested && suggested[d]) {
      funded = Math.min(suggested[d], counted);
    }
    funded = r2h(funded);
    return {
      day: d,
      bookedStart,
      bookedEnd,
      bookedHours: r2h(bookedHours),
      countedHours: r2h(counted),
      ...(absenceCharge ? { absenceCharge } : {}),
      allocatedHere: here,
      allocatedOther: other,
      fundedFrom: from,
      fundedTo: to,
      fundedHours: funded,
      suggestedHere: suggested ? suggested[d] : null,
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

  // Is the fee settled, an estimate, or impossible to state?
  if (a) {
    // A confirmed allocation that no longer fits the bookings isn't a
    // blocker: a fresh suggestion is shown and confirmation asked again.
    const agreementIssues = agreementProblems(a, booking, settings).filter((p) => !fit.includes(p));
    if (agreementIssues.length) problems.push(...agreementIssues);
  }
  if (feeType === "hourly" && booking && !booking.tbc && bookedHours === 0 && !actual) problems.push("No booked hours are recorded, so there's nothing to charge for.");
  const needsConfirmation = eceSource === "suggested" || eceSource === "unknown_age";
  let status: FeeStatus = problems.length ? "needs_checking" : "ok";
  // Only an hourly fee depends on the allocation; a fixed fee doesn't.
  if (status === "ok" && needsConfirmation && feeType === "hourly") status = "estimate";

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
  // Split a fixed weekly amount equally between open booked days, once,
  // after agreed discounts but before the separate weekly waiver and WINZ.
  const waivedDays = feeType === "fixed" ? days.filter((d) => d.absenceCharge === "waive").length : 0;
  const fixedAbsenceDiscount = waivedDays ? round2(fee * waivedDays / openBookedDays) : 0;
  fee = round2(fee - fixedAbsenceDiscount);
  // A centre-wide pause comes first: nothing is charged, and a waiver for the
  // same week adds nothing on top (the week is never discounted twice).
  const pauseAmount = pause ? fee : 0;
  const waiverAmount = pause ? 0 : waiver ? round2(waiver.kind === "full" ? fee : Math.min(Number(waiver.amount) || 0, fee)) : 0;
  fee = round2(fee - waiverAmount - pauseAmount);
  const noCharge: NoCharge | null = pause ? { kind: "pause", reason: pause.reason, amount: pauseAmount } : waiver?.kind === "full" ? { kind: "waiver", reason: waiver.public_reason?.trim() || null, amount: waiverAmount } : null;

  // A fixed weekly fee is the agreed amount whatever the week holds. When the
  // centre is closed on every day the child is booked, that agreed fee is
  // still charged unless a pause or a waiver says otherwise: it is kept, and
  // flagged so a person decides before it is billed. (Centre policy, not a
  // calculation, decides whether it should be waived.)
  const review: NonNullable<FeeCalc["review"]> = [];
  if (week && status !== "needs_checking" && feeType === "fixed" && fee > 0) {
    const bookedDays = days.filter((d) => d.bookedHours > 0);
    const closedDays = bookedDays.filter((d) => centre[d.day]?.state === "closed");
    if (bookedDays.length > 0 && closedDays.length === bookedDays.length) {
      review.push({ code: "fixed_fee_closed_week", text: `Fixed weekly fee of $${fee.toFixed(2)} in a week the centre is closed on every booked day` });
    }
  }
  const winz = round2(ctx.winzWeekly ?? 0);
  const ok = status !== "needs_checking";

  // What makes this week different from the usual week.
  const differences: string[] = [];
  if (week) {
    for (const l of days) {
      if (l.absenceCharge && l.note) {
        differences.push(`${DAY_LABEL[l.day]}: ${l.note}.`);
      } else if (l.note && Math.abs(l.countedHours - l.bookedHours) > 0.001) {
        const fewer = r2h(l.bookedHours - l.countedHours);
        differences.push(
          `${DAY_LABEL[l.day]}: ${l.note}${feeType === "fixed" ? " (the fixed weekly fee doesn't change)" : fewer > 0 ? ` — ${fmtHours(fewer)} fewer than booked` : ` — ${fmtHours(-fewer)} more than booked`}.`
        );
      }
    }
    if (waivedDays) differences.push(`Fixed fee: ${waivedDays} of ${openBookedDays} open booked ${openBookedDays === 1 ? "day" : "days"} waived (−$${fixedAbsenceDiscount.toFixed(2)}).`);
    if (pause) differences.push(`Fees paused (${pause.reason}): no charge this week.`);
    else if (waiver) differences.push(`Fee ${waiver.kind === "full" ? "waived for this week" : `reduced by a ${waiver.amount !== null ? `$${Number(waiver.amount).toFixed(2)}` : ""} waiver`}: ${waiver.reason}.`);
  }

  return {
    status,
    problems: Array.from(new Set(problems)),
    feeType,
    eceStatus,
    eceApplies: applies,
    eceSource,
    needsConfirmation,
    confirmReason,
    suggestion: suggested ? { here: suggested, other: otherRecorded } : null,
    days,
    bookedHours,
    countedHours,
    fundedHours,
    chargedHours,
    remainingHours: r2h(Math.max(0, countedHours - fundedHours)),
    hourlyRate,
    baseFee,
    siblingDiscount,
    agreementDiscount,
    ...(waivedDays ? { fixedAbsenceDiscount } : {}),
    waiverAmount,
    ...(pause ? { pauseAmount } : {}),
    ...(noCharge ? { noCharge } : {}),
    ...(review.length ? { review } : {}),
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
