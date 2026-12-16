// Finance → Funding dashboard (Stage 3). Pure and client-safe: periods,
// which money in counts as income, spending totals, buckets for the charts,
// and the projection. Only money a person has decided about counts:
//   - Funding: a deposit confirmed on the Funding page (or Ministry funding
//     entered by hand in Finance → Income, unless it's the same deposit);
//   - Parent fees: payments approved in Fees → Match payments, and card
//     payments confirmed by Stripe;
//   - WINZ: payments recorded as WINZ in Match payments;
//   - Other income: income marked received in Finance → Income.
// Everything else that came in is listed as "not counted", never guessed.

import { round2 } from "@/lib/expenses/funding";

export type IncomeSource = "funding" | "fees" | "winz" | "other";
export const INCOME_SOURCES: Array<{ key: IncomeSource; label: string }> = [
  { key: "funding", label: "Funding" },
  { key: "fees", label: "Parent fees" },
  { key: "winz", label: "WINZ" },
  { key: "other", label: "Other income" },
];

export type DashPeriodKey = "week" | "month" | "funding" | "fy" | "custom";
export const DASH_PERIODS: Array<{ key: DashPeriodKey; label: string }> = [
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "funding", label: "This funding period" },
  { key: "fy", label: "This financial year" },
  { key: "custom", label: "Choose dates" },
];

export type DashPeriod = { key: DashPeriodKey; start: string; end: string; label: string };

const DAY = 86400000;
const isDate = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
};
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
export function mondayOf(d: string): string {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return addDays(d, w === 0 ? -6 : 1 - w);
}
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
function monthEnd(d: string): string {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function addMonths(d: string, n: number): string {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}
const MONTH = new Intl.DateTimeFormat("en-NZ", { month: "short", timeZone: "UTC" });
const DAYMON = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", timeZone: "UTC" });
export const monthLabel = (d: string) => MONTH.format(new Date(`${d}T00:00:00Z`));
export const dayLabel = (d: string) => DAYMON.format(new Date(`${d}T00:00:00Z`));

/** The dates a period key covers. "funding" uses the funding period that
 * includes today (from Finance → Funding), else the Ministry's round. */
export function resolveDashPeriod(
  key: string | undefined,
  today: string,
  opts: { funding?: { start: string; end: string; label: string } | null; from?: string; to?: string } = {}
): DashPeriod {
  const k = (DASH_PERIODS.some((p) => p.key === key) ? key : "funding") as DashPeriodKey;
  if (k === "week") {
    const s = mondayOf(today);
    return { key: k, start: s, end: addDays(s, 6), label: "This week" };
  }
  if (k === "month") return { key: k, start: monthStart(today), end: monthEnd(today), label: "This month" };
  if (k === "fy") {
    const y = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) >= 4 ? 0 : 1);
    return { key: k, start: `${y}-04-01`, end: `${y + 1}-03-31`, label: `${y}–${String(y + 1).slice(2)} financial year` };
  }
  if (k === "custom" && isDate(opts.from) && isDate(opts.to) && opts.from <= opts.to && daysBetween(opts.from, opts.to) <= 731) {
    return { key: k, start: opts.from, end: opts.to, label: "Dates you chose" };
  }
  if (k === "custom") return resolveDashPeriod("funding", today, opts);
  if (opts.funding) return { key: "funding", start: opts.funding.start, end: opts.funding.end, label: opts.funding.label };
  // The Ministry's rounds: Mar–Jun, Jul–Oct, Nov–Feb.
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const [sy, sm] = m >= 3 && m <= 6 ? [y, 3] : m >= 7 && m <= 10 ? [y, 7] : m >= 11 ? [y, 11] : [y - 1, 11];
  const start = `${sy}-${String(sm).padStart(2, "0")}-01`;
  return { key: "funding", start, end: monthEnd(addMonths(start, 3)), label: "This funding round" };
}

// ---------------------------------------------------------------------------
// Money in

export type BankIn = { id: string; date: string; amount: number; payer: string | null; reference: string | null; state: string; notFeesReason: string | null; isTransfer: boolean };
export type IncomeRow = { id: string; date: string; amount: number; source: string; payer: string | null; description: string | null };
export type CardPayment = { id: string; date: string; amount: number };
export type CountedIn = { id: string; date: string; amount: number; source: IncomeSource; payer: string | null; via: string };
export type NotCountedIn = { id: string; date: string; amount: number; payer: string | null; why: string };

export const WINZ = "WINZ subsidy payment";

export function classifyMoneyIn(args: {
  bankIn: BankIn[];
  /** Unmatched bank-statement CSV lines (money in). */
  csvIn?: Array<{ id: string; date: string; amount: number; payer: string | null }>;
  /** Deposits confirmed as funding on the Funding page. */
  fundingReceiptIds: Set<string>;
  /** Income marked received in Finance → Income. */
  incomeRows: IncomeRow[];
  /** Bank payment id → income row id, where a Match payments approval links them. */
  linkedIncome: Map<string, string>;
  cardPayments?: CardPayment[];
}): { counted: CountedIn[]; notCounted: NotCountedIn[]; sameMoney: Array<{ incomeId: string; receiptId: string }> } {
  const counted: CountedIn[] = [];
  const notCounted: NotCountedIn[] = [];
  const sameMoney: Array<{ incomeId: string; receiptId: string }> = [];
  const incomeById = new Map(args.incomeRows.map((r) => [r.id, r]));
  const usedIncome = new Set<string>();
  const incomeSource = (r: IncomeRow): IncomeSource => (r.source === "moe_funding" ? "funding" : "other");

  for (const r of args.bankIn) {
    if (args.fundingReceiptIds.has(r.id)) {
      counted.push({ id: r.id, date: r.date, amount: r.amount, source: "funding", payer: r.payer, via: "Confirmed on the Funding page" });
      continue;
    }
    const linked = args.linkedIncome.get(r.id);
    if (r.state === "approved" && linked && incomeById.has(linked)) {
      const inc = incomeById.get(linked)!;
      usedIncome.add(linked);
      sameMoney.push({ incomeId: linked, receiptId: r.id });
      counted.push({ id: r.id, date: r.date, amount: r.amount, source: incomeSource(inc), payer: r.payer, via: "Matched to income in Match payments" });
      continue;
    }
    if (r.state === "approved") {
      counted.push({ id: r.id, date: r.date, amount: r.amount, source: "fees", payer: r.payer, via: "Approved in Match payments" });
      continue;
    }
    if (r.state === "not_fees" && r.notFeesReason === WINZ) {
      counted.push({ id: r.id, date: r.date, amount: r.amount, source: "winz", payer: r.payer, via: "Recorded as WINZ in Match payments" });
      continue;
    }
    notCounted.push({
      id: r.id,
      date: r.date,
      amount: r.amount,
      payer: r.payer,
      why: r.isTransfer ? "Transfer between accounts" : r.state === "not_fees" ? `Marked not fees${r.notFeesReason ? `: ${r.notFeesReason}` : ""}` : r.state === "pending" ? "Not decided in Match payments" : "Not counted in Match payments",
    });
  }
  for (const l of args.csvIn ?? []) notCounted.push({ id: l.id, date: l.date, amount: l.amount, payer: l.payer, why: "Bank statement line, not in Xero" });

  // Hand-entered income: a Ministry payment that's the same as a confirmed
  // deposit (same amount, within a week) is the same money: counted once.
  const funding = counted.filter((c) => c.source === "funding" && args.fundingReceiptIds.has(c.id));
  for (const r of args.incomeRows) {
    if (usedIncome.has(r.id)) continue;
    if (r.source === "moe_funding") {
      const dup = funding.find((f) => Math.abs(f.amount - r.amount) < 0.005 && Math.abs(daysBetween(f.date, r.date)) <= 7);
      if (dup) {
        sameMoney.push({ incomeId: r.id, receiptId: dup.id });
        continue;
      }
    }
    counted.push({ id: r.id, date: r.date, amount: r.amount, source: incomeSource(r), payer: r.payer, via: "Entered in Finance → Income" });
  }
  for (const c of args.cardPayments ?? []) counted.push({ id: c.id, date: c.date, amount: c.amount, source: "fees", payer: null, via: "Card payment (Stripe)" });
  return { counted, notCounted, sameMoney };
}

// ---------------------------------------------------------------------------
// Spending

export type SpendItem = {
  date: string;
  amount: number;
  status: "awaiting" | "approved" | "excluded";
  /** GST on the whole payment, from Xero; null = not known (e.g. a CSV line). */
  gst: number | null;
  categoryId: string | null;
  parts: Array<{ categoryId: string; roomId: string | null; amount: number; gst: number | null }>;
};

export type GstMode = "incl" | "excl";

/** A payment's (or part's) amount in the chosen GST mode. Unknown GST stays
 * as paid. */
export const inMode = (amount: number, gst: number | null, mode: GstMode) => (mode === "excl" && gst !== null ? amount - gst : amount);

/** The parts an approved payment counts as (one part when it was approved
 * before splits existed). */
export function partsOf(i: SpendItem): SpendItem["parts"] {
  if (i.parts.length) return i.parts;
  return i.categoryId ? [{ categoryId: i.categoryId, roomId: null, amount: i.amount, gst: i.gst }] : [];
}

export type SpendTotals = { approved: number; approvedCount: number; awaiting: number; awaitingCount: number; excluded: number; excludedCount: number; gstUnknown: number };

export function spendTotals(items: SpendItem[], mode: GstMode): SpendTotals {
  const t: SpendTotals = { approved: 0, approvedCount: 0, awaiting: 0, awaitingCount: 0, excluded: 0, excludedCount: 0, gstUnknown: 0 };
  for (const i of items) {
    if (i.status === "approved") {
      for (const p of partsOf(i)) t.approved += inMode(p.amount, p.gst, mode);
      t.approvedCount++;
      if (partsOf(i).some((p) => p.gst === null)) t.gstUnknown++;
    } else if (i.status === "excluded") {
      t.excluded += i.amount;
      t.excludedCount++;
    } else {
      t.awaiting += inMode(i.amount, i.gst, mode);
      t.awaitingCount++;
    }
  }
  t.approved = round2(t.approved);
  t.awaiting = round2(t.awaiting);
  t.excluded = round2(t.excluded);
  return t;
}

export type Bar = { key: string; label: string; value: number };

/** Approved spending by top-level category, largest first. */
export function spendByCategory(items: SpendItem[], names: Map<string, string>, mode: GstMode): Bar[] {
  const m = new Map<string, number>();
  for (const i of items) if (i.status === "approved") for (const p of partsOf(i)) m.set(p.categoryId, (m.get(p.categoryId) ?? 0) + inMode(p.amount, p.gst, mode));
  return Array.from(m.entries())
    .map(([k, v]) => ({ key: k, label: names.get(k) ?? "Unknown category", value: round2(v) }))
    .filter((b) => b.value !== 0)
    .sort((a, b) => b.value - a.value);
}

/** Approved spending by room; Centre = not one room. Every room is listed,
 * in roster order, even at $0. */
export function spendByRoom(items: SpendItem[], rooms: Array<{ id: string; name: string }>, mode: GstMode): Bar[] {
  const m = new Map<string, number>();
  for (const i of items) if (i.status === "approved") for (const p of partsOf(i)) m.set(p.roomId ?? "centre", (m.get(p.roomId ?? "centre") ?? 0) + inMode(p.amount, p.gst, mode));
  const known = new Set(rooms.map((r) => r.id));
  const other = Array.from(m.entries()).filter(([k]) => k !== "centre" && !known.has(k)).reduce((s, [, v]) => s + v, 0);
  return [
    { key: "centre", label: "Centre", value: round2(m.get("centre") ?? 0) },
    ...rooms.map((r) => ({ key: r.id, label: r.name, value: round2(m.get(r.id) ?? 0) })),
    ...(other ? [{ key: "other", label: "Other rooms", value: round2(other) }] : []),
  ];
}

// ---------------------------------------------------------------------------
// Buckets for the charts

export type Bucket = { start: string; end: string; label: string; income: number; spending: number; future: boolean };

/** Weeks (Monday to Sunday) across the period, or months when it's longer
 * than 20 weeks. Income and approved spending per bucket. */
export function incomeSpendBuckets(period: { start: string; end: string }, counted: CountedIn[], items: SpendItem[], mode: GstMode, today: string): { unit: "week" | "month"; buckets: Bucket[] } {
  const unit = daysBetween(period.start, period.end) > 140 ? "month" : "week";
  const buckets: Bucket[] = [];
  if (unit === "week") {
    for (let s = mondayOf(period.start); s <= period.end; s = addDays(s, 7)) buckets.push({ start: s, end: addDays(s, 6), label: dayLabel(s), income: 0, spending: 0, future: s > today });
  } else {
    for (let s = monthStart(period.start); s <= period.end; s = addMonths(s, 1)) buckets.push({ start: s, end: monthEnd(s), label: monthLabel(s), income: 0, spending: 0, future: s > today });
  }
  const find = (d: string) => (d < period.start || d > period.end ? undefined : buckets.find((b) => b.start <= d && d <= b.end));
  for (const c of counted) {
    const b = find(c.date);
    if (b) b.income += c.amount;
  }
  for (const i of items) {
    if (i.status !== "approved") continue;
    const b = find(i.date);
    if (b) for (const p of partsOf(i)) b.spending += inMode(p.amount, p.gst, mode);
  }
  buckets.forEach((b) => {
    b.income = round2(b.income);
    b.spending = round2(b.spending);
  });
  return { unit, buckets };
}

/** Six calendar months ending with the month the period ends in (or this
 * month, if that's earlier). */
export function monthlyTrend(periodEnd: string, today: string, counted: CountedIn[], items: SpendItem[], mode: GstMode): Bucket[] {
  const last = monthStart(periodEnd < today ? periodEnd : today);
  const first = addMonths(last, -5);
  return incomeSpendBuckets({ start: first, end: monthEnd(last) }, counted, items, mode, today).buckets;
}

// ---------------------------------------------------------------------------
// The funding period: days to go, projection, bank balance

export type Projection =
  | { state: "no_period" }
  | { state: "no_deposit"; nextPaymentDate: string | null; daysToNext: number | null }
  | {
      state: "ready";
      from: string;
      nextPaymentDate: string;
      daysToNext: number;
      weeksElapsed: number;
      weeksLeft: number;
      incomeSoFar: number;
      spendingSoFar: number;
      netSoFar: number;
      weeklyIncome: number;
      weeklySpending: number;
      projected: number;
    };

/** Where this funding period's money is heading by the next payment: what's
 * come in and been spent since the deposit, plus the weekly averages so far
 * (funding itself left out of the income average) for the weeks left. An
 * estimate, and labelled as one. */
export function projectToNextPayment(args: {
  today: string;
  depositDate: string | null;
  nextPaymentDate: string | null;
  hasPeriod: boolean;
  counted: CountedIn[];
  items: SpendItem[];
  mode: GstMode;
}): Projection {
  if (!args.hasPeriod) return { state: "no_period" };
  const daysToNext = args.nextPaymentDate ? Math.max(0, daysBetween(args.today, args.nextPaymentDate)) : null;
  if (!args.depositDate || !args.nextPaymentDate) return { state: "no_deposit", nextPaymentDate: args.nextPaymentDate, daysToNext };
  const from = args.depositDate;
  const inRange = (d: string) => d >= from && d <= args.today;
  const income = args.counted.filter((c) => inRange(c.date));
  const incomeSoFar = round2(income.reduce((s, c) => s + c.amount, 0));
  const nonFunding = income.filter((c) => c.source !== "funding").reduce((s, c) => s + c.amount, 0);
  let spendingSoFar = 0;
  for (const i of args.items) if (i.status === "approved" && inRange(i.date)) for (const p of partsOf(i)) spendingSoFar += inMode(p.amount, p.gst, args.mode);
  spendingSoFar = round2(spendingSoFar);
  const weeksElapsed = Math.max(1, (daysBetween(from, args.today) + 1) / 7);
  const weeksLeft = Math.max(0, daysBetween(args.today, args.nextPaymentDate) - 1) / 7;
  const weeklyIncome = round2(nonFunding / weeksElapsed);
  const weeklySpending = round2(spendingSoFar / weeksElapsed);
  const netSoFar = round2(incomeSoFar - spendingSoFar);
  return {
    state: "ready",
    from,
    nextPaymentDate: args.nextPaymentDate,
    daysToNext: daysToNext ?? 0,
    weeksElapsed: Math.round(weeksElapsed * 10) / 10,
    weeksLeft: Math.round(weeksLeft * 10) / 10,
    incomeSoFar,
    spendingSoFar,
    netSoFar,
    weeklyIncome,
    weeklySpending,
    projected: round2(netSoFar + (weeklyIncome - weeklySpending) * weeksLeft),
  };
}

export type BankBalance =
  | { state: "no_opening" }
  | { state: "feed_too_short"; openingDate: string; feedStart: string }
  | { state: "ready"; opening: number; openingDate: string; moneyIn: number; moneyOut: number; balance: number; asAt: string };

/** The bank balance worked out from a verified opening balance (the balance
 * at the end of its date) and every bank line since. Only when the bank
 * feed reaches back to that date. */
export function bankBalance(args: {
  opening: { amount: number; date: string } | null;
  feedStart: string | null;
  today: string;
  lines: Array<{ date: string; amount: number; direction: "in" | "out" }>;
}): BankBalance {
  if (!args.opening) return { state: "no_opening" };
  if (!args.feedStart || args.feedStart > addDays(args.opening.date, 1)) return { state: "feed_too_short", openingDate: args.opening.date, feedStart: args.feedStart ?? args.today };
  let moneyIn = 0;
  let moneyOut = 0;
  for (const l of args.lines) {
    if (l.date <= args.opening.date || l.date > args.today) continue;
    if (l.direction === "in") moneyIn += l.amount;
    else moneyOut += l.amount;
  }
  moneyIn = round2(moneyIn);
  moneyOut = round2(moneyOut);
  return { state: "ready", opening: args.opening.amount, openingDate: args.opening.date, moneyIn, moneyOut, balance: round2(args.opening.amount + moneyIn - moneyOut), asAt: args.today };
}

/** Clean y-axis ticks from 0 to just above the largest value. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const ticks: number[] = [];
  for (let v = 0; v < max + step * 0.999; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

/** Axis money: full under 10,000; compact above ($12K, $1.2M). */
export function axisMoney(v: number, top: number): string {
  if (top < 10000) return `$${Math.round(v).toLocaleString("en-NZ")}`;
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(v % 1e6 === 0 ? 0 : 1)}M`;
  return `$${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}K`;
}
