// Pay parity (0119): qualification groups and salary scales. Pure and
// client-safe. Rates are data (pay_parity_scale_rates), never constants here.
// Source: Ministry of Education ECE Funding Handbook 3-B-2 and Appendix 4.

export type QualificationGroup = "P1" | "P2" | "P3" | "P3+" | "P4" | "P5";
export type FundingLevel = "base" | "parity" | "extended_parity" | "full_parity";

export const QUALIFICATION_GROUPS: Array<{ key: QualificationGroup; label: string; entry: number; max: number }> = [
  { key: "P1", label: "P1", entry: 1, max: 10 },
  { key: "P2", label: "P2", entry: 1, max: 10 },
  { key: "P3", label: "P3 — e.g. a Bachelor of Teaching (ECE)", entry: 1, max: 10 },
  { key: "P3+", label: "P3+ — P3 and a Level 7 subject qualification, or an honours teaching degree", entry: 3, max: 11 },
  { key: "P4", label: "P4 — Level 8, two Level 7 qualifications, or a Master of Teaching", entry: 4, max: 11 },
  { key: "P5", label: "P5 — Level 9", entry: 5, max: 11 },
];

export const FUNDING_LEVEL_LABEL: Record<FundingLevel, string> = {
  base: "Base",
  parity: "Parity (Steps 1–6)",
  extended_parity: "Extended Parity",
  full_parity: "Full Parity",
};

/** The highest step for a qualification group (Steps 1–6 only on Parity). */
export function maxStep(group: QualificationGroup | null | undefined, level: FundingLevel = "full_parity"): number {
  const g = QUALIFICATION_GROUPS.find((q) => q.key === group);
  const top = g ? g.max : 10;
  return level === "parity" ? Math.min(top, 6) : level === "base" ? 1 : top;
}

export type ScaleRate = { scale: FundingLevel; step: string; annualSalary: number; effectiveFrom: string };

/** Ministry hourly equivalent: annual salary ÷ 2,080, to the cent. */
export const hourlyFromAnnual = (annual: number) => Math.round((annual / 2080) * 100) / 100;

/** The minimum for a step on a date: the latest rate in force then. */
export function rateOn(rates: ScaleRate[], scale: FundingLevel, step: number | string, date: string): { annual: number; hourly: number; effectiveFrom: string } | null {
  const r = rates
    .filter((x) => x.scale === scale && x.step === String(step) && x.effectiveFrom <= date)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  return r ? { annual: r.annualSalary, hourly: hourlyFromAnnual(r.annualSalary), effectiveFrom: r.effectiveFrom } : null;
}

/** The step a pay rate meets (the highest step at or below it), for checking. */
export function stepForRate(rates: ScaleRate[], scale: FundingLevel, hourly: number, date: string): number | null {
  let best: number | null = null;
  for (let s = 1; s <= 11; s++) {
    const r = rateOn(rates, scale, s, date);
    if (r && hourly + 0.005 >= r.hourly) best = s;
  }
  return best;
}
