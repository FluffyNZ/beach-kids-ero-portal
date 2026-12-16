import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { fmtDate } from "@/lib/finance-format";
import { candidatesFor } from "@/lib/expenses/statement-csv";
import { gstOf, suggestFor, xeroAccountText, type Suggestion } from "@/lib/expenses/suggest";
import type { XeroLine } from "@/lib/xero/client";

// Finance → Match expenses. Reads the bank feed the Fees sync already
// stores (fee_bank_receipts, money out only) plus any bank statement CSV
// lines not in Xero, and each one's review. Admin only, like the bank
// feed itself. Nothing here writes anywhere.

export type ExpenseStatus = "awaiting" | "approved" | "excluded";

export type ExpenseItem = {
  key: string;
  source: "xero" | "csv";
  receiptId: string | null;
  lineId: string | null;
  date: string;
  payee: string | null;
  reference: string | null;
  description: string | null;
  amount: number;
  xeroType: string | null;
  xeroStatus: string | null;
  isReconciled: boolean | null;
  xeroAccount: string | null;
  lines: XeroLine[];
  lineAmountTypes: string | null;
  gst: number | null;
  suggestion: Suggestion;
  status: ExpenseStatus;
  categoryId: string | null;
  excludeType: string | null;
  excludeReason: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  version: number | null;
  needsRecheck: boolean;
  recheckReason: string | null;
  /** A Xero transaction also found in a bank statement import. */
  inStatement: boolean;
  /** CSV lines only: Xero transactions that may be the same money. */
  candidates: Array<{ receiptId: string; date: string; payee: string | null; amount: number }>;
};

export type ExpenseCategory = { id: string; name: string; parentId: string | null; sortOrder: number };

export type FundingPeriodSummary = {
  id: string;
  label: string;
  periodStart: string;
  periodEnd: string;
  paymentDate: string;
  nextPaymentDate: string | null;
  receipt: { id: string; date: string; amount: number; payerName: string | null } | null;
};

export type MatchExpensesData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | {
      state: "ready";
      today: string;
      from: string;
      to: string;
      /** Where "from" came from, in words. */
      fromNote: string;
      connection: { bankAccountName: string | null; connected: boolean };
      lastSync: { at: string; from: string; to: string } | null;
      periods: FundingPeriodSummary[];
      categories: ExpenseCategory[];
      items: ExpenseItem[];
      imports: number;
    };

function d10(v: any): string {
  return String(v).slice(0, 10);
}

/** The period whose dates include today, else the latest that has started. */
export function currentPeriod<T extends { periodStart: string; periodEnd: string }>(periods: T[], today: string): T | null {
  return periods.find((p) => p.periodStart <= today && p.periodEnd >= today) ?? periods.filter((p) => p.periodStart <= today).sort((a, b) => b.periodStart.localeCompare(a.periodStart))[0] ?? null;
}

export async function getMatchExpensesData(range: { from?: string; to?: string } = {}): Promise<MatchExpensesData> {
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return { state: "not_authorised" };
  const supabase = createClient();
  const today = nzTodayDateString();

  const [reviewsProbe, periodsRes, categoriesRes, connRes, syncRes, importsRes] = await Promise.all([
    (supabase.from("expense_reviews") as any).select("id").limit(1),
    (supabase.from("funding_periods") as any).select("*").order("period_start", { ascending: false }),
    (supabase.from("expense_categories") as any).select("id, name, parent_id, sort_order, archived_at").is("archived_at", null).order("sort_order"),
    supabase.from("xero_connection").select("bank_account_id, bank_account_name, tenant_id").eq("id", true).maybeSingle(),
    (supabase.from("fee_payment_syncs") as any).select("finished_at, from_date, to_date, ok").eq("ok", true).order("started_at", { ascending: false }).limit(1),
    (supabase.from("bank_statement_imports") as any).select("id", { count: "exact", head: true }),
  ]);
  if (reviewsProbe.error || periodsRes.error || categoriesRes.error) return { state: "needs_update" };

  const periodRows = (periodsRes.data ?? []) as any[];
  const receiptIds = periodRows.map((p) => p.receipt_id).filter(Boolean);
  const { data: depositRows } = receiptIds.length
    ? await (supabase.from("fee_bank_receipts") as any).select("id, txn_date, amount, payer_name").in("id", receiptIds)
    : { data: [] as any[] };
  const deposits = new Map(((depositRows ?? []) as any[]).map((r) => [r.id, r]));
  const periods: FundingPeriodSummary[] = periodRows.map((p) => {
    const r = p.receipt_id ? deposits.get(p.receipt_id) : null;
    return {
      id: p.id,
      label: p.label,
      periodStart: d10(p.period_start),
      periodEnd: d10(p.period_end),
      paymentDate: d10(p.payment_date),
      nextPaymentDate: p.next_payment_date ? d10(p.next_payment_date) : null,
      receipt: r ? { id: r.id, date: d10(r.txn_date), amount: Number(r.amount), payerName: r.payer_name ?? null } : null,
    };
  });

  // From: the confirmed funding deposit of the current period, else its first day.
  const cur = currentPeriod(periods, today);
  let from = range.from && /^\d{4}-\d{2}-\d{2}$/.test(range.from) ? range.from : "";
  let fromNote = "";
  if (!from) {
    if (cur?.receipt) {
      from = cur.receipt.date;
      fromNote = `From the funding payment received ${fmtDate(cur.receipt.date)} (${cur.label})`;
    } else if (cur) {
      from = cur.periodStart;
      fromNote = `From the start of ${cur.label} — the funding payment hasn't been confirmed yet`;
    } else {
      from = today.slice(0, 8) + "01";
      fromNote = "From the start of this month — no funding period set up";
    }
  } else fromNote = "Dates you chose";
  const to = range.to && /^\d{4}-\d{2}-\d{2}$/.test(range.to) ? range.to : today;

  const conn = connRes.data as any;
  let q = (supabase.from("fee_bank_receipts") as any)
    .select("*")
    .eq("source", "bank_transaction")
    .eq("direction", "out")
    .gte("txn_date", from)
    .lte("txn_date", to)
    .order("txn_date", { ascending: false });
  if (conn?.bank_account_id) q = q.eq("bank_account_id", conn.bank_account_id);
  const [receiptsRes, linesRes] = await Promise.all([
    q,
    (supabase.from("bank_statement_lines") as any).select("*").eq("direction", "out").gte("txn_date", from).lte("txn_date", to).order("txn_date", { ascending: false }),
  ]);
  const receipts = (receiptsRes.data ?? []) as any[];
  const csvLines = (linesRes.data ?? []) as any[];

  const ids = receipts.map((r) => r.id);
  const lineIds = csvLines.map((l) => l.id);
  const reviews: any[] = [];
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await (supabase.from("expense_reviews") as any).select("*").in("receipt_id", ids.slice(i, i + 300));
    reviews.push(...((data ?? []) as any[]));
  }
  for (let i = 0; i < lineIds.length; i += 300) {
    const { data } = await (supabase.from("expense_reviews") as any).select("*").in("statement_line_id", lineIds.slice(i, i + 300));
    reviews.push(...((data ?? []) as any[]));
  }
  const byReceipt = new Map(reviews.filter((r) => r.receipt_id).map((r) => [r.receipt_id, r]));
  const byLine = new Map(reviews.filter((r) => r.statement_line_id).map((r) => [r.statement_line_id, r]));
  const { data: linkedRows } = ids.length ? await (supabase.from("bank_statement_lines") as any).select("matched_receipt_id").in("matched_receipt_id", ids) : { data: [] as any[] };
  const inStatement = new Set(((linkedRows ?? []) as any[]).map((l) => l.matched_receipt_id));
  const names = await getProfilesMap().catch(() => new Map<string, { full_name: string }>());

  const reviewPart = (rv: any) => ({
    status: (rv?.status ?? "awaiting") as ExpenseStatus,
    categoryId: rv?.category_id ?? null,
    excludeType: rv?.exclude_type ?? null,
    excludeReason: rv?.exclude_reason ?? null,
    decidedAt: rv?.decided_at ?? null,
    decidedByName: rv?.decided_by ? (names as Map<string, { full_name: string }>).get(rv.decided_by)?.full_name ?? null : null,
    version: rv?.version ?? null,
    needsRecheck: !!rv?.needs_recheck,
    recheckReason: rv?.recheck_reason ?? null,
  });

  const items: ExpenseItem[] = receipts.map((r) => {
    const lines = (Array.isArray(r.xero_lines) ? r.xero_lines : []) as XeroLine[];
    return {
      key: `x:${r.id}`,
      source: "xero",
      receiptId: r.id,
      lineId: null,
      date: d10(r.txn_date),
      payee: r.payer_name ?? null,
      reference: r.reference ?? null,
      description: r.details ?? null,
      amount: Number(r.amount),
      xeroType: r.xero_type ?? null,
      xeroStatus: r.xero_status ?? null,
      isReconciled: r.is_reconciled ?? null,
      xeroAccount: xeroAccountText(lines),
      lines,
      lineAmountTypes: r.line_amount_types ?? null,
      gst: gstOf({ totalTax: r.total_tax === null || r.total_tax === undefined ? null : Number(r.total_tax), lines }),
      suggestion: r.is_transfer ? { kind: "exclude", type: "transfer", from: "Xero marks it as a bank transfer" } : suggestFor({ lines, payee: r.payer_name }),
      ...reviewPart(byReceipt.get(r.id)),
      inStatement: inStatement.has(r.id),
      candidates: [],
    };
  });

  // CSV lines not linked to a Xero transaction (linked ones are the Xero row).
  const free = csvLines.filter((l) => !l.matched_receipt_id);
  if (free.length) {
    const lo = free.map((l) => d10(l.txn_date)).sort()[0];
    const hi = free.map((l) => d10(l.txn_date)).sort().slice(-1)[0];
    const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
    let cq = (supabase.from("fee_bank_receipts") as any).select("id, txn_date, amount, direction, payer_name").eq("source", "bank_transaction").eq("direction", "out").gte("txn_date", shift(lo, -3)).lte("txn_date", shift(hi, 3));
    if (conn?.bank_account_id) cq = cq.eq("bank_account_id", conn.bank_account_id);
    const { data: near } = await cq;
    const nearRows = ((near ?? []) as any[]).map((r) => ({ id: r.id, date: d10(r.txn_date), amount: Number(r.amount), direction: r.direction, linked: inStatement.has(r.id), payee: r.payer_name ?? null }));
    for (const l of free) {
      const line = { id: l.id, date: d10(l.txn_date), amount: Number(l.amount), direction: l.direction as "out", linked: false };
      const cands = candidatesFor(line, nearRows).map((c) => {
        const full = nearRows.find((n) => n.id === c.id)!;
        return { receiptId: c.id, date: c.date, payee: full.payee, amount: c.amount };
      });
      items.push({
        key: `c:${l.id}`,
        source: "csv",
        receiptId: null,
        lineId: l.id,
        date: d10(l.txn_date),
        payee: l.payee ?? null,
        reference: [l.particulars, l.code, l.reference].filter(Boolean).join(" ") || null,
        description: l.description ?? null,
        amount: Number(l.amount),
        xeroType: null,
        xeroStatus: null,
        isReconciled: null,
        xeroAccount: null,
        lines: [],
        lineAmountTypes: null,
        gst: null,
        suggestion: (l.payee ?? "").trim().toLowerCase() === "drawings" ? { kind: "exclude", type: "drawings", from: "Payee “Drawings”" } : null,
        ...reviewPart(byLine.get(l.id)),
        inStatement: false,
        candidates: cands,
      });
    }
  }
  items.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);

  const sync = ((syncRes.data ?? []) as any[])[0];
  return {
    state: "ready",
    today,
    from,
    to,
    fromNote,
    connection: { connected: !!conn?.tenant_id, bankAccountName: conn?.bank_account_name ?? null },
    lastSync: sync ? { at: sync.finished_at, from: d10(sync.from_date), to: d10(sync.to_date) } : null,
    periods,
    categories: ((categoriesRes.data ?? []) as any[]).map((c) => ({ id: c.id, name: c.name, parentId: c.parent_id ?? null, sortOrder: c.sort_order })),
    items,
    imports: importsRes.count ?? 0,
  };
}

export type ExpenseHistoryEntry = { at: string; action: string; fromStatus: string | null; toStatus: string | null; categoryName: string | null; excludeType: string | null; reason: string | null; amount: number | null; actorName: string | null };

export async function getExpenseHistory(target: { receiptId?: string | null; lineId?: string | null }): Promise<ExpenseHistoryEntry[]> {
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return [];
  const supabase = createClient();
  let rq = (supabase.from("expense_reviews") as any).select("id");
  rq = target.receiptId ? rq.eq("receipt_id", target.receiptId) : rq.eq("statement_line_id", target.lineId);
  const { data: rv } = await rq.maybeSingle();
  if (!rv) return [];
  const [{ data: events }, { data: cats }, names] = await Promise.all([
    (supabase.from("expense_review_events") as any).select("*").eq("review_id", rv.id).order("at", { ascending: true }),
    (supabase.from("expense_categories") as any).select("id, name"),
    getProfilesMap().catch(() => new Map<string, { full_name: string }>()),
  ]);
  const catName = new Map(((cats ?? []) as any[]).map((c) => [c.id, c.name]));
  return ((events ?? []) as any[]).map((e) => ({
    at: e.at,
    action: e.action,
    fromStatus: e.from_status ?? null,
    toStatus: e.to_status ?? null,
    categoryName: e.category_id ? catName.get(e.category_id) ?? null : null,
    excludeType: e.exclude_type ?? null,
    reason: e.reason ?? null,
    amount: e.amount === null || e.amount === undefined ? null : Number(e.amount),
    actorName: e.actor ? (names as Map<string, { full_name: string }>).get(e.actor)?.full_name ?? null : null,
  }));
}
