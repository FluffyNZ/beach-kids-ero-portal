// Fees before Earlydesk (Discover), for FamilyBoost only.
//
// Ethan (14 Dec 2026): Discover's records for 1 October – 22 November 2026
// aren't reliable, so each current child's fees for those weeks are worked
// out from their CURRENT arrangements (booked days and hours, hourly rate or
// fixed fee, 20 Hours ECE, discounts, WINZ), applied back to 1 October, with
// their real start date and the centre's closures for each week. Nothing is
// written to their fee arrangements, bookings, attendance or 20 Hours ECE
// records: the estimate is stored on its own (familyboost_historical_fees,
// 0107), never touches invoices, balances, reminders or Xero, and only goes
// on a FamilyBoost statement once Ethan has confirmed it.

import type { DayLine, FeeCalc } from "@/lib/fees/agreement";

export const HISTORICAL_PERIOD = {
  /** The first day of the October–December 2026 FamilyBoost quarter. */
  from: "2026-10-01",
  /** The last day before Earlydesk's first billed week (23 November 2026). */
  to: "2026-11-22",
} as const;

export type HistoricalStatus = "estimate" | "confirmed" | "excluded";

export type HistoricalAmounts = {
  /** The days of this week that count (inside the period). */
  periodStart: string;
  periodEnd: string;
  /** Childcare fees before discounts and WINZ (after 20 Hours ECE, which is never charged). */
  fees: number;
  /** Sibling and agreed discounts, and any fee waiver. */
  discounts: number;
  /** WINZ Childcare Subsidy applied to the fee. */
  winz: number;
  /** What the family was required to pay: fees − discounts − WINZ. */
  net: number;
  /** Share of the week inside the period (1 = the whole week). */
  share: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const DAYS: Array<DayLine["day"]> = ["mon", "tue", "wed", "thu", "fri"];
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * One week's FamilyBoost figures from the fee calculation. A week that
 * starts before (or ends after) the period counts only its days inside it:
 * an hourly fee by the hours charged on those days, a fixed fee by the
 * booked days.
 */
export function historicalAmounts(calc: Pick<FeeCalc, "feeType" | "baseFee" | "siblingDiscount" | "agreementDiscount" | "waiverAmount" | "feeTotal" | "winz" | "days">, weekStart: string, from: string, to: string): HistoricalAmounts | null {
  if (calc.feeTotal === null) return null;
  const dates = DAYS.map((_, i) => addDays(weekStart, i));
  const inside = dates.map((d) => d >= from && d <= to);
  if (!inside.some(Boolean)) return null;
  const byDay = (f: (l: DayLine) => number, onlyInside: boolean) => calc.days.reduce((n, l) => n + (onlyInside && !inside[DAYS.indexOf(l.day)] ? 0 : f(l)), 0);
  let share = 1;
  if (!inside.every(Boolean)) {
    if (calc.feeType === "fixed") {
      const booked = byDay((l) => (l.bookedHours > 0 ? 1 : 0), false);
      share = booked ? byDay((l) => (l.bookedHours > 0 ? 1 : 0), true) / booked : 0;
    } else {
      const charged = byDay((l) => l.chargedHours, false);
      share = charged ? byDay((l) => l.chargedHours, true) / charged : 0;
    }
  }
  const gross = calc.feeType === "fixed" ? calc.feeTotal + calc.agreementDiscount + calc.waiverAmount : calc.baseFee;
  const fees = round2(gross * share);
  const discounts = round2((calc.feeType === "fixed" ? calc.agreementDiscount + calc.waiverAmount : calc.siblingDiscount + calc.agreementDiscount + calc.waiverAmount) * share);
  const fee = round2(fees - discounts);
  const winz = round2(Math.min(Math.max(0, calc.winz), calc.feeTotal) * share);
  const net = round2(Math.max(0, fee - winz));
  const first = inside.indexOf(true);
  const last = inside.lastIndexOf(true);
  return { periodStart: dates[first], periodEnd: dates[last], fees, discounts, winz: round2(fee - net), net, share: Math.round(share * 1000) / 1000 };
}

export type HistoricalRow = {
  id: string;
  childId: string;
  childName: string;
  billPayerId: string;
  weekStart: string;
  periodStart: string;
  periodEnd: string;
  fees: number;
  discounts: number;
  winz: number;
  net: number;
  status: HistoricalStatus;
  edited: boolean;
  note: string | null;
  basis: Record<string, unknown> | null;
};

export type HistoricalChildSummary = {
  childId: string;
  childName: string;
  weeks: number;
  fees: number;
  discounts: number;
  winz: number;
  net: number;
  /** "confirmed" only when every week is confirmed (or excluded). */
  status: "estimate" | "confirmed" | "mixed";
  rows: HistoricalRow[];
};

export function summariseChild(rows: HistoricalRow[]): HistoricalChildSummary {
  const counted = rows.filter((r) => r.status !== "excluded");
  const sum = (f: (r: HistoricalRow) => number) => round2(counted.reduce((n, r) => n + f(r), 0));
  const confirmed = rows.filter((r) => r.status !== "estimate").length;
  return {
    childId: rows[0].childId,
    childName: rows[0].childName,
    weeks: counted.length,
    fees: sum((r) => r.fees),
    discounts: sum((r) => r.discounts),
    winz: sum((r) => r.winz),
    net: sum((r) => r.net),
    status: confirmed === rows.length ? "confirmed" : confirmed === 0 ? "estimate" : "mixed",
    rows: [...rows].sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1)),
  };
}

/** Checks an edited week: amounts can't be negative and must add up. */
export function checkAmounts(a: { fees: number; discounts: number; winz: number }): { ok: true; net: number } | { ok: false; error: string } {
  for (const [k, v] of Object.entries(a)) if (!Number.isFinite(v) || v < 0) return { ok: false, error: `Enter a ${k === "fees" ? "fee" : k === "winz" ? "WINZ amount" : "discount"} of $0.00 or more.` };
  const net = round2(a.fees - a.discounts - a.winz);
  if (net < 0) return { ok: false, error: "Discounts and WINZ can't be more than the fees." };
  return { ok: true, net };
}
