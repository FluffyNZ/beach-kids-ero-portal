import "server-only";
import { bankReferenceOf } from "@/lib/billing/bank-reference";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { getFamilyCredits, getInvoicesList } from "@/lib/data/invoices";
import { invoiceBalance } from "@/lib/finance-format";
import { TRANSITION } from "@/lib/finance-transition";
import { round2, type FeeFamily, type FeeReceipt, type ManualRecord } from "@/lib/fees/matching";

// Fees → Match payments. Bank receipts come from a mixed-use account, so
// only the authorised approver (profiles.role = 'admin', the same check
// the database makes in is_fees_approver) can see or decide them.

export type FeesAccess = { canApprove: boolean; userId: string | null; name: string | null };

export async function getFeesAccess(): Promise<FeesAccess> {
  const profile = await getCurrentProfile();
  return { canApprove: profile?.role === "admin", userId: profile?.id ?? null, name: profile?.full_name ?? null };
}

export type FeeSyncInfo = {
  startedAt: string;
  finishedAt: string | null;
  ok: boolean;
  error: string | null;
  from: string;
  to: string;
  bankAccountName: string | null;
  counts: Record<string, number> | null;
};

export type FeeApprovalRecord = {
  id: string;
  receiptId: string;
  familyId: string | null;
  familyName: string | null;
  kind: "allocate" | "link_invoice" | "link_income";
  linkedLabel: string | null;
  receiptAmount: number;
  allocated: number;
  credit: number;
  unallocated: number;
  balanceBefore: number | null;
  balanceAfter: number | null;
  approvedAt: string;
  approvedByName: string | null;
  reversedAt: string | null;
  reversedByName: string | null;
  reversalReason: string | null;
  lines: { invoiceId: string | null; invoiceNumber: string | null; amount: number }[];
};

export type MatchPaymentsData = {
  ready: boolean; // migration 0088 applied
  canApprove: boolean;
  connection: { connected: boolean; tenantName: string | null; bankAccountName: string | null; bankAccountId: string | null };
  lastSuccessfulSync: FeeSyncInfo | null;
  lastAttempt: FeeSyncInfo | null;
  receipts: FeeReceipt[];
  families: FeeFamily[];
  manual: ManualRecord[];
  approvals: FeeApprovalRecord[];
  /** WINZ taken off families' invoices issued from Earlydesk's start date on — what WINZ is expected to pay. */
  winzInvoiced: number;
  /** Bank lines are listed from this date on. */
  startDate: string;
};

function toSync(row: any): FeeSyncInfo {
  return {
    startedAt: row.started_at,
    finishedAt: row.finished_at ?? null,
    ok: !!row.ok,
    error: row.error ?? null,
    from: String(row.from_date).slice(0, 10),
    to: String(row.to_date).slice(0, 10),
    bankAccountName: row.bank_account_name ?? null,
    counts: row.counts ?? null,
  };
}

export function toReceipt(row: any, names: Map<string, { full_name: string }>): FeeReceipt {
  return {
    id: row.id,
    source: row.source,
    xeroId: row.xero_id,
    xeroType: row.xero_type ?? null,
    direction: row.direction,
    isTransfer: !!row.is_transfer,
    date: String(row.txn_date).slice(0, 10),
    amount: Number(row.amount),
    payerName: row.payer_name ?? null,
    reference: row.reference ?? null,
    details: row.details ?? null,
    xeroInvoiceNumber: row.xero_invoice_number ?? null,
    xeroStatus: row.xero_status ?? null,
    isReconciled: row.is_reconciled ?? null,
    fingerprint: row.fingerprint,
    state: row.state,
    notFeesReason: row.not_fees_reason ?? null,
    decidedAt: row.decided_at ?? null,
    decidedByName: row.decided_by ? names.get(row.decided_by)?.full_name ?? null : null,
    approvalId: row.approval_id ?? null,
    needsRecheck: !!row.needs_recheck,
    recheckReason: row.recheck_reason ?? null,
  };
}

/** Families with their reference, children and open (sent) invoices. Uses
 * the same invoices + approved payments the statements use, so the
 * balances shown here are the statement balances. */
export async function getFeeFamilies(): Promise<FeeFamily[]> {
  const supabase = createClient();
  const [{ data: payers }, { data: kids }, invoices, credits, history] = await Promise.all([
    supabase.from("bill_payers").select("*").order("full_name"),
    supabase.from("children").select("full_name, bill_payer_id, status").not("bill_payer_id", "is", null),
    getInvoicesList(),
    getFamilyCredits(),
    // References a family used before (0103) — still recognised. None before that update.
    (supabase.from("bill_payer_reference_history") as any).select("bill_payer_id, reference"),
  ]);
  const oldRefs = new Map<string, string[]>();
  ((history?.error ? [] : history?.data ?? []) as Array<{ bill_payer_id: string; reference: string }>).forEach((h) => oldRefs.set(h.bill_payer_id, [...(oldRefs.get(h.bill_payer_id) ?? []), h.reference]));
  const kidsByPayer = new Map<string, string[]>();
  ((kids ?? []) as any[]).forEach((c) => {
    const list = kidsByPayer.get(c.bill_payer_id) ?? [];
    list.push(c.full_name);
    kidsByPayer.set(c.bill_payer_id, list);
  });
  const creditByPayer = new Map<string, number>();
  credits.forEach((c) => creditByPayer.set(c.billPayerId, round2((creditByPayer.get(c.billPayerId) ?? 0) + c.amount)));

  return ((payers ?? []) as any[]).map((p) => {
    const open = invoices
      .filter((i) => i.bill_payer_id === p.id && i.status === "sent")
      .map((i) => ({
        id: i.id,
        number: i.invoice_number,
        issuedDate: i.issued_date,
        dueDate: i.due_date,
        total: Number(i.total_due),
        owed: round2(invoiceBalance(i) ?? 0),
      }))
      .filter((i) => i.owed > 0.005);
    const owed = round2(open.reduce((n, i) => n + i.owed, 0));
    return {
      id: p.id,
      name: p.full_name,
      reference: bankReferenceOf(p),
      references: [p.bank_reference, p.payment_reference, ...(oldRefs.get(p.id) ?? [])].filter(Boolean),
      childNames: kidsByPayer.get(p.id) ?? [],
      balance: round2(owed - (creditByPayer.get(p.id) ?? 0)),
      openInvoices: open,
    };
  });
}

export async function getMatchPaymentsData(): Promise<MatchPaymentsData> {
  const supabase = createClient();
  const access = await getFeesAccess();
  const { data: conn } = await supabase.from("xero_connection").select("*").eq("id", true).maybeSingle();
  const connection = {
    connected: !!(conn as any)?.tenant_id && !!(conn as any)?.refresh_token,
    tenantName: (conn as any)?.tenant_name ?? null,
    bankAccountName: (conn as any)?.bank_account_name ?? null,
    bankAccountId: (conn as any)?.bank_account_id ?? null,
  };
  const empty: MatchPaymentsData = {
    ready: true,
    canApprove: access.canApprove,
    connection,
    lastSuccessfulSync: null,
    lastAttempt: null,
    receipts: [],
    families: [],
    manual: [],
    approvals: [],
    winzInvoiced: 0,
    startDate: TRANSITION.startDate,
  };
  if (!access.canApprove) return empty;

  const probe = await (supabase.from("fee_bank_receipts") as any).select("id").limit(1);
  if (probe.error) return { ...empty, ready: false };

  const [names, families, invoices, receiptsRes, syncsRes, okSyncRes, approvalsRes, allocRes, incomeRes] = await Promise.all([
    getProfilesMap(),
    getFeeFamilies(),
    getInvoicesList(),
    // Only money received from Earlydesk's financial start date on: earlier
    // lines belong to the old system and are never matched here.
    (supabase.from("fee_bank_receipts") as any).select("*").gte("txn_date", TRANSITION.startDate).order("txn_date", { ascending: false }).limit(2000),
    (supabase.from("fee_payment_syncs") as any).select("*").order("started_at", { ascending: false }).limit(1),
    (supabase.from("fee_payment_syncs") as any).select("*").eq("ok", true).order("finished_at", { ascending: false }).limit(1),
    (supabase.from("fee_payment_approvals") as any).select("*").order("approved_at", { ascending: false }).limit(500),
    (supabase.from("fee_payment_allocations") as any).select("id, approval_id, invoice_id, amount"),
    supabase.from("finance_income").select("*").eq("status", "received"),
  ]);

  const receipts: FeeReceipt[] = ((receiptsRes.data ?? []) as any[]).map((r) => toReceipt(r, names));
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  const familyName = new Map(families.map((f) => [f.id, f.name]));
  // Card payments (0102) are recorded by Stripe's confirmation, not matched here, so they aren't part of this history.
  const approvalRows = ((approvalsRes.data ?? []) as any[]).filter((a) => a.kind !== "card");
  const linesByApproval = new Map<string, FeeApprovalRecord["lines"]>();
  ((allocRes.data ?? []) as any[]).forEach((a) => {
    const list = linesByApproval.get(a.approval_id) ?? [];
    list.push({ invoiceId: a.invoice_id, invoiceNumber: a.invoice_id ? invoiceById.get(a.invoice_id)?.invoice_number ?? null : null, amount: Number(a.amount) });
    linesByApproval.set(a.approval_id, list);
  });

  const incomeRows = ((incomeRes.data ?? []) as any[]).filter((r) => r.source !== "moe_funding");
  const incomeById = new Map(incomeRows.map((r) => [r.id, r]));
  const activeLinkedInvoices = new Set(approvalRows.filter((a) => !a.reversed_at && a.linked_invoice_id).map((a) => a.linked_invoice_id));
  const activeLinkedIncome = new Set(approvalRows.filter((a) => !a.reversed_at && a.linked_income_id).map((a) => a.linked_income_id));

  const approvals: FeeApprovalRecord[] = approvalRows.map((a) => {
    const inv = a.linked_invoice_id ? invoiceById.get(a.linked_invoice_id) : null;
    const inc = a.linked_income_id ? incomeById.get(a.linked_income_id) : null;
    return {
      id: a.id,
      receiptId: a.receipt_id,
      familyId: a.bill_payer_id ?? inv?.bill_payer_id ?? null,
      familyName: (a.bill_payer_id && familyName.get(a.bill_payer_id)) || inv?.bill_payer_name || inc?.payer_name || null,
      kind: a.kind,
      linkedLabel: inv ? `Invoice ${inv.invoice_number} (already marked paid)` : inc ? `Income entry: ${inc.payer_name ?? inc.description ?? "payment"} (already recorded)` : null,
      receiptAmount: Number(a.receipt_amount),
      allocated: Number(a.allocated_total),
      credit: Number(a.credit_amount),
      unallocated: Number(a.unallocated_amount),
      balanceBefore: a.balance_before == null ? null : Number(a.balance_before),
      balanceAfter: a.balance_after == null ? null : Number(a.balance_after),
      approvedAt: a.approved_at,
      approvedByName: a.approved_by ? names.get(a.approved_by)?.full_name ?? null : null,
      reversedAt: a.reversed_at ?? null,
      reversedByName: a.reversed_by ? names.get(a.reversed_by)?.full_name ?? null : null,
      reversalReason: a.reversal_reason ?? null,
      lines: linesByApproval.get(a.id) ?? [],
    };
  });

  // Payments someone already recorded by hand — offered as "Link instead"
  // so they're never credited a second time.
  const manual: ManualRecord[] = [
    ...invoices
      .filter((i) => i.status === "paid" && (i.paid_amount ?? 0) < 0.005 && !activeLinkedInvoices.has(i.id))
      .map((i) => ({
        kind: "invoice" as const,
        id: i.id,
        date: (i.paid_at ?? i.issued_date).slice(0, 10),
        amount: Number(i.total_due),
        label: `Invoice ${i.invoice_number} — ${i.bill_payer_name}, marked paid by hand`,
        billPayerId: i.bill_payer_id,
        payerName: i.bill_payer_name,
      })),
    ...incomeRows
      .filter((r) => !activeLinkedIncome.has(r.id))
      .map((r) => ({
        kind: "income" as const,
        id: r.id,
        date: String(r.received_date ?? r.income_date).slice(0, 10),
        amount: Number(r.amount),
        label: `Income entry — ${[r.payer_name, r.description, r.invoice_number].filter(Boolean).join(", ") || "payment"}`,
        billPayerId: null,
        payerName: r.payer_name ?? null,
      })),
  ];

  return {
    ready: true,
    canApprove: true,
    connection,
    lastSuccessfulSync: okSyncRes.data?.[0] ? toSync(okSyncRes.data[0]) : null,
    lastAttempt: syncsRes.data?.[0] ? toSync(syncsRes.data[0]) : null,
    receipts,
    families,
    manual,
    approvals,
    winzInvoiced: round2(invoices.filter((i) => (i.status === "sent" || i.status === "paid") && i.week_start_date >= TRANSITION.startDate).reduce((n, i) => n + Number(i.winz_total ?? 0), 0)),
    startDate: TRANSITION.startDate,
  };
}
