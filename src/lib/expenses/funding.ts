// Finance → Funding: Ministry of Education funding periods. Pure and
// client-safe. Dates follow the ECE Funding Handbook: payments on the
// first working day of March, July and November; each pays an advance for
// the next four months plus a wash-up for an earlier four.

export type FundingPartKind = "moe_advance" | "moe_washup" | "moe_deduction" | "equity" | "other_moe";

export const FUNDING_PART_KINDS: Array<{ key: FundingPartKind; label: string; sign: 1 | -1 }> = [
  { key: "moe_advance", label: "MOE advance funding", sign: 1 },
  { key: "moe_washup", label: "Wash-up payment", sign: 1 },
  { key: "moe_deduction", label: "Wash-up deduction", sign: -1 },
  { key: "equity", label: "Equity funding", sign: 1 },
  { key: "other_moe", label: "Other Ministry funding", sign: 1 },
];

export function partLabel(k: string): string {
  return FUNDING_PART_KINDS.find((x) => x.key === k)?.label ?? k;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** What the parts add up to: everything paid, less deductions. */
export function partsTotal(parts: Array<{ kind: string; amount: number }>): number {
  return round2(parts.reduce((s, p) => s + (FUNDING_PART_KINDS.find((k) => k.key === p.kind)?.sign ?? 1) * p.amount, 0));
}

function iso(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

/** First Monday–Friday of a month (none of March, July or November starts
 * on a public holiday). The Ministry's own published date always wins. */
export function firstWorkingDay(year: number, month: number): string {
  for (let d = 1; d <= 7; d++) {
    const w = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (w !== 0 && w !== 6) return iso(year, month, d);
  }
  return iso(year, month, 1);
}

export const PAYMENT_MONTHS = [3, 7, 11];

/** The four-month period starting in a payment month. */
export function periodStarting(year: number, month: number): { label: string; period_start: string; period_end: string; payment_date: string; next_payment_date: string } {
  if (!PAYMENT_MONTHS.includes(month)) throw new Error("Funding periods start in March, July or November.");
  const endMonth = month + 3 > 12 ? month + 3 - 12 : month + 3;
  const endYear = month + 3 > 12 ? year + 1 : year;
  const nextMonth = month + 4 > 12 ? month + 4 - 12 : month + 4;
  const nextYear = month + 4 > 12 ? year + 1 : year;
  const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  const name = (y: number, m: number) => new Intl.DateTimeFormat("en-NZ", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  return {
    label: `${name(year, month)} to ${name(endYear, endMonth)}`,
    period_start: iso(year, month, 1),
    period_end: iso(endYear, endMonth, lastDay),
    payment_date: firstWorkingDay(year, month),
    next_payment_date: firstWorkingDay(nextYear, nextMonth),
  };
}

export type DepositCandidate = { id: string; date: string; amount: number; payerName: string | null; reference: string | null; usedBy: string | null };

/** Incoming bank transactions that could be the funding payment: within a
 * week either side of the payment date, Ministry-looking payers first,
 * then largest. Only a suggestion — a person confirms which it is. */
export function rankDeposits(paymentDate: string, rows: DepositCandidate[]): Array<DepositCandidate & { ministry: boolean }> {
  const t = Date.parse(`${paymentDate}T00:00:00Z`);
  return rows
    .filter((r) => Math.abs(Date.parse(`${r.date}T00:00:00Z`) - t) <= 7 * 86400000)
    .map((r) => ({ ...r, ministry: /\b(moe|ministry|education|bulk grant)\b/i.test(`${r.payerName ?? ""} ${r.reference ?? ""}`) }))
    .sort((a, b) => Number(b.ministry) - Number(a.ministry) || b.amount - a.amount)
    .slice(0, 8);
}

/** Days from one date to another (whole days, NZ dates). */
export function daysUntil(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}
