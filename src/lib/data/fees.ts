import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { calculateFee, round2 } from "@/lib/fees/agreement";
import { loadFeeInputs } from "@/lib/data/fee-agreements";
import { startsByWeekEnd } from "@/lib/attending";
import { billedAsWeek, copiedFromWeek } from "@/lib/fee-week-copies";

/** The part of a child's weekly WINZ subsidy that goes against this fee. */
export function winzApplied(winzOnFile: number, feeTotal: number | null): number {
  return Math.round(Math.max(0, Math.min(winzOnFile, feeTotal ?? 0)) * 100) / 100;
}
import type {
  ChildWeeklyFee,
  WeekdayHours,
  FamilyWeeklyFee,
  FamilyWeeklyFeeChild,
  FeeLineDetail,
  FeeSettings,
  WeeklyFeesByFamily,
  WeeklyFeesSummary,
} from "@/lib/types";

/** The client these reads run with. Pages leave it out and get the
 * signed-in user's own session (RLS applies as normal). Only the
 * weekly-invoices cron passes one: it has no session, so it passes its
 * service-role client — without that, RLS hides every child and the cron
 * silently drafts nothing (what happened on Tuesday 8 December 2026). */
export type FeesReadClient = ReturnType<typeof createClient>;

/** The one fee_settings row — seeded with the real numbers from the
 * uploaded fees report (Assumptions tab), editable from Settings. Falls
 * back to those same defaults if the row is somehow missing so the fee
 * calculator never throws over a missing settings row. */
export async function getFeeSettings(client?: FeesReadClient): Promise<FeeSettings> {
  const supabase = client ?? createClient();
  const { data } = await supabase.from("fee_settings").select("*").eq("id", true).maybeSingle();

  return {
    standard_hourly_rate: data?.standard_hourly_rate ?? 7.5,
    sibling_discount_percent: data?.sibling_discount_percent ?? 0.1,
    ece_daily_max_hours: data?.ece_daily_max_hours ?? 6,
    ece_weekly_max_hours: data?.ece_weekly_max_hours ?? 20,
    updated_at: data?.updated_at ?? new Date(0).toISOString(),
  };
}

/** Every active child's fees for the week starting `weekStartDate` (a
 * Monday), from each child's recorded fee agreement (lib/fees/agreement.ts
 * — the same calculation the child's Bookings and Fee settings show).
 * Confirmed attendance is used where it's been entered; otherwise booked
 * hours less any closure (flagged `is_estimated`). A child whose fee is on
 * fee is an estimate (20 Hours ECE not confirmed) is counted and flagged;
 * one that needs checking is never counted as $0 in the totals. */
export async function getWeeklyFeesSummary(weekStartDate: string, client?: FeesReadClient): Promise<WeeklyFeesSummary> {
  return (await weeklyFees(weekStartDate, client)).summary;
}

/** The week's fees once, with the children list they came from (so the
 * family rollup doesn't load and calculate everything a second time). */
async function weeklyFees(weekStartDate: string, client?: FeesReadClient) {
  // The two weeks before Earlydesk's reference week are billed as identical
  // copies of it (see lib/fee-week-copies.ts): everything below is worked
  // out for the reference week, and only the billing dates differ.
  const feesWeek = billedAsWeek(weekStartDate);
  // Fees never show photos, so photo links aren't signed (one less round trip).
  // A child who starts after this week isn't in this week's fees at all;
  // one who starts during it is charged from their start date.
  const children = (await getChildrenList({ status: "active", photos: false }, client)).filter((c) => startsByWeekEnd(c.start_date, feesWeek));
  // The pause is for the billing week itself, even when the fees are a copy of another week's.
  const inputs = await loadFeeInputs(children, feesWeek, client, undefined, { pauseWeek: weekStartDate });

  const fees: ChildWeeklyFee[] = children.map((child) => {
    const input = inputs.byChild.get(child.id)!;
    const calc = calculateFee(input.agreement, input.booking, input.ctx, "week");
    // Attendance uses these hours to prefill the roll. Charging for a booked
    // absence must never put the child back on that roll as present.
    // Hours entered for the week are the attendance record exactly as entered
    // (from 14 Dec the fee can charge more than these: see BOOKED_MINIMUM_FROM).
    const actual = input.ctx.actualHours;
    const hours = Object.fromEntries(
      calc.days.map((d) => [`${d.day}_hours`, actual ? Number(actual[`${d.day}_hours` as keyof WeekdayHours]) || 0 : d.absenceCharge === "charge" ? 0 : d.countedHours]),
    ) as unknown as WeekdayHours;
    return {
      child_id: child.id,
      full_name: child.full_name,
      room_name: child.room_name,
      room_color: child.room_color,
      hours,
      weekly_hours: round2(Object.values(hours).reduce((sum, h) => sum + h, 0)),
      ece_free_hours: calc.fundedHours,
      chargeable_hours: calc.chargedHours,
      hourly_rate: calc.hourlyRate,
      base_fee: calc.baseFee,
      sibling_discount_amount: calc.siblingDiscount,
      fee_total: calc.feeTotal ?? 0,
      is_special_override: calc.feeType === "fixed",
      // WINZ applied to this fee: never more than the fee itself, so that
      // fee = WINZ + what the family pays. Any more on file is kept separately.
      winz_payment: calc.status !== "needs_checking" ? winzApplied(calc.winz, calc.feeTotal) : 0,
      winz_on_file: calc.winz,
      parent_pays: calc.parentPays ?? 0,
      is_estimated: !input.ctx.actualHours,
      fee_status: calc.status,
      fee_problems: calc.problems,
      ece_status: calc.eceStatus,
      calc,
      ...(calc.noCharge ? { no_charge: calc.noCharge } : {}),
      ...(calc.review?.length ? { review: calc.review.map((r) => r.text) } : {}),
    };
  });

  // Estimates are counted (labelled as such); only "needs checking" is left out.
  const ok = fees.filter((f) => f.fee_status !== "needs_checking");
  const summary: WeeklyFeesSummary = {
    weekStartDate,
    copiedFrom: copiedFromWeek(weekStartDate),
    hasAnyHoursEntered: inputs.hasAnyHoursEntered,
    closures: { days: inputs.centre, complete: inputs.closuresComplete },
    children: fees,
    agreementsReady: inputs.agreementsReady,
    pause: inputs.pause ?? null,
    pauseReady: inputs.pauseReady,
    feeStateComplete: inputs.feeStateComplete,
    totalFees: ok.reduce((sum, f) => sum + f.fee_total, 0),
    totalWinz: ok.reduce((sum, f) => sum + f.winz_payment, 0),
    totalParentPays: ok.reduce((sum, f) => sum + f.parent_pays, 0),
  };
  return { summary, children };
}

/** The same week's fees as getWeeklyFeesSummary, rolled up to one total per
 * family (bill payer) instead of one row per child — this is the number
 * that would actually go on an invoice, before any sending or Xero
 * machinery exists. ChildWeeklyFee doesn't carry bill-payer info, so this
 * independently loads the active children list (which does) and joins the
 * two by child_id, the same "join two independently-fetched collections"
 * approach already used for the attendance roll. Children with no bill
 * payer set are returned separately under unassignedChildren rather than
 * silently folded into a family or dropped from the totals. */
export async function getWeeklyFeesByFamily(weekStartDate: string, client?: FeesReadClient): Promise<WeeklyFeesByFamily> {
  return (await getWeeklyFeesWithFamilies(weekStartDate, client)).byFamily;
}

/** Both views of the week from ONE load and calculation — Finance → Fees
 * needs the per-child detail and the family totals together. */
export async function getWeeklyFeesWithFamilies(weekStartDate: string, client?: FeesReadClient): Promise<{ summary: WeeklyFeesSummary; byFamily: WeeklyFeesByFamily }> {
  // Family emails are read at the same time as the fees, not afterwards.
  const emailsP = (client ?? createClient()).from("bill_payers").select("id, email");
  const { summary, children } = await weeklyFees(weekStartDate, client);

  const billPayerByChildId = new Map(
    children.map((c) => [c.id, { bill_payer_id: c.bill_payer_id, bill_payer_name: c.bill_payer_name }])
  );

  const familiesById = new Map<string, FamilyWeeklyFee>();
  const unassignedChildren: FamilyWeeklyFeeChild[] = [];

  summary.children.forEach((fee) => {
    const line: FamilyWeeklyFeeChild = {
      child_id: fee.child_id,
      full_name: fee.full_name,
      room_name: fee.room_name,
      room_color: fee.room_color,
      fee_total: fee.fee_total,
      winz_payment: fee.winz_payment,
      parent_pays: fee.parent_pays,
      is_estimated: fee.is_estimated,
      fee_status: fee.fee_status,
      fee_problems: fee.fee_problems,
      fee_detail: feeLineDetail(fee),
      ...(fee.no_charge ? { no_charge: fee.no_charge } : {}),
      ...(fee.review?.length ? { review: fee.review } : {}),
    };
    const held = fee.fee_status === "needs_checking";
    // Nothing is charged for a no-fee week, so an unconfirmed 20 Hours ECE
    // estimate behind it doesn't hold the family's invoice.
    const estimate = fee.fee_status === "estimate" && !fee.no_charge;

    const billPayer = billPayerByChildId.get(fee.child_id);
    if (!billPayer?.bill_payer_id) {
      unassignedChildren.push(line);
      return;
    }

    let family = familiesById.get(billPayer.bill_payer_id);
    if (!family) {
      family = {
        bill_payer_id: billPayer.bill_payer_id,
        bill_payer_name: billPayer.bill_payer_name ?? "Unnamed bill payer",
        bill_payer_email: null,
        children: [],
        totalFeeTotal: 0,
        totalWinz: 0,
        totalParentPays: 0,
        isEstimated: false,
        heldChildren: [],
        estimateChildren: [],
      };
      familiesById.set(billPayer.bill_payer_id, family);
    }
    // A fee that needs checking is never added in as $0 — the invoice waits.
    if (held) {
      family.heldChildren!.push(line);
      return;
    }
    // An estimate is included, and the draft is flagged until confirmed.
    if (estimate) family.estimateChildren!.push(line);
    family.children.push(line);
    family.totalFeeTotal += line.fee_total;
    family.totalWinz += line.winz_payment;
    family.totalParentPays += line.parent_pays;
    family.isEstimated = family.isEstimated || line.is_estimated;
  });

  // Fill in each family's email in one batched query, same reasoning as the
  // WINZ-payment batch above — avoids a query per family.
  const billPayerIds = Array.from(familiesById.keys());
  if (billPayerIds.length > 0) {
    const { data: billPayerRows } = await emailsP;
    (billPayerRows ?? []).forEach((row) => {
      const family = familiesById.get(row.id);
      if (family) family.bill_payer_email = row.email;
    });
  }

  const families = Array.from(familiesById.values()).sort((a, b) => a.bill_payer_name.localeCompare(b.bill_payer_name));

  const byFamily: WeeklyFeesByFamily = {
    weekStartDate,
    hasAnyHoursEntered: summary.hasAnyHoursEntered,
    closures: summary.closures,
    families,
    unassignedChildren,
    agreementsReady: summary.agreementsReady,
    pause: summary.pause ?? null,
    pauseReady: summary.pauseReady,
    feeStateComplete: summary.feeStateComplete,
    totalParentPays: families.reduce((sum, f) => sum + f.totalParentPays, 0) +
      unassignedChildren.reduce((sum, c) => sum + c.parent_pays, 0),
  };
  return { summary, byFamily };
}

/** The breakdown kept with an invoice line: hours, 20 Hours ECE, rate and
 * discounts as they were when the line was made. None when the fee needs
 * checking (there's nothing reliable to record). */
export function feeLineDetail(fee: ChildWeeklyFee): FeeLineDetail | null {
  const c = fee.calc;
  if (!c || c.status === "needs_checking" || c.feeTotal === null) return null;
  const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  return {
    v: 1,
    basis: c.feeType,
    booked_hours: r2(c.countedHours),
    ece_hours: r2(c.fundedHours),
    charged_hours: r2(c.chargedHours),
    hourly_rate: r2(c.hourlyRate),
    base_fee: r2(c.baseFee),
    sibling_discount: r2(c.siblingDiscount),
    // A whole-week waiver is shown on its own line (below), never folded into the discounts as well.
    other_discounts: r2(c.agreementDiscount + (c.fixedAbsenceDiscount ?? 0) + (c.noCharge ? 0 : c.waiverAmount)),
    fee_total: r2(c.feeTotal),
    ...(r2(c.winz) > 0 ? { winz_on_file: r2(c.winz) } : {}),
    ...(chargedDays(c) ? { days: chargedDays(c)! } : {}),
    ...(c.noCharge ? { waived: { amount: r2(c.noCharge.amount), reason: c.noCharge.reason, kind: c.noCharge.kind } } : {}),
  };
}

/** The hours charged each weekday, for "Booked hours: Mon 7.5 h, …" on invoices. */
function chargedDays(c: NonNullable<ChildWeeklyFee["calc"]>): FeeLineDetail["days"] | null {
  const days = (c.days ?? []).filter((d) => (Number(d.countedHours) || 0) > 0);
  return days.length ? Object.fromEntries(days.map((d) => [d.day, Math.round(Number(d.countedHours) * 100) / 100])) : null;
}
