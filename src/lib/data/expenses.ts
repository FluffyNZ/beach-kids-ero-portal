import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { fmtDate } from "@/lib/finance-format";
import { candidatesFor } from "@/lib/expenses/statement-csv";
import { gstOf, suggestFor, xeroAccountText, type Suggestion } from "@/lib/expenses/suggest";
import type { XeroLine } from "@/lib/xero/client";
import { payeeKey, ruleFor, supplierFor, type PayeeRule } from "@/lib/expenses/rules";

/** Bank text with its padding and repeated spaces taken out. */
function clean(v: unknown): string | null {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s || null;
}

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
  /** Who was paid, as the bank wrote it when a bank statement line is
   * linked (e.g. "MITRE 10 MEGA TAUPO"), else Xero's contact. */
  payee: string | null;
  /** Xero's contact on the transaction (e.g. "Drawings"); null for CSV lines. */
  xeroContact: string | null;
  /** The bank statement line's own details, when one is linked or this is one. */
  bank: { payee: string | null; particulars: string | null; code: string | null; reference: string | null; description: string | null } | null;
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
  // Stage 2 (0129)
  supplierId: string | null;
  /** From a payee rule, or a supplier with exactly the payee's name. */
  suggestedSupplierId: string | null;
  explanation: string | null;
  notes: string | null;
  recurring: string | null;
  stockOrderId: string | null;
  noReceiptNeeded: boolean;
  attachments: ExpenseAttachment[];
  splits: ExpenseSplit[];
  rule: PayeeRule | null;
  /** Approved spending with no receipt and no "not needed" tick. */
  missingReceipt: boolean;
};

export type ExpenseAttachment = { id: string; fileName: string; contentType: string; sizeBytes: number; uploadedAt: string; uploadedByName: string | null };
export type ExpenseSplit = { categoryId: string; subcategoryId: string | null; roomId: string | null; amount: number; gst: number | null; gstCalculated: boolean };
export type ExpenseSupplier = { id: string; name: string; inStockOrders: boolean; archivedAt: string | null };
export type ExpenseStockOrder = { id: string; supplierId: string | null; supplierName: string | null; placedOn: string; reference: string | null };

/** Archived ones are included (past approvals still name them) but can't be
 * chosen for new approvals. */
export type ExpenseCategory = { id: string; name: string; parentId: string | null; sortOrder: number; archived: boolean };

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
      /** Stage 2 (0129) is in place. */
      stage2Ready: boolean;
      suppliers: ExpenseSupplier[];
      rooms: Array<{ id: string; name: string }>;
      rules: PayeeRule[];
      stockOrders: ExpenseStockOrder[];
    };

function d10(v: any): string {
  return String(v).slice(0, 10);
}

/** Every row a query returns, a page at a time: the API stops at 1,000 rows,
 * and a financial year of bank lines is more than that. */
export async function allRows(make: () => any, page = 1000): Promise<{ data: any[]; error: any }> {
  const out: any[] = [];
  for (let at = 0; ; at += page) {
    const { data, error } = await make().range(at, at + page - 1);
    if (error) return { data: out, error };
    out.push(...((data ?? []) as any[]));
    if (!data || data.length < page) return { data: out, error: null };
  }
}

/** Rows whose column is in a long list of ids, asked for in short batches
 * (a long list doesn't fit in one request). */
export async function rowsIn(make: () => any, column: string, ids: string[], batch = 300): Promise<{ data: any[]; error: any }> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += batch) {
    const { data, error } = await make().in(column, ids.slice(i, i + batch));
    if (error) return { data: out, error };
    out.push(...((data ?? []) as any[]));
  }
  return { data: out, error: null };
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
    (supabase.from("expense_categories") as any).select("id, name, parent_id, sort_order, archived_at").order("sort_order"),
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
  const outgoing = () => {
    let q = (supabase.from("fee_bank_receipts") as any)
      .select("*")
      .eq("source", "bank_transaction")
      .eq("direction", "out")
      .gte("txn_date", from)
      .lte("txn_date", to)
      .order("txn_date", { ascending: false })
      .order("id");
    if (conn?.bank_account_id) q = q.eq("bank_account_id", conn.bank_account_id);
    return q;
  };
  const [receiptsRes, linesRes] = await Promise.all([
    allRows(outgoing),
    allRows(() => (supabase.from("bank_statement_lines") as any).select("*").eq("direction", "out").gte("txn_date", from).lte("txn_date", to).order("txn_date", { ascending: false }).order("id")),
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
  // Stage 2 (0129): parts, receipts, suppliers, rooms, rules, stock orders.
  const reviewIds = reviews.map((r) => r.id);
  const [splitsRes, attRes, suppliersRes, roomsRes, rulesRes, ordersRes] = await Promise.all([
    reviewIds.length ? rowsIn(() => (supabase.from("expense_splits") as any).select("*").order("sort_order"), "review_id", reviewIds) : (supabase.from("expense_splits") as any).select("id").limit(1),
    reviewIds.length ? rowsIn(() => (supabase.from("expense_attachments") as any).select("*").is("removed_at", null).order("uploaded_at"), "review_id", reviewIds) : Promise.resolve({ data: [], error: null }),
    (supabase.from("stock_suppliers") as any).select("*").order("name"),
    (supabase.from("roster_rooms") as any).select("id, name, sort_order").order("sort_order"),
    (supabase.from("expense_payee_rules") as any).select("*"),
    (supabase.from("stock_orders") as any).select("id, supplier_id, placed_on, reference").gte("placed_on", new Date(Date.parse(`${from}T00:00:00Z`) - 120 * 86400000).toISOString().slice(0, 10)).order("placed_on", { ascending: false }),
  ]);
  const stage2Ready = !splitsRes.error && !rulesRes.error;
  const splitsBy = new Map<string, ExpenseSplit[]>();
  for (const x of stage2Ready && reviewIds.length ? ((splitsRes.data ?? []) as any[]) : []) {
    splitsBy.set(x.review_id, [...(splitsBy.get(x.review_id) ?? []), { categoryId: x.category_id, subcategoryId: x.subcategory_id ?? null, roomId: x.room_id ?? null, amount: Number(x.amount), gst: x.gst_amount === null || x.gst_amount === undefined ? null : Number(x.gst_amount), gstCalculated: !!x.gst_calculated }]);
  }
  const attBy = new Map<string, ExpenseAttachment[]>();
  for (const a of stage2Ready ? ((attRes.data ?? []) as any[]) : []) {
    attBy.set(a.review_id, [...(attBy.get(a.review_id) ?? []), { id: a.id, fileName: a.file_name, contentType: a.content_type, sizeBytes: Number(a.size_bytes), uploadedAt: a.uploaded_at, uploadedByName: null }]);
  }
  const suppliers: ExpenseSupplier[] = ((suppliersRes.data ?? []) as any[]).map((x) => ({ id: x.id, name: x.name, inStockOrders: x.in_stock_orders !== false, archivedAt: x.archived_at ?? null }));
  // Float is a roster room for staff, not somewhere money is spent.
  const rooms = ((roomsRes.data ?? []) as any[]).filter((r) => !/^float$/i.test(String(r.name).trim())).map((r) => ({ id: r.id as string, name: r.name as string }));
  const rules: PayeeRule[] = stage2Ready
    ? ((rulesRes.data ?? []) as any[]).map((r) => ({ id: r.id, payeeKey: r.payee_key, payeeLabel: r.payee_label, supplierId: r.supplier_id ?? null, categoryId: r.category_id ?? null, subcategoryId: r.subcategory_id ?? null, roomId: r.room_id ?? null, roomIsCentre: !!r.room_is_centre }))
    : [];
  const supplierName = new Map(suppliers.map((x) => [x.id, x.name]));
  const stockOrders: ExpenseStockOrder[] = ((ordersRes.data ?? []) as any[]).map((o) => ({ id: o.id, supplierId: o.supplier_id ?? null, supplierName: o.supplier_id ? supplierName.get(o.supplier_id) ?? null : null, placedOn: d10(o.placed_on), reference: o.reference ?? null }));
  const categoryNames = new Map(((categoriesRes.data ?? []) as any[]).filter((c) => !c.archived_at).map((c) => [c.id, c.name]));
  const stage2Part = (rv: any, payee: string | null, status: string): Partial<ExpenseItem> => {
    const rule = ruleFor(payee, rules);
    const attachments = rv ? attBy.get(rv.id) ?? [] : [];
    const noReceiptNeeded = !!rv?.no_receipt_needed;
    return {
      supplierId: rv?.supplier_id ?? null,
      suggestedSupplierId: rule?.supplierId ?? supplierFor(payee, suppliers)?.id ?? null,
      explanation: rv?.explanation ?? null,
      notes: rv?.notes ?? null,
      recurring: rv?.recurring ?? null,
      stockOrderId: rv?.stock_order_id ?? null,
      noReceiptNeeded,
      attachments,
      splits: rv ? splitsBy.get(rv.id) ?? [] : [],
      rule,
      missingReceipt: stage2Ready && status === "approved" && attachments.length === 0 && !noReceiptNeeded,
    };
  };
  /** A payee rule's category wins over the Xero account's. */
  const withRule = (payee: string | null, s: Suggestion): Suggestion => {
    const rule = ruleFor(payee, rules);
    const name = rule?.categoryId ? categoryNames.get(rule.categoryId) : null;
    return name ? { kind: "category", name, from: `your rule for “${rule!.payeeLabel}”` } : s;
  };

  const byReceipt = new Map(reviews.filter((r) => r.receipt_id).map((r) => [r.receipt_id, r]));
  const byLine = new Map(reviews.filter((r) => r.statement_line_id).map((r) => [r.statement_line_id, r]));
  // Bank statement lines linked to these Xero transactions: the bank's own
  // payee and particulars, which Xero's API doesn't give for coded payments.
  const { data: linkedRows } = ids.length
    ? await rowsIn(() => (supabase.from("bank_statement_lines") as any).select("matched_receipt_id, payee, particulars, code, reference, description"), "matched_receipt_id", ids)
    : { data: [] as any[] };
  const inStatement = new Set(((linkedRows ?? []) as any[]).map((l) => l.matched_receipt_id));
  const bankOf = (l: any) => (l ? { payee: clean(l.payee), particulars: clean(l.particulars), code: clean(l.code), reference: clean(l.reference), description: clean(l.description) } : null);
  const linkedBank = new Map(((linkedRows ?? []) as any[]).map((l) => [l.matched_receipt_id, bankOf(l)]));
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
    const bank = linkedBank.get(r.id) ?? null;
    const shown = bank?.payee ?? r.payer_name ?? null;
    return {
      key: `x:${r.id}`,
      source: "xero",
      receiptId: r.id,
      lineId: null,
      date: d10(r.txn_date),
      payee: shown,
      xeroContact: r.payer_name ?? null,
      bank,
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
      suggestion: r.is_transfer ? { kind: "exclude", type: "transfer", from: "Xero marks it as a bank transfer" } : withRule(ruleFor(shown, rules) ? shown : r.payer_name ?? null, suggestFor({ lines, payee: r.payer_name })),
      ...reviewPart(byReceipt.get(r.id)),
      ...(stage2Part(byReceipt.get(r.id), ruleFor(shown, rules) || (shown && suppliers.some((x) => payeeKey(x.name) === payeeKey(shown))) ? shown : r.payer_name ?? null, byReceipt.get(r.id)?.status ?? "awaiting") as any),
      inStatement: inStatement.has(r.id),
      candidates: [],
    } as ExpenseItem;
  });

  // CSV lines not linked to a Xero transaction (linked ones are the Xero row).
  const free = csvLines.filter((l) => !l.matched_receipt_id);
  if (free.length) {
    const lo = free.map((l) => d10(l.txn_date)).sort()[0];
    const hi = free.map((l) => d10(l.txn_date)).sort().slice(-1)[0];
    const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
    const { data: near } = await allRows(() => {
      let cq = (supabase.from("fee_bank_receipts") as any).select("id, txn_date, amount, direction, payer_name").eq("source", "bank_transaction").eq("direction", "out").gte("txn_date", shift(lo, -3)).lte("txn_date", shift(hi, 3)).order("txn_date").order("id");
      if (conn?.bank_account_id) cq = cq.eq("bank_account_id", conn.bank_account_id);
      return cq;
    });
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
        payee: clean(l.payee),
        xeroContact: null,
        bank: bankOf(l),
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
        suggestion: (l.payee ?? "").trim().toLowerCase() === "drawings" ? { kind: "exclude", type: "drawings", from: "Payee “Drawings”" } : withRule(l.payee ?? null, null),
        ...reviewPart(byLine.get(l.id)),
        ...(stage2Part(byLine.get(l.id), l.payee ?? null, byLine.get(l.id)?.status ?? "awaiting") as any),
        inStatement: false,
        candidates: cands,
      } as ExpenseItem);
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
    categories: ((categoriesRes.data ?? []) as any[]).map((c) => ({ id: c.id, name: c.name, parentId: c.parent_id ?? null, sortOrder: c.sort_order, archived: !!c.archived_at })),
    items,
    imports: importsRes.count ?? 0,
    stage2Ready,
    suppliers,
    rooms,
    rules,
    stockOrders,
  };
}

export type ExpenseHistoryEntry = { at: string; action: string; fromStatus: string | null; toStatus: string | null; categoryName: string | null; excludeType: string | null; reason: string | null; amount: number | null; actorName: string | null; summary: string | null };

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
    summary: historySummary(e, catName),
  }));
}

const FIELD_LABEL: Record<string, string> = { supplier_id: "supplier", explanation: "explanation", notes: "notes", recurring: "recurring", stock_order_id: "stock order", no_receipt_needed: "receipt needed" };

/** A short line about what an event changed (from its detail). */
function historySummary(e: any, catName: Map<string, string>): string | null {
  const d = e.detail;
  if (!d || typeof d !== "object") return null;
  if (e.action === "changed" && d.fields) return `Changed ${Object.keys(d.fields).map((k) => FIELD_LABEL[k] ?? k).join(", ")}`;
  if ((e.action === "receipt_added" || e.action === "receipt_removed") && d.file_name) return String(d.file_name);
  if (e.action === "approved" && Array.isArray(d.parts) && d.parts.length > 1) {
    return `${d.parts.length} parts: ${d.parts.map((p: any) => `${catName.get(p.category_id) ?? "?"} $${Number(p.amount).toFixed(2)}`).join(", ")}`;
  }
  return null;
}

export type ExpenseSettingsData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | {
      state: "ready";
      stage2Ready: boolean;
      categories: ExpenseCategory[];
      rules: PayeeRule[];
      suppliers: ExpenseSupplier[];
      rooms: Array<{ id: string; name: string }>;
    };

/** Finance → Match expenses → Categories and rules. Admin only. */
export async function getExpenseSettingsData(): Promise<ExpenseSettingsData> {
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return { state: "not_authorised" };
  const supabase = createClient();
  const [categoriesRes, rulesRes, suppliersRes, roomsRes] = await Promise.all([
    (supabase.from("expense_categories") as any).select("id, name, parent_id, sort_order, archived_at").order("sort_order"),
    (supabase.from("expense_payee_rules") as any).select("*").order("payee_label"),
    (supabase.from("stock_suppliers") as any).select("*").order("name"),
    (supabase.from("roster_rooms") as any).select("id, name, sort_order").order("sort_order"),
  ]);
  if (categoriesRes.error) return { state: "needs_update" };
  const stage2Ready = !rulesRes.error;
  return {
    state: "ready",
    stage2Ready,
    categories: ((categoriesRes.data ?? []) as any[]).map((c) => ({ id: c.id, name: c.name, parentId: c.parent_id ?? null, sortOrder: c.sort_order, archived: !!c.archived_at })),
    rules: stage2Ready
      ? ((rulesRes.data ?? []) as any[]).map((r) => ({ id: r.id, payeeKey: r.payee_key, payeeLabel: r.payee_label, supplierId: r.supplier_id ?? null, categoryId: r.category_id ?? null, subcategoryId: r.subcategory_id ?? null, roomId: r.room_id ?? null, roomIsCentre: !!r.room_is_centre }))
      : [],
    suppliers: ((suppliersRes.data ?? []) as any[]).map((x) => ({ id: x.id, name: x.name, inStockOrders: x.in_stock_orders !== false, archivedAt: x.archived_at ?? null })),
    rooms: ((roomsRes.data ?? []) as any[]).filter((r) => !/^float$/i.test(String(r.name).trim())).map((r) => ({ id: r.id as string, name: r.name as string })),
  };
}
