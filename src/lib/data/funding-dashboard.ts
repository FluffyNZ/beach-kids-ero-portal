import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { allRows, currentPeriod, getMatchExpensesData, rowsIn } from "@/lib/data/expenses";
import {
  addDays,
  bankBalance,
  classifyMoneyIn,
  incomeSpendBuckets,
  monthlyTrend,
  projectToNextPayment,
  resolveDashPeriod,
  spendByCategory,
  spendByRoom,
  spendTotals,
  type BankBalance,
  type Bar,
  type Bucket,
  type CountedIn,
  type DashPeriod,
  type GstMode,
  type IncomeSource,
  type NotCountedIn,
  type Projection,
  type SpendItem,
  type SpendTotals,
} from "@/lib/expenses/dashboard";

// Finance → Funding, Stage 3: the dashboard. Read-only: nothing here writes
// anywhere, and Xero isn't contacted (it reads what the last sync stored).
// Admin logins only, like the bank feed it's built from.

export type FundingDashboard =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | {
      state: "ready";
      today: string;
      period: DashPeriod;
      gst: GstMode;
      /** The first day the bank feed has; earlier dates aren't included. */
      feedStart: string | null;
      lastSync: string | null;
      bankAccountName: string | null;
      income: { total: number; bySource: Record<IncomeSource, number>; count: number; rows: CountedIn[] };
      notCounted: { total: number; count: number; rows: NotCountedIn[] };
      sameMoney: number;
      spending: SpendTotals;
      bank: { moneyIn: number; moneyOut: number; net: number };
      net: number;
      weeklySpending: number;
      chart: { unit: "week" | "month"; buckets: Bucket[] };
      trend: Bucket[];
      byCategory: Bar[];
      byRoom: Bar[];
      fundingPeriod: { label: string; paymentDate: string; nextPaymentDate: string | null; depositConfirmed: boolean } | null;
      projection: Projection;
      balance: BankBalance;
      stage2Ready: boolean;
    };

function d10(v: any): string {
  return String(v).slice(0, 10);
}
const nzDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date(iso));

export async function getFundingDashboard(params: { period?: string; from?: string; to?: string; gst?: string } = {}): Promise<FundingDashboard> {
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return { state: "not_authorised" };
  const supabase = createClient() as any;
  const today = nzTodayDateString();
  const gst: GstMode = params.gst === "excl" ? "excl" : "incl";

  const [periodsRes, connRes] = await Promise.all([
    supabase.from("funding_periods").select("*").order("period_start", { ascending: false }),
    supabase.from("xero_connection").select("bank_account_id, bank_account_name").eq("id", true).maybeSingle(),
  ]);
  if (periodsRes.error) return { state: "needs_update" };
  const periods = ((periodsRes.data ?? []) as any[]).map((p) => ({ ...p, periodStart: d10(p.period_start), periodEnd: d10(p.period_end) }));
  const cur = currentPeriod(periods, today) as any;
  const period = resolveDashPeriod(params.period, today, { funding: cur ? { start: cur.periodStart, end: cur.periodEnd, label: cur.label } : null, from: params.from, to: params.to });
  const conn = connRes.data as any;

  // What to read: the period, six months for the trend, this funding
  // period (for the projection) and back to a verified opening balance.
  const opening = cur && cur.opening_balance !== null && cur.opening_balance !== undefined && cur.opening_balance_date ? { amount: Number(cur.opening_balance), date: d10(cur.opening_balance_date) } : null;
  const trendStart = (() => {
    const end = period.end < today ? period.end : today;
    const [y, m] = end.split("-").map(Number);
    return new Date(Date.UTC(y, m - 6, 1)).toISOString().slice(0, 10);
  })();
  const starts = [period.start, trendStart, cur ? addDays(d10(cur.payment_date), -7) : period.start, opening ? addDays(opening.date, 1) : period.start];
  const from = starts.sort()[0];
  const to = period.end > today ? period.end : today;

  const expenses = await getMatchExpensesData({ from, to });
  if (expenses.state !== "ready") return expenses.state === "not_authorised" ? { state: "not_authorised" } : { state: "needs_update" };

  const incoming = () => {
    let q = supabase.from("fee_bank_receipts").select("id, txn_date, amount, payer_name, reference, state, not_fees_reason, is_transfer").eq("direction", "in").gte("txn_date", from).lte("txn_date", to).order("txn_date").order("id");
    if (conn?.bank_account_id) q = q.eq("bank_account_id", conn.bank_account_id);
    return q;
  };
  const [inRes, csvInRes, incomeRes, firstRes, syncRes] = await Promise.all([
    allRows(incoming),
    allRows(() => supabase.from("bank_statement_lines").select("id, txn_date, amount, payee, matched_receipt_id").eq("direction", "in").is("matched_receipt_id", null).gte("txn_date", from).lte("txn_date", to).order("txn_date").order("id")),
    allRows(() => supabase.from("finance_income").select("id, income_date, received_date, amount, source, payer_name, description").eq("status", "received").order("income_date").order("id")),
    supabase.from("fee_bank_receipts").select("txn_date").order("txn_date", { ascending: true }).limit(1),
    supabase.from("fee_payment_syncs").select("finished_at").eq("ok", true).order("finished_at", { ascending: false }).limit(1),
  ]);
  const bankInRows = (inRes.data ?? []) as any[];

  // Match payments approvals: links to hand-entered income, and card payments.
  const receiptIds = bankInRows.map((r) => r.id);
  const [approvalsRes, cardRes] = await Promise.all([
    receiptIds.length ? rowsIn(() => supabase.from("fee_payment_approvals").select("receipt_id, linked_income_id, reversed_at").is("reversed_at", null).not("linked_income_id", "is", null), "receipt_id", receiptIds) : Promise.resolve({ data: [], error: null }),
    supabase.from("fee_payment_approvals").select("id, receipt_amount, approved_at, card_payment_id").eq("kind", "card").is("reversed_at", null),
  ]);
  const cardRows = cardRes.error ? [] : ((cardRes.data ?? []) as any[]);
  // Only live (not test-mode) card payments count.
  const cardIds = cardRows.map((c) => c.card_payment_id).filter(Boolean);
  const live = new Set<string>();
  if (cardIds.length) {
    const { data } = await rowsIn(() => supabase.from("card_payments").select("id, livemode"), "id", cardIds);
    data.filter((c: any) => c.livemode === true).forEach((c: any) => live.add(c.id));
  }

  const incomeRows = ((incomeRes.data ?? []) as any[])
    .map((r) => ({ id: r.id, date: d10(r.received_date ?? r.income_date), amount: Number(r.amount), source: r.source, payer: r.payer_name ?? null, description: r.description ?? null }))
    .filter((r) => r.date >= from && r.date <= to);
  const fundingIds = new Set<string>(periods.map((p) => p.receipt_id).filter(Boolean));
  const classified = classifyMoneyIn({
    bankIn: bankInRows.map((r) => ({ id: r.id, date: d10(r.txn_date), amount: Number(r.amount), payer: r.payer_name ?? null, reference: r.reference ?? null, state: r.state, notFeesReason: r.not_fees_reason ?? null, isTransfer: !!r.is_transfer })),
    csvIn: ((csvInRes.data ?? []) as any[]).map((l) => ({ id: l.id, date: d10(l.txn_date), amount: Number(l.amount), payer: l.payee ?? null })),
    fundingReceiptIds: fundingIds,
    incomeRows,
    linkedIncome: new Map(((approvalsRes.data ?? []) as any[]).map((a) => [a.receipt_id, a.linked_income_id])),
    cardPayments: cardRows.filter((c) => c.card_payment_id && live.has(c.card_payment_id)).map((c) => ({ id: c.id, date: nzDate(c.approved_at), amount: Number(c.receipt_amount) })),
  });

  // Spending, in the dashboard's own shape.
  const spend: SpendItem[] = expenses.items.map((i) => ({
    date: i.date,
    amount: i.amount,
    status: i.status,
    gst: i.gst,
    categoryId: i.categoryId,
    parts: (i.splits ?? []).map((p) => ({ categoryId: p.categoryId, roomId: p.roomId, amount: p.amount, gst: p.gst })),
  }));

  const inPeriod = <T extends { date: string }>(x: T) => x.date >= period.start && x.date <= period.end;
  const counted = classified.counted.filter(inPeriod);
  const notCounted = classified.notCounted.filter(inPeriod);
  const periodSpend = spend.filter(inPeriod);
  const bySource: Record<IncomeSource, number> = { funding: 0, fees: 0, winz: 0, other: 0 };
  counted.forEach((c) => (bySource[c.source] += c.amount));
  (Object.keys(bySource) as IncomeSource[]).forEach((k) => (bySource[k] = Math.round(bySource[k] * 100) / 100));
  const incomeTotal = Math.round(counted.reduce((s, c) => s + c.amount, 0) * 100) / 100;
  const totals = spendTotals(periodSpend, gst);

  // Every dollar in and out of the account (as paid), decided or not.
  const bankLines = [
    ...bankInRows.map((r) => ({ date: d10(r.txn_date), amount: Number(r.amount), direction: "in" as const })),
    ...((csvInRes.data ?? []) as any[]).map((l) => ({ date: d10(l.txn_date), amount: Number(l.amount), direction: "in" as const })),
    ...expenses.items.map((i) => ({ date: i.date, amount: i.amount, direction: "out" as const })),
  ];
  const bIn = Math.round(bankLines.filter((l) => l.direction === "in" && inPeriod(l)).reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const bOut = Math.round(bankLines.filter((l) => l.direction === "out" && inPeriod(l)).reduce((s, l) => s + l.amount, 0) * 100) / 100;

  const elapsedEnd = period.end < today ? period.end : today;
  const weeks = Math.max(1, (Math.round((Date.parse(`${elapsedEnd}T00:00:00Z`) - Date.parse(`${period.start}T00:00:00Z`)) / 86400000) + 1) / 7);
  const names = new Map(expenses.categories.map((c) => [c.id, c.name]));
  const deposit = cur?.receipt_id ? bankInRows.find((r) => r.id === cur.receipt_id) : null;
  const feedStart = firstRes.data?.[0]?.txn_date ? d10(firstRes.data[0].txn_date) : null;

  return {
    state: "ready",
    today,
    period,
    gst,
    feedStart,
    lastSync: syncRes.data?.[0]?.finished_at ?? null,
    bankAccountName: conn?.bank_account_name ?? null,
    income: { total: incomeTotal, bySource, count: counted.length, rows: counted.sort((a, b) => b.date.localeCompare(a.date)) },
    notCounted: { total: Math.round(notCounted.reduce((s, r) => s + r.amount, 0) * 100) / 100, count: notCounted.length, rows: notCounted.sort((a, b) => b.amount - a.amount) },
    sameMoney: classified.sameMoney.length,
    spending: totals,
    bank: { moneyIn: bIn, moneyOut: bOut, net: Math.round((bIn - bOut) * 100) / 100 },
    net: Math.round((incomeTotal - totals.approved) * 100) / 100,
    weeklySpending: Math.round((totals.approved / weeks) * 100) / 100,
    chart: incomeSpendBuckets(period, counted, periodSpend, gst, today),
    trend: monthlyTrend(period.end, today, classified.counted, spend, gst),
    byCategory: spendByCategory(periodSpend, names, gst),
    byRoom: spendByRoom(periodSpend, expenses.rooms, gst),
    fundingPeriod: cur ? { label: cur.label, paymentDate: d10(cur.payment_date), nextPaymentDate: cur.next_payment_date ? d10(cur.next_payment_date) : null, depositConfirmed: !!cur.receipt_id } : null,
    projection: projectToNextPayment({
      today,
      depositDate: deposit ? d10(deposit.txn_date) : null,
      nextPaymentDate: cur?.next_payment_date ? d10(cur.next_payment_date) : null,
      hasPeriod: !!cur,
      counted: classified.counted,
      items: spend,
      mode: gst,
    }),
    balance: bankBalance({ opening, feedStart, today, lines: bankLines }),
    stage2Ready: expenses.stage2Ready,
  };
}
