// Pay parity starting figures (0119): what an admin enters, checked. Pure.
import { isIsoDate } from "@/lib/payroll/smartly";

export type BalanceSource = "signed_confirmation" | "pay_parity_agreement" | "employment_agreement" | "payroll" | "manual" | "step_change";

export const SOURCE_LABEL: Record<BalanceSource, string> = {
  signed_confirmation: "Signed hours confirmation",
  pay_parity_agreement: "Pay parity agreement",
  employment_agreement: "Employment agreement",
  payroll: "Payroll records",
  manual: "Other (see evidence)",
  step_change: "Recorded step change",
};

export type BalanceInput = {
  step: number;
  onStepSince: string | null;
  hoursTowardsNext: number;
  asAt: string;
  countPartWeek: boolean;
  source: BalanceSource;
  evidence: string;
};

/** What an admin can choose for a starting figure (a step change is recorded separately). */
export const SOURCES: BalanceSource[] = ["signed_confirmation", "pay_parity_agreement", "employment_agreement", "payroll", "manual"];

export function balanceProblems(b: BalanceInput, top: number, today: string): string[] {
  const e: string[] = [];
  if (!Number.isInteger(b.step) || b.step < 1 || b.step > 11) e.push("Choose a step from 1 to 11.");
  else if (b.step > top) e.push(`Step ${b.step} is above the top step (${top}) for this qualification group.`);
  if (!isIsoDate(b.asAt)) e.push("Enter the date the hours are as at.");
  else if (b.asAt > today) e.push("The as-at date can't be in the future.");
  if (b.onStepSince && !isIsoDate(b.onStepSince)) e.push("The 'on this step since' date isn't valid.");
  if (b.onStepSince && isIsoDate(b.asAt) && b.onStepSince > b.asAt) e.push("'On this step since' can't be after the as-at date.");
  if (!Number.isFinite(b.hoursTowardsNext) || b.hoursTowardsNext < 0 || b.hoursTowardsNext > 9999) e.push("Enter the hours towards the next step (0 or more).");
  if (!SOURCES.includes(b.source)) e.push("Choose where the figure comes from.");
  if ((b.evidence ?? "").length > 500) e.push("The evidence note can be up to 500 characters.");
  return e;
}

