// One child's week (p213): the booked days, time away and money for the week
// on show in a child's profile. Pure: every amount comes from the one fee
// calculation (lib/fees/agreement.ts), so the profile, Weekly fees and the
// invoice drafts can never disagree. "What if" previews change only the
// inputs (a day's absence choice, a waiver, the booking in effect) and run
// the same calculation again.

import { calculateFee, DAYS, round2, type BookingVersion, type Day, type FeeAgreement, type FeeCalc, type FeeContext, type FeeWaiver } from "@/lib/fees/agreement";
import { openSessionHours } from "@/lib/centre-days";
import { addDays } from "@/lib/utils";

export type DayChoice = "waive" | "charge";

export type FamilyMember = {
  id: string;
  name: string;
  agreement: FeeAgreement | null;
  booking: BookingVersion | null;
  ctx: FeeContext;
  startsOn: string | null;
  leavesOn: string | null;
};

export type AwayOnDay = {
  id: string;
  /** "waive" = no charge, "charge" = charged as booked, null = recorded without a fee decision. */
  charge: DayChoice | null;
  reason: string;
  note: string | null;
  start: string;
  end: string;
};

export type DayState = "booked" | "away" | "closed" | "not_booked" | "not_started" | "left" | "to_confirm";

export type WeekDay = {
  day: Day;
  date: string;
  state: DayState;
  start: string | null;
  end: string | null;
  /** Hours of the booked session while the centre is open. */
  hours: number;
  closedReason: string | null;
  reducedNote: string | null;
  away: AwayOnDay | null;
  /** From the fee calculation: 20 Hours ECE used and hours charged this day. */
  funded: number;
  charged: number;
  /** Confirmed attendance replaced the absence for the fee. */
  attended: boolean;
};

/** Money for one child for one week. `share` is null when it can't be worked out: never shown as $0. */
export type ChildMoney = {
  id: string;
  name: string;
  status: FeeCalc["status"];
  problems: string[];
  feeType: "hourly" | "fixed";
  feeBeforeWinz: number | null;
  winzOnFile: number | null;
  winzApplied: number;
  share: number | null;
  waived: number;
  noCharge: string | null;
};

export function moneyOf(m: Pick<FamilyMember, "id" | "name">, calc: FeeCalc, winzOnFile: number | null): ChildMoney {
  return {
    id: m.id,
    name: m.name,
    status: calc.status,
    problems: calc.problems,
    feeType: calc.feeType,
    feeBeforeWinz: calc.feeTotal,
    winzOnFile,
    // What the subsidy actually took off this week: never more than the fee, whatever is on file.
    winzApplied: calc.feeTotal === null || calc.parentPays === null ? 0 : round2(Math.max(0, calc.feeTotal - calc.parentPays)),
    share: calc.parentPays,
    waived: round2((calc.waiverAmount ?? 0) + (calc.pauseAmount ?? 0)),
    noCharge: calc.noCharge ? calc.noCharge.reason ?? "No charge" : null,
  };
}

export const calcWeek = (m: FamilyMember, ctx: FeeContext = m.ctx, booking: BookingVersion | null = m.booking) => calculateFee(m.agreement, booking, ctx, "week");
export const calcUsual = (m: FamilyMember, booking: BookingVersion | null = m.booking) => calculateFee(m.agreement, booking, m.ctx, "usual");

/** The family's total for the week from each child's share; null if any child's can't be worked out. */
export function familyTotal(shares: Array<number | null>): number | null {
  if (shares.some((s) => s === null)) return null;
  return round2(shares.reduce<number>((n, s) => n + (s as number), 0));
}

/** The week's five days for one child. */
export function weekDays(m: FamilyMember, calc: FeeCalc, away: AwayOnDay[]): WeekDay[] {
  return DAYS.map((day, i) => {
    const date = addDays(m.ctx.weekStart, i);
    const session = m.booking?.times[day] ?? { start: null, end: null };
    const centre = m.ctx.centre[day];
    const hours = session.start && session.end ? openSessionHours(centre, session.start, session.end) : 0;
    const line = calc.days.find((d) => d.day === day);
    const rec = away.find((a) => a.start <= date && a.end >= date) ?? null;
    const closed = centre?.state === "closed";
    const booked = Boolean(session.start && session.end);
    const state: DayState =
      m.startsOn && m.startsOn > date ? "not_started"
      : m.leavesOn && m.leavesOn < date ? "left"
      : !booked ? "not_booked"
      : closed ? "closed"
      : m.booking?.tbc ? "to_confirm"
      : rec ? "away"
      : "booked";
    return {
      day,
      date,
      state,
      start: session.start,
      end: session.end,
      hours,
      closedReason: closed ? (centre as any).reason || "Closed" : null,
      reducedNote: centre?.state === "reduced" ? "Shorter day" : null,
      away: rec,
      funded: line?.fundedHours ?? 0,
      charged: line?.chargedHours ?? 0,
      attended: line?.absenceCharge === "attended",
    };
  });
}

/** The context with some days' absence choices changed ("remove" clears the choice). */
export function withDayChoices(ctx: FeeContext, changes: Array<{ day: Day; choice: DayChoice | "remove" }>): FeeContext {
  const charges: Partial<Record<Day, DayChoice>> = { ...(ctx.absenceCharges ?? {}) };
  for (const c of changes) {
    if (c.choice === "remove") delete charges[c.day];
    else charges[c.day] = c.choice;
  }
  return { ...ctx, absenceCharges: charges };
}

export function withWaiver(ctx: FeeContext, waiver: FeeWaiver | null): FeeContext {
  return { ...ctx, waiver };
}

/** Why a day's change moves the fee, or doesn't, in one plain sentence. */
export function dayEffectNote(before: FeeCalc, after: FeeCalc, day: Day, choice: DayChoice | "remove", firstName: string): string {
  const b = before.days.find((d) => d.day === day);
  const a = after.days.find((d) => d.day === day);
  if (after.noCharge?.kind === "waiver") return `${firstName}'s whole week is already waived, so only the attendance plan changes.`;
  if (after.noCharge?.kind === "pause") return "Weekly fees are paused this week, so nothing is charged either way.";
  if (choice === "charge") return "Sick days are charged as booked. The regular booking stays in place.";
  if (choice === "remove") return `${firstName} is back on the expected roll for the day, and the day is charged as booked.`;
  if (after.feeType === "fixed") {
    const less = round2((before.feeTotal ?? 0) - (after.feeTotal ?? 0));
    return less > 0 ? `This is a fixed weekly fee. One booked day's share comes off before WINZ.` : "This is a fixed weekly fee, and it stays the same.";
  }
  const bookedH = b?.bookedHours ?? 0;
  const fundedBefore = b?.fundedHours ?? 0;
  const chargedBefore = b?.chargedHours ?? 0;
  const chargedAfter = a?.chargedHours ?? 0;
  const off = round2(before.chargedHours - after.chargedHours);
  const h = (n: number) => `${n % 1 === 0 ? n : n.toFixed(2).replace(/0$/, "")} ${n === 1 ? "hour" : "hours"}`;
  if (off <= 0 && chargedBefore === 0 && fundedBefore > 0) return `All ${h(bookedH)} this day were covered by 20 Hours ECE, so taking the day off leaves the fee unchanged.`;
  if (off <= 0) return "This day wasn't adding to the fee, so the fee is unchanged.";
  if (fundedBefore > 0 && chargedAfter === 0) return `${h(fundedBefore)} this day ${fundedBefore === 1 ? "was" : "were"} covered by 20 Hours ECE. The other ${h(off)} come off the bill before WINZ.`;
  return `${h(off)} come off the bill before WINZ.`;
}

/** A short code for what a preview was based on: a save is refused if this no longer matches. */
export function stamp(parts: Array<string | number | null | undefined>): string {
  let h = 5381;
  const s = parts.map((p) => (p === null || p === undefined ? "~" : String(p))).join("|");
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
