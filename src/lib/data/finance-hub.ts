import "server-only";
import { getFamilyNoFeeWeeks } from "@/lib/data/holiday-fees";
import type { FeePause } from "@/lib/fees/pause";
import { deliveryState } from "@/lib/invoices/workflow";
import { weekDaysOf, type WeekInvoice } from "@/lib/fees/weekly-view";
import { bankReferenceFor } from "@/lib/billing/bank-reference-store";
import { bankReferenceOf } from "@/lib/billing/bank-reference";
import { billingPreferencesReady, getFamilyBillingPreferences } from "@/lib/data/billing-preferences";
import { nextExpectedPayment, preferencesFromRow, type FamilyBillingPreferences } from "@/lib/billing/preferences";
import { paymentFlags, type PaymentFlag } from "@/lib/billing/payment-flags";
import { transactionHistory, type HistoryRow } from "@/lib/finance-history";
import { createClient } from "@/lib/supabase/server";
import {
  getFeeRevenueForPeriod,
  getFinanceIncome,
  getFinancialYearRange,
  getFundingRoundRange,
  getMonthRange,
} from "@/lib/data/finances";
import { getFamilyCredits, getInvoicesList } from "@/lib/data/invoices";
import { getWeeklyFeesByFamily, getWeeklyFeesSummary, getWeeklyFeesWithFamilies } from "@/lib/data/fees";
import { getXeroConnectionStatus } from "@/lib/data/xero";
import { FINANCE_INCOME_SOURCE_LABEL } from "@/lib/constants";
import { addDays, formatCurrency, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { fmtDate, fmtDateTime, fmtRange, fmtWeek, invoiceState, nzDateOf, plural, sentAsTest } from "@/lib/finance-format";
import { accountBalances, buildStatement, ledgerEntries, round2, type LedgerEntry, type StatementSummary } from "@/lib/finance-ledger";
import type { BillPayer, ChildWeeklyFee, FamilyCredit, FeeRevenueForPeriod, FinanceIncomeEntry, Invoice, WeeklyFeesSummary } from "@/lib/types";
import { displayName } from "@/lib/name-format";

// Read-only views for the Finance area, built on the existing loaders
// (getInvoicesList, getFinanceIncome, getWeeklyFeesSummary/ByFamily,
// getFeeRevenueForPeriod). Nothing here changes how fees, invoices or
// payments are calculated or stored.

// ---------------------------------------------------------------------------
// Reporting periods
// ---------------------------------------------------------------------------

export type FinancePeriodKey = "month" | "last_month" | "funding_round" | "financial_year";

export const FINANCE_PERIOD_OPTIONS: Array<{ key: FinancePeriodKey; label: string }> = [
  { key: "month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "funding_round", label: "This funding round" },
  { key: "financial_year", label: "This financial year" },
];

export type ResolvedPeriod = { key: FinancePeriodKey; start: string; end: string; label: string; dates: string; current: boolean };

export function parsePeriodKey(value: string | undefined): FinancePeriodKey {
  return FINANCE_PERIOD_OPTIONS.some((o) => o.key === value) ? (value as FinancePeriodKey) : "month";
}

export function resolvePeriod(key: FinancePeriodKey, today: string): ResolvedPeriod {
  const ref = new Date(`${today}T00:00:00Z`);
  let range: { start: string; end: string; label: string };
  if (key === "last_month") {
    range = getMonthRange(new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - 1, 1)));
  } else if (key === "funding_round") {
    range = getFundingRoundRange(ref);
  } else if (key === "financial_year") {
    const fy = getFinancialYearRange(ref);
    range = { ...fy, label: `${fy.start.slice(0, 4)}–${fy.end.slice(0, 4)} financial year` };
  } else {
    range = getMonthRange(ref);
  }
  const current = range.start <= today && today <= range.end;
  const label = key === "funding_round" ? `Funding round ${fmtRange(range.start, range.end)}` : range.label;
  return { key, start: range.start, end: range.end, label, dates: fmtRange(range.start, range.end), current };
}

// ---------------------------------------------------------------------------
// Payments (actual money received)
// ---------------------------------------------------------------------------

export type PaymentEvent = {
  id: string;
  date: string;
  payer: string;
  amount: number;
  kind: "invoice" | "income";
  detail: string;
  href: string;
};

/** Every recorded payment: invoices marked paid (on their NZ paid date) and
 * other income marked received (on its received date). */
function paymentEvents(invoices: Invoice[], income: FinanceIncomeEntry[], credits: FamilyCredit[] = []): PaymentEvent[] {
  // Payments matched in Fees → Match payments (each part on its own date),
  // plus anything marked paid by hand that they don't cover.
  const fromMatched: PaymentEvent[] = invoices.flatMap((i) =>
    (i.allocations ?? []).map((a) => ({
      id: `alloc-${a.id}`,
      date: a.date,
      payer: i.bill_payer_name,
      amount: a.amount,
      kind: "invoice" as const,
      detail: `${i.invoice_number} · ${a.method === "card" ? "card payment" : "bank payment matched"}`,
      href: `/finances/invoices?invoice=${i.id}`,
    }))
  );
  const fromInvoices: PaymentEvent[] = invoices
    .filter((i) => i.status === "paid" && i.paid_at && round2(i.total_due - (i.paid_amount ?? 0)) > 0)
    .map((i) => ({
      id: `invoice-${i.id}`,
      date: nzDateOf(i.paid_at!),
      payer: i.bill_payer_name,
      amount: round2(i.total_due - (i.paid_amount ?? 0)),
      kind: "invoice",
      detail: `${i.invoice_number} · ${i.xero_transaction_id ? "Xero bank transaction" : "Recorded in Earlydesk"}`,
      href: `/finances/invoices?invoice=${i.id}`,
    }));
  const payerOf = new Map(invoices.map((i) => [i.bill_payer_id, i.bill_payer_name]));
  const fromCredit: PaymentEvent[] = credits.map((c) => ({
    id: `credit-${c.id}`,
    date: c.date,
    payer: payerOf.get(c.billPayerId) ?? "Family account",
    amount: c.amount,
    kind: "invoice" as const,
    detail: "Kept as family credit",
    href: `/finances/clients/${c.billPayerId}`,
  }));
  const fromIncome: PaymentEvent[] = income
    .filter((r) => r.status === "received" && r.received_date)
    .map((r) => ({
      id: `income-${r.id}`,
      date: r.received_date!.slice(0, 10),
      payer: r.payer_name || FINANCE_INCOME_SOURCE_LABEL[r.source],
      amount: r.amount,
      kind: "income",
      detail: FINANCE_INCOME_SOURCE_LABEL[r.source],
      href: "/finances/income",
    }));
  return [...fromMatched, ...fromInvoices, ...fromCredit, ...fromIncome].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export type ChartBucket = { label: string; start: string; end: string; amount: number; future: boolean };

function chartBuckets(period: ResolvedPeriod, payments: PaymentEvent[], today: string): ChartBucket[] {
  const ranges: Array<{ start: string; end: string; label: string }> = [];
  const days = (Date.parse(period.end) - Date.parse(period.start)) / 86400000;
  if (days <= 45) {
    let monday = mondayOfDateString(period.start);
    while (monday <= period.end) {
      const end = addDays(monday, 6);
      ranges.push({
        start: monday < period.start ? period.start : monday,
        end: end > period.end ? period.end : end,
        label: `w/c ${fmtDate(monday).replace(/ \d{4}$/, "")}`,
      });
      monday = addDays(monday, 7);
    }
    // Fold a short part-week at either end (e.g. a month starting on a
    // Sunday) into its neighbour, so every bar covers at least most of a week.
    const span = (r: { start: string; end: string }) => (Date.parse(r.end) - Date.parse(r.start)) / 86400000 + 1;
    if (ranges.length > 1 && span(ranges[0]) < 3) {
      const first = ranges.shift()!;
      ranges[0] = { ...ranges[0], start: first.start };
    }
    if (ranges.length > 1 && span(ranges[ranges.length - 1]) < 3) {
      const last = ranges.pop()!;
      ranges[ranges.length - 1] = { ...ranges[ranges.length - 1], end: last.end };
    }
  } else {
    let [y, m] = period.start.split("-").map(Number);
    for (let guard = 0; guard < 24; guard++) {
      const start = `${y}-${String(m).padStart(2, "0")}-01`;
      if (start > period.end) break;
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const end = `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
      ranges.push({
        start: start < period.start ? period.start : start,
        end: end > period.end ? period.end : end,
        label: new Intl.DateTimeFormat("en-NZ", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1))),
      });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  return ranges.map((r) => ({
    ...r,
    future: r.start > today,
    amount: round2(payments.filter((p) => p.date >= r.start && p.date <= r.end).reduce((s, p) => s + p.amount, 0)),
  }));
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export type AttentionItem = { id: string; tone: "action" | "attention" | "neutral"; title: string; detail: string; href: string; linkLabel: string };

export type FinanceOverviewData = {
  today: string;
  period: ResolvedPeriod;
  received: { total: number; fromInvoices: number; fromOtherIncome: number; count: number };
  expected: FeeRevenueForPeriod;
  balances: { outstanding: number; overdue: number; unpaidCount: number; overdueCount: number };
  chart: ChartBucket[];
  recentPayments: PaymentEvent[];
  attention: AttentionItem[];
  invoiceCount: number;
};

export async function getFinanceOverviewData(key: FinancePeriodKey): Promise<FinanceOverviewData> {
  const today = nzTodayDateString();
  const period = resolvePeriod(key, today);
  const supabase = createClient();
  const thisWeek = mondayOfDateString(today);

  const [invoices, income, expected, xero, { data: unlinked }, { data: billedNoEmail }, { data: feeWeek }, credits] = await Promise.all([
    getInvoicesList(),
    getFinanceIncome(),
    getFeeRevenueForPeriod(period.start, period.end),
    getXeroConnectionStatus(),
    supabase.from("children").select("id").eq("status", "active").is("bill_payer_id", null),
    supabase.from("children").select("bill_payer_id").eq("status", "active").not("bill_payer_id", "is", null),
    supabase.from("fee_weeks").select("id").eq("week_start_date", thisWeek).maybeSingle(),
    getFamilyCredits(),
  ]);

  const payments = paymentEvents(invoices, income, credits);
  const inPeriod = payments.filter((p) => p.date >= period.start && p.date <= period.end);
  const fromInvoices = round2(inPeriod.filter((p) => p.kind === "invoice").reduce((s, p) => s + p.amount, 0));
  const fromOtherIncome = round2(inPeriod.filter((p) => p.kind === "income").reduce((s, p) => s + p.amount, 0));
  const balances = accountBalances(invoices, today);

  // Needs attention — each item links to the records behind it.
  const attention: AttentionItem[] = [];
  const sent = invoices.filter((i) => i.status === "sent");
  const overdueInvoices = sent.filter((i) => invoiceState(i, today) === "overdue");
  if (overdueInvoices.length > 2) {
    attention.push({
      id: "overdue",
      tone: "action",
      title: `${overdueInvoices.length} invoices are overdue`,
      detail: `${formatCurrency(balances.overdue)} across ${plural(new Set(overdueInvoices.map((i) => i.bill_payer_id)).size, "family account")}`,
      href: "/finances/invoices?status=overdue",
      linkLabel: "View overdue",
    });
  }
  for (const inv of overdueInvoices.length > 2 ? [] : overdueInvoices) {
    attention.push({
      id: `overdue-${inv.id}`,
      tone: "action",
      title: `${inv.invoice_number} is overdue`,
      detail: `${inv.bill_payer_name} · due ${fmtDate(inv.due_date)}`,
      href: `/finances/invoices?invoice=${inv.id}`,
      linkLabel: "Open invoice",
    });
  }
  for (const inv of sent.filter(sentAsTest)) {
    attention.push({
      id: `test-${inv.id}`,
      tone: "attention",
      title: `${inv.invoice_number} was sent as a test but counts as owed`,
      detail: `${inv.bill_payer_name} · void it if the family doesn't owe this`,
      href: `/finances/invoices?invoice=${inv.id}`,
      linkLabel: "Review invoice",
    });
  }
  // Approval, scheduling and sending are separate steps: an approved or
  // scheduled invoice isn't a draft waiting on anyone, so it isn't counted
  // as one. None of these are owed until they're sent.
  const states = invoices.filter((i) => i.status === "draft").map((i) => deliveryState(i));
  const count = (s: string) => states.filter((x) => x === s).length;
  if (count("failed") > 0) {
    attention.push({
      id: "failed",
      tone: "attention",
      title: `${plural(count("failed"), "invoice")} failed to send`,
      detail: "The email service didn't accept them. Retry from Invoices",
      href: "/finances/invoices?status=failed",
      linkLabel: "View failed",
    });
  }
  if (count("draft") > 0) {
    attention.push({
      id: "drafts",
      tone: "neutral",
      title: `${plural(count("draft"), "draft invoice")} to approve`,
      detail: "Drafts aren't owed until they're sent",
      href: "/finances/invoices?status=drafts",
      linkLabel: "View drafts",
    });
  }
  if (count("approved") > 0) {
    attention.push({
      id: "approved",
      tone: "neutral",
      title: `${plural(count("approved"), "approved invoice")} not scheduled or sent`,
      detail: "Approved, waiting to be sent or scheduled",
      href: "/finances/invoices?status=approved",
      linkLabel: "View approved",
    });
  }
  const scheduled = invoices.filter((i) => i.status === "draft" && deliveryState(i) === "scheduled");
  if (scheduled.length > 0) {
    const first = scheduled.map((i) => i.scheduled_for as string).sort()[0];
    attention.push({
      id: "scheduled",
      tone: "neutral",
      title: `${plural(scheduled.length, "invoice")} scheduled to send`,
      detail: `Approved. The first goes ${fmtDateTime(first)}. Not owed until sent`,
      href: "/finances/invoices?status=scheduled",
      linkLabel: "View scheduled",
    });
  }
  if (!feeWeek) {
    attention.push({
      id: "hours",
      tone: "attention",
      title: "This week's fees are estimates",
      detail: `No hours confirmed for the week of ${fmtWeek(thisWeek)}`,
      href: `/children/hours?week=${thisWeek}`,
      linkLabel: "Confirm hours",
    });
  }
  if ((unlinked ?? []).length > 0) {
    const n = (unlinked ?? []).length;
    attention.push({
      id: "unlinked",
      tone: "attention",
      title: `${n} enrolled ${n === 1 ? "child has" : "children have"} no family account`,
      detail: "Their fees can't be invoiced until one is linked",
      href: "/finances/fees?status=unlinked",
      linkLabel: "Review fees",
    });
  }
  const billedIds = Array.from(new Set((billedNoEmail ?? []).map((r: { bill_payer_id: string | null }) => r.bill_payer_id).filter(Boolean))) as string[];
  if (billedIds.length > 0) {
    const { data: payerRows } = await supabase.from("bill_payers").select("id, email").in("id", billedIds);
    const missing = (payerRows ?? []).filter((p: { email: string | null }) => !p.email?.trim()).length;
    if (missing > 0) {
      attention.push({
        id: "no-email",
        tone: "attention",
        title: `${missing} family account${missing === 1 ? " has" : "s have"} no email`,
        detail: "Invoices and statements can't be emailed to them",
        href: "/finances/clients?filter=no_email",
        linkLabel: "View family accounts",
      });
    }
  }
  const pendingIncome = income.filter((r) => r.status === "pending" && r.due_date && r.due_date < today);
  if (pendingIncome.length > 0) {
    attention.push({
      id: "income",
      tone: "attention",
      title: `${pendingIncome.length} expected income item${pendingIncome.length === 1 ? " is" : "s are"} past due`,
      detail: "Mark them received once the money arrives",
      href: "/finances/income",
      linkLabel: "View income",
    });
  }
  if (!xero.connected || !xero.bankAccountId) {
    attention.push({
      id: "xero",
      tone: "neutral",
      title: xero.connected ? "Xero bank account not chosen" : "Xero isn't connected",
      detail: "Payments can still be recorded by hand",
      href: "/finances/xero",
      linkLabel: "Open Connections",
    });
  }

  return {
    today,
    period,
    received: { total: round2(fromInvoices + fromOtherIncome), fromInvoices, fromOtherIncome, count: inPeriod.length },
    expected,
    balances,
    chart: chartBuckets(period, payments, today),
    recentPayments: payments.slice(0, 6),
    attention,
    invoiceCount: invoices.length,
  };
}

// ---------------------------------------------------------------------------
// Fees review
// ---------------------------------------------------------------------------

export type FeeReviewStatus = "ready" | "invoiced" | "changed" | "unlinked" | "on_hold" | "paused" | "no_fee";

export type FeeReviewRow = {
  key: string;
  billPayerId: string | null;
  familyName: string;
  email: string | null;
  children: ChildWeeklyFee[];
  feeTotal: number;
  winz: number;
  parentPays: number;
  isEstimated: boolean;
  invoice: { id: string; number: string; state: ReturnType<typeof invoiceState>; total: number } | null;
  status: FeeReviewStatus;
  /** The fees not charged this week because fees are paused or a child's week is free (0 otherwise). */
  notCharged?: number;
  /** The family pays by automatic payment (Billing & payment settings). */
  automaticPayment?: boolean;
  /** p210: this week's invoice as the weekly list needs it (stage, email, saved lines). */
  week?: import("@/lib/fees/weekly-view").WeekInvoice | null;
  /** p210: family credit not yet on an invoice (0 when none, or when credit can't be read). */
  credit?: number;
  /** p210: the family's invoice emails are switched off. */
  emailsOff?: boolean;
  /** p210: what the family puts on a bank transfer (for search). */
  reference?: string | null;
};

export type FeeReviewData = {
  today: string;
  weekStart: string;
  hoursConfirmed: boolean;
  /** This week is billed as an identical copy of that week (the Earlydesk start), or null. */
  copiedFrom: string | null;
  /** WINZ on children's records beyond the fees it covers (0 when everything is used). */
  winzUnused: number;
  /** Closed / reduced-hours days this week, left out of estimated fees. */
  closures: WeeklyFeesSummary["closures"];
  /** Weekly fees are paused for this week (0160). */
  pause?: FeePause | null;
  /** False when pauses or waivers couldn't be read: nothing can be drafted until they can. */
  feeStateComplete?: boolean;
  /** Fees not charged this week (pause or no-fee weeks), across family accounts. */
  notCharged?: number;
  rows: FeeReviewRow[];
  totals: { families: number; parentPays: number; winz: number; feeTotal: number; unlinkedParentPays: number };
};

/** The week's day-by-day changes to a child's booking, in words (for Fees and the ready check). */
export function dayNotesOf(calc: ChildWeeklyFee["calc"]): NonNullable<ChildWeeklyFee["day_notes"]> {
  const out: NonNullable<ChildWeeklyFee["day_notes"]> = [];
  for (const d of calc?.days ?? []) {
    const note = d.note ?? "";
    const kind =
      d.absenceCharge === "charge" ? "absence_charge"
      : d.absenceCharge === "waive" ? "absence_waive"
      : d.absenceCharge === "attended" ? "attended"
      : /^Extra hours/.test(note) ? "extra"
      : /^Booked hours charged/.test(note) ? "booked_minimum"
      : /\(not charged\)$/.test(note) ? "closed"
      : null;
    if (kind && note) out.push({ day: d.day, kind, note });
  }
  return out;
}

export async function getFeeReview(weekStart: string): Promise<FeeReviewData> {
  const today = nzTodayDateString();
  // One load and calculation for both the per-child detail and the family
  // totals (they used to be worked out twice, side by side).
  const [{ summary, byFamily }, invoices] = await Promise.all([getWeeklyFeesWithFamilies(weekStart), getInvoicesList({ weekStart })]);
  // The table shows each child's figures, not the full day-by-day working
  // (calc), so that isn't sent to the browser — it was most of the page.
  const detailById = new Map(summary.children.map(({ calc, ...c }) => [c.child_id, { ...c, day_notes: dayNotesOf(calc), ...(calc ? { fee_hours: calc.countedHours, week_days: weekDaysOf(calc), fee_parts: { basis: calc.feeType, other_discounts: round2((calc.agreementDiscount ?? 0) + (calc.fixedAbsenceDiscount ?? 0)), waived: round2((calc.waiverAmount ?? 0) + (calc.pauseAmount ?? 0)) } } : {}) } as ChildWeeklyFee]));
  const weekInvoices = invoices.filter((i) => i.week_start_date === weekStart && i.status !== "void");
  // Which families pay by automatic payment (0103) — none before that update.
  const prefRes = await (createClient().from("family_billing_preferences") as any).select("bill_payer_id, payment_method, invoice_emails");
  const emailsOffPayers = new Set<string>(((prefRes as any)?.error ? [] : ((prefRes as any)?.data ?? [])).filter((r: any) => r.invoice_emails === "none").map((r: any) => r.bill_payer_id));
  const apPayers = new Set<string>(((prefRes as any)?.error ? [] : ((prefRes as any)?.data ?? [])).filter((r: any) => r.payment_method === "automatic_payment").map((r: any) => r.bill_payer_id));
  // Family credit not yet on an invoice (shown as "Credit to review" beside an unpaid invoice). None before payment matching.
  const creditRes = await (createClient().from("fee_payment_allocations") as any).select("bill_payer_id, amount").is("invoice_id", null).is("reversed_at", null);
  const refRes = await (createClient().from("bill_payers") as any).select("id, payment_reference");
  const referenceBy = new Map<string, string | null>((((refRes as any)?.error ? [] : ((refRes as any)?.data ?? [])) as any[]).map((b) => [b.id, b.payment_reference ?? null]));
  const creditBy = new Map<string, number>();
  for (const a of ((creditRes as any)?.error ? [] : ((creditRes as any)?.data ?? [])) as any[]) creditBy.set(a.bill_payer_id, round2((creditBy.get(a.bill_payer_id) ?? 0) + Number(a.amount)));
  const weekInvoice = (inv: (typeof invoices)[number]): WeekInvoice => ({
    id: inv.id,
    number: inv.invoice_number,
    status: inv.status as WeekInvoice["status"],
    total: inv.total_due,
    approved: Boolean(inv.approved_at),
    scheduledFor: inv.scheduled_for ?? null,
    failed: inv.status === "draft" ? inv.last_send_error ?? null : null,
    holdReason: inv.hold_reason ?? null,
    emailed: inv.status === "draft" ? null : Boolean(inv.sent_to_email),
    issuedOn: inv.status === "draft" ? null : inv.sent_at ? nzDateOf(inv.sent_at) : inv.issued_date,
    dueOn: inv.due_date,
    paid: inv.paid_amount ?? 0,
    manualEdit: inv.line_items.some((l) => typeof l.fee_detail?.fee_total === "number" && Math.abs(l.fee_detail.fee_total - l.fee_total) > 0.005),
    lines: inv.line_items.map((l) => ({ childId: l.child_id, childName: l.child_name, feeTotal: l.fee_total, winz: l.winz_payment, parentPays: l.parent_pays, calculated: typeof l.fee_detail?.fee_total === "number" ? l.fee_detail.fee_total : null })),
  });

  const rows: FeeReviewRow[] = byFamily.families.map((f) => {
    const inv = weekInvoices.find((i) => i.bill_payer_id === f.bill_payer_id) ?? null;
    const invoice = inv ? { id: inv.id, number: inv.invoice_number, state: invoiceState(inv, today), total: inv.total_due } : null;
    const changed = invoice !== null && Math.abs(invoice.total - f.totalParentPays) > 0.005;
    const kids = [...f.children, ...(f.heldChildren ?? [])].map((c) => detailById.get(c.child_id)!).filter(Boolean);
    const notCharged = round2(kids.reduce((s, c) => s + (c.no_charge?.amount ?? 0), 0));
    // Every child free this week (their own no-fee week), so there is nothing to invoice.
    const allFree = kids.length > 0 && kids.every((c) => c.no_charge?.kind === "waiver");
    return {
      key: f.bill_payer_id,
      billPayerId: f.bill_payer_id,
      familyName: f.bill_payer_name,
      email: f.bill_payer_email,
      children: kids,
      notCharged,
      feeTotal: f.totalFeeTotal,
      winz: f.totalWinz,
      parentPays: f.totalParentPays,
      isEstimated: f.isEstimated,
      invoice,
      automaticPayment: apPayers.has(f.bill_payer_id),
      week: inv ? weekInvoice(inv) : null,
      credit: creditBy.get(f.bill_payer_id) ?? 0,
      emailsOff: emailsOffPayers.has(f.bill_payer_id),
      reference: referenceBy.get(f.bill_payer_id) ?? null,
      // In a paused week an unsent invoice is simply a draft to clear; an issued one is flagged as changed.
      status: summary.pause && (!inv || inv.status === "draft") ? "paused" : invoice ? (changed ? "changed" : "invoiced") : allFree ? "no_fee" : (f.heldChildren ?? []).length + (f.estimateChildren ?? []).length > 0 ? "on_hold" : "ready",
    };
  });

  if (byFamily.unassignedChildren.length > 0) {
    const kids = byFamily.unassignedChildren.map((c) => detailById.get(c.child_id)!).filter(Boolean);
    rows.push({
      key: "unlinked",
      billPayerId: null,
      familyName: "No family account linked",
      email: null,
      children: kids,
      feeTotal: kids.filter((c) => c.fee_status !== "needs_checking").reduce((s, c) => s + c.fee_total, 0),
      winz: kids.filter((c) => c.fee_status !== "needs_checking").reduce((s, c) => s + c.winz_payment, 0),
      parentPays: kids.filter((c) => c.fee_status !== "needs_checking").reduce((s, c) => s + c.parent_pays, 0),
      isEstimated: kids.some((c) => c.is_estimated),
      invoice: null,
      status: "unlinked",
    });
  }

  const linked = rows.filter((r) => r.billPayerId);
  return {
    today,
    weekStart,
    hoursConfirmed: summary.hasAnyHoursEntered,
    copiedFrom: summary.copiedFrom ?? null,
    pause: summary.pause ?? null,
    feeStateComplete: summary.feeStateComplete !== false,
    notCharged: round2(linked.reduce((s, r) => s + (r.notCharged ?? 0), 0)),
    // A child who isn't charged this week has no fee for WINZ to go against: not a mismatch to check.
    winzUnused: round2(summary.children.filter((c) => c.fee_status !== "needs_checking" && !c.no_charge).reduce((n, c) => n + Math.max(0, (c.winz_on_file ?? c.winz_payment) - c.winz_payment), 0)),
    closures: summary.closures,
    rows,
    totals: {
      families: linked.length,
      parentPays: round2(linked.reduce((s, r) => s + r.parentPays, 0)),
      winz: round2(linked.reduce((s, r) => s + r.winz, 0)),
      feeTotal: round2(linked.reduce((s, r) => s + r.feeTotal, 0)),
      unlinkedParentPays: round2(rows.filter((r) => !r.billPayerId).reduce((s, r) => s + r.parentPays, 0)),
    },
  };
}

// ---------------------------------------------------------------------------
// Family accounts
// ---------------------------------------------------------------------------

export type FamilyAccountRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  /** Current (active) children's names. */
  children: string[];
  /** Former children still linked to the account (any other status). */
  formerChildren: string[];
  invoiceCount: number;
  outstanding: number;
  overdue: number;
  /** Payment kept as family credit (0088). */
  credit?: number;
  /** Family payment reference (0088). */
  reference?: string | null;
  lastPayment: string | null;
  /** Pays by automatic payment (Billing & payment settings). */
  automaticPayment?: boolean;
  /** Things to check: missed or short automatic payment, fees changed, credit building. */
  flags?: PaymentFlag[];
};

/** Inputs for the payment flags from a family's invoices and credit. */
function flagsFor(prefs: FamilyBillingPreferences | null, inv: Invoice[], credits: FamilyCredit[], balance: number, today: string): PaymentFlag[] {
  const issued = inv.filter((i) => i.status === "sent" || i.status === "paid").sort((a, b) => (a.week_start_date < b.week_start_date ? 1 : -1));
  // Weekly fees: the latest weekly invoice, not a starting balance.
  const weekly = issued.filter((i) => !i.transition_run_id);
  const payments = transactionHistory(inv, credits).filter((h) => h.kind === "payment").map((h) => ({ date: h.date, amount: h.amount }));
  return paymentFlags({
    prefs,
    payments,
    latestInvoice: weekly[0] ? { number: weekly[0].invoice_number, total: weekly[0].total_due, issuedDate: weekly[0].issued_date } : null,
    firstIssued: issued.length ? issued.map((i) => i.issued_date).sort()[0] : null,
    balance,
    today,
  });
}

export async function getFamilyAccounts(): Promise<{ today: string; rows: FamilyAccountRow[] }> {
  const today = nzTodayDateString();
  const supabase = createClient();
  const [{ data: payers, error }, { data: kids }, invoices, credits, prefRes] = await Promise.all([
    supabase.from("bill_payers").select("*").order("full_name", { ascending: true }),
    supabase.from("children").select("full_name, bill_payer_id, status").not("bill_payer_id", "is", null),
    getInvoicesList(),
    getFamilyCredits(),
    // Billing & payment settings (0103) — none before that update.
    (supabase.from("family_billing_preferences") as any).select("*"),
  ]);
  if (error) throw new Error(`Could not load family accounts: ${error.message}`);
  const prefsByPayer = new Map<string, FamilyBillingPreferences>(((prefRes as any)?.error ? [] : ((prefRes as any)?.data ?? [])).map((r: any) => [r.bill_payer_id, preferencesFromRow(r)]));

  const kidsByPayer = new Map<string, string[]>();
  const formerByPayer = new Map<string, string[]>();
  (kids ?? []).forEach((k: { full_name: string; bill_payer_id: string | null; status: string }) => {
    if (!k.bill_payer_id) return;
    const map = k.status === "active" ? kidsByPayer : formerByPayer;
    map.set(k.bill_payer_id, [...(map.get(k.bill_payer_id) ?? []), displayName(k.full_name)]);
  });
  const invByPayer = new Map<string, Invoice[]>();
  invoices.forEach((i) => invByPayer.set(i.bill_payer_id, [...(invByPayer.get(i.bill_payer_id) ?? []), i]));

  const rows = (payers ?? []).map((p: BillPayer) => {
    const inv = invByPayer.get(p.id) ?? [];
    const b = accountBalances(inv, today, credits.filter((c) => c.billPayerId === p.id));
    const paidDates = [
      ...inv.filter((i) => i.status === "paid" && i.paid_at).map((i) => nzDateOf(i.paid_at!)),
      ...inv.flatMap((i) => (i.allocations ?? []).map((a) => a.date)),
      ...credits.filter((c) => c.billPayerId === p.id).map((c) => c.date),
    ].sort();
    return {
      id: p.id,
      name: p.full_name,
      email: p.email?.trim() || null,
      phone: p.phone?.trim() || null,
      children: (kidsByPayer.get(p.id) ?? []).sort((a, z) => a.localeCompare(z)),
      formerChildren: (formerByPayer.get(p.id) ?? []).sort((a, z) => a.localeCompare(z)),
      invoiceCount: inv.length,
      outstanding: b.outstanding,
      overdue: b.overdue,
      credit: b.credit,
      reference: bankReferenceOf(p as any),
      lastPayment: paidDates.length ? paidDates[paidDates.length - 1] : null,
      automaticPayment: (prefsByPayer.get(p.id)?.paymentMethod ?? (p.pays_by_automatic_payment ? "automatic_payment" : "bank_transfer")) === "automatic_payment",
      flags: flagsFor(prefsByPayer.get(p.id) ?? null, inv, credits.filter((c) => c.billPayerId === p.id), b.net, today),
    };
  });
  return { today, rows };
}

export type StatementSend = {
  id: string;
  recipient: string;
  subject: string;
  status: string;
  sentAt: string | null;
  createdAt: string;
  error: string | null;
};

export const STATEMENT_TEMPLATE_KEY = "statement";

export async function getStatementHistory(billPayerId: string): Promise<StatementSend[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("email_messages")
    .select("id, recipient_email, subject, status, sent_at, created_at, error_message")
    .eq("template_key", STATEMENT_TEMPLATE_KEY)
    .eq("bill_payer_id", billPayerId)
    .order("created_at", { ascending: false })
    .limit(25);
  return (data ?? []).map((r: any) => ({
    id: r.id,
    recipient: r.recipient_email,
    subject: r.subject,
    status: r.status,
    sentAt: r.sent_at,
    createdAt: r.created_at,
    error: r.error_message,
  }));
}

export type FamilyAccountDetail = {
  today: string;
  account: BillPayer;
  children: Array<{ id: string; full_name: string; status: string }>;
  invoices: Invoice[];
  ledger: LedgerEntry[];
  balances: ReturnType<typeof accountBalances>;
  payments: PaymentEvent[];
  statements: StatementSend[];
  /** 0103: Billing & payment settings (null = none saved yet), and whether 0103 has been run. */
  billing: { ready: boolean; prefs: FamilyBillingPreferences | null };
  /** Each charge and payment with the running balance (payments grouped as the family made them). */
  history: HistoryRow[];
  /** Approved or scheduled invoices not sent yet: not owed until they are. */
  upcoming: { count: number; total: number; nextSend: string | null };
  /** The latest invoice issued (this family's weekly fees), if any. */
  latestInvoice: { number: string; total: number; weekStart: string } | null;
  /** When the next payment is expected (from Billing & payment settings), if set. */
  nextExpectedPayment: string | null;
  /** 0105 is in place, so credit can be carried onto invoices. */
  creditCanApply: boolean;
  /** Things to check on the account (from approved payments only). */
  flags: PaymentFlag[];
  reference: { current: string | null; saved: boolean; manual: boolean; childId: string | null; previous: string[] };
};

export async function getFamilyAccountDetail(id: string): Promise<FamilyAccountDetail | null> {
  const today = nzTodayDateString();
  const supabase = createClient();
  const { data: account } = await supabase.from("bill_payers").select("*").eq("id", id).maybeSingle();
  if (!account) return null;
  const [{ data: kids }, invoices, statements, credits, ready, prefs, current, history] = await Promise.all([
    supabase.from("children").select("id, full_name, status").eq("bill_payer_id", id).order("full_name"),
    getInvoicesList({ billPayerId: id }),
    getStatementHistory(id),
    getFamilyCredits(id),
    billingPreferencesReady(supabase),
    getFamilyBillingPreferences(supabase, id),
    bankReferenceFor(supabase, id, { save: false }).catch(() => bankReferenceOf(account as BillPayer)),
    (supabase.from("bill_payer_reference_history") as any).select("reference, replaced_at").eq("bill_payer_id", id).order("replaced_at", { ascending: false }),
  ]);
  const bp = account as BillPayer;
  const previous = Array.from(new Set([...((history?.error ? [] : history?.data ?? []) as Array<{ reference: string }>).map((h) => h.reference), ...(bp.payment_reference ? [bp.payment_reference] : [])])).filter((r) => r && r !== current);
  const issued = invoices.filter((i) => i.status === "sent" || i.status === "paid").sort((a, b) => (a.week_start_date < b.week_start_date ? 1 : a.week_start_date > b.week_start_date ? -1 : 0));
  const waiting = invoices.filter((i) => i.status === "draft" && i.approved_at && !i.last_send_error);
  const payments = paymentEvents(invoices, [], credits);
  const creditCanApply = !(await (supabase.from("fee_payment_allocations") as any).select("applied_from").limit(1)).error;
  return {
    history: transactionHistory(invoices, credits),
    upcoming: {
      count: waiting.length,
      total: round2(waiting.reduce((n, i) => n + i.total_due, 0)),
      nextSend: waiting.map((i) => i.scheduled_for).filter((x): x is string => Boolean(x)).sort()[0] ?? null,
    },
    // Weekly fees: the latest weekly invoice, not a starting balance.
    latestInvoice: (() => {
      const w = issued.find((i) => !i.transition_run_id);
      return w ? { number: w.invoice_number, total: w.total_due, weekStart: w.week_start_date } : null;
    })(),
    nextExpectedPayment: prefs ? nextExpectedPayment(prefs, today, payments[0]?.date ?? null) : null,
    creditCanApply,
    flags: flagsFor(prefs, invoices, credits, accountBalances(invoices, today, credits).net, today),
    billing: { ready, prefs },
    reference: { current, saved: Boolean(bp.bank_reference), manual: bp.bank_reference_manual === true, childId: bp.bank_reference_child_id ?? null, previous },
    today,
    account: account as BillPayer,
    children: (kids ?? []) as Array<{ id: string; full_name: string; status: string }>,
    invoices,
    ledger: ledgerEntries(invoices, credits),
    balances: accountBalances(invoices, today, credits),
    payments: paymentEvents(invoices, [], credits),
    statements,
  };
}

// ---------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------

export type StatementData = {
  today: string;
  account: BillPayer;
  /** The bank reference this family is asked to use (worked out, not saved, if they don't have one yet). */
  reference: string | null;
  /** 0103: statements are switched off in the family's Billing & payment settings. */
  statementsOff: boolean;
  children: string[];
  statement: StatementSummary;
  unpaid: Invoice[];
};

/** A family account's statement for `from`…`to`, from its invoices. */
export async function getStatementData(billPayerId: string, from: string, to: string): Promise<StatementData | null> {
  const today = nzTodayDateString();
  const supabase = createClient();
  const { data: account } = await supabase.from("bill_payers").select("*").eq("id", billPayerId).maybeSingle();
  if (!account) return null;
  const [{ data: kids }, invoices, credits, reference, prefs] = await Promise.all([
    supabase.from("children").select("full_name").eq("bill_payer_id", billPayerId).eq("status", "active").order("full_name"),
    getInvoicesList({ billPayerId }),
    getFamilyCredits(billPayerId),
    bankReferenceFor(supabase, billPayerId, { save: false }).catch(() => bankReferenceOf(account as BillPayer)),
    getFamilyBillingPreferences(supabase, billPayerId),
  ]);
  // 0160: whole weeks in the period with no fees for this family (information only).
  const firstMonday = mondayOfDateString(from) < from ? addDays(mondayOfDateString(from), 7) : mondayOfDateString(from);
  const noFee = await getFamilyNoFeeWeeks(billPayerId, firstMonday, to).catch(() => []);
  const noFeeWeeks = noFee.filter((w) => w.whole).map((w) => ({ week: w.week, reason: w.reason, children: w.lines.map((l) => l.childName) }));
  return {
    today,
    account: account as BillPayer,
    reference,
    statementsOff: prefs?.statementFrequency === "disabled",
    children: (kids ?? []).map((k: { full_name: string }) => k.full_name),
    statement: { ...buildStatement(invoices, from, to, credits), ...(noFeeWeeks.length ? { noFeeWeeks } : {}) },
    unpaid: invoices.filter((i) => i.status === "sent").sort((a, b) => (a.issued_date < b.issued_date ? -1 : 1)),
  };
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

export function getEmailSendingStatus() {
  const configured = Boolean(process.env.RESEND_API_KEY);
  const fromAddress = process.env.INVOICE_FROM_EMAIL || null;
  return { configured, fromAddress };
}
