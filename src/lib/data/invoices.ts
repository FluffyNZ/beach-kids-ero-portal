import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isOverdue } from "@/lib/utils";
import { invoiceBalance } from "@/lib/finance-format";
import { bankReferenceOf } from "@/lib/billing/bank-reference";
import type { FamilyCredit, Invoice, InvoiceLineItem, InvoicePayment, InvoiceStatus, FamilyStatement } from "@/lib/types";

/** Loads invoices (optionally filtered by status) together with their line
 * items and bill payer name/email — three independently-fetched
 * collections joined in JS by id, the same approach used for the
 * attendance roll and the Fees by family rollup, rather than a nested
 * Supabase select (nothing else in this codebase relies on those). */
/** The scheduler passes its own (service) client; everything else uses the signed-in user's. */
type InvoicesClient = ReturnType<typeof createClient>;

const nzDate = (ts: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date(ts));

export async function getInvoicesList(filters?: { status?: InvoiceStatus; weekStart?: string; ids?: string[]; billPayerId?: string }, client?: InvoicesClient): Promise<Invoice[]> {
  const supabase = client ?? createClient();

  let query = supabase.from("invoices").select("*").order("issued_date", { ascending: false });
  if (filters?.status) query = query.eq("status", filters.status);
  // One billing week only (Finance → Fees) — not every invoice ever issued.
  if (filters?.weekStart) query = query.eq("week_start_date", filters.weekStart);
  // One family account (the account summary on an invoice).
  if (filters?.billPayerId) query = query.eq("bill_payer_id", filters.billPayerId);
  if (filters?.ids) query = query.in("id", filters.ids.length ? filters.ids : ["00000000-0000-0000-0000-000000000000"]);
  const { data: invoiceRows, error } = await query;
  if (error) throw new Error(`Could not load invoices: ${error.message}`);
  if (!invoiceRows || invoiceRows.length === 0) return [];

  const invoiceIds = invoiceRows.map((r) => r.id);
  const billPayerIds = Array.from(new Set(invoiceRows.map((r) => r.bill_payer_id)));

  const [{ data: lineItemRows }, { data: billPayerRows }, allocRes] = await Promise.all([
    supabase.from("invoice_line_items").select("*").in("invoice_id", invoiceIds),
    supabase.from("bill_payers").select("*").in("id", billPayerIds),
    // Approved payments (0088) — before that migration there are none.
    // "*" so it works before and after 0105 (which adds applied_from).
    supabase.from("fee_payment_allocations").select("*").in("invoice_id", invoiceIds).is("reversed_at", null),
  ]);
  // Families whose invoice emails are switched off (0103) — none before that update.
  const prefsRes: any = await (supabase.from("family_billing_preferences") as any).select("bill_payer_id").in("bill_payer_id", billPayerIds).eq("invoice_emails", "none");
  const emailsOff = new Set<string>(((prefsRes as any)?.error ? [] : ((prefsRes as any)?.data ?? [])).map((r: { bill_payer_id: string }) => r.bill_payer_id));
  // Small balances written off (0162): none before that update, and a failed read just leaves them unlabelled.
  const writeOffRes: any = await (supabase.from("invoice_write_offs") as any).select("id, invoice_id, amount, reason, created_at").in("invoice_id", invoiceIds).is("reversed_at", null);
  const writeOffBy = new Map<string, { id: string; amount: number; reason: string; date: string }>(
    ((writeOffRes?.error ? [] : writeOffRes?.data ?? []) as any[]).map((w) => [w.invoice_id, { id: w.id, amount: Number(w.amount), reason: w.reason, date: nzDate(w.created_at) }])
  );
  const paymentsByInvoiceId = new Map<string, InvoicePayment[]>();
  const allocRows = (allocRes as any).error ? [] : (((allocRes as any).data ?? []) as any[]);
  // Which of those were card payments (0102)? None before that update; a failed read just leaves them unlabelled.
  const cardApprovals = new Set<string>();
  if (allocRows.length) {
    const approvalIds = Array.from(new Set(allocRows.map((a) => a.approval_id)));
    const cardRes = await (supabase.from("fee_payment_approvals") as any).select("id").eq("kind", "card").in("id", approvalIds);
    if (!cardRes.error) ((cardRes.data ?? []) as Array<{ id: string }>).forEach((r) => cardApprovals.add(r.id));
  }
  allocRows.forEach((a) => {
    if (!a.invoice_id) return;
    const list = paymentsByInvoiceId.get(a.invoice_id) ?? [];
    list.push({ id: a.id, approvalId: a.approval_id, amount: Number(a.amount), date: String(a.payment_date).slice(0, 10), method: cardApprovals.has(a.approval_id) ? "card" : "bank", ...(a.applied_from ? { fromCredit: true } : {}) });
    paymentsByInvoiceId.set(a.invoice_id, list);
  });

  const lineItemsByInvoiceId = new Map<string, InvoiceLineItem[]>();
  (lineItemRows ?? []).forEach((row) => {
    const list = lineItemsByInvoiceId.get(row.invoice_id) ?? [];
    list.push({
      id: row.id,
      child_id: row.child_id,
      child_name: row.child_name,
      room_name: row.room_name,
      fee_total: row.fee_total,
      winz_payment: row.winz_payment,
      parent_pays: row.parent_pays,
      is_estimated: row.is_estimated,
      fee_detail: row.fee_detail ?? null,
    });
    lineItemsByInvoiceId.set(row.invoice_id, list);
  });

  const billPayerById = new Map((billPayerRows ?? []).map((b) => [b.id, b]));

  return invoiceRows.map((row) => {
    const billPayer = billPayerById.get(row.bill_payer_id);
    return {
      id: row.id,
      bill_payer_id: row.bill_payer_id,
      bill_payer_name: billPayer?.full_name ?? "Unknown family",
      bill_payer_email: billPayer?.email ?? null,
      week_start_date: row.week_start_date,
      invoice_number: row.invoice_number,
      status: row.status,
      subtotal: row.subtotal,
      winz_total: row.winz_total,
      total_due: row.total_due,
      issued_date: row.issued_date,
      due_date: row.due_date,
      sent_at: row.sent_at,
      sent_to_email: row.sent_to_email,
      paid_at: row.paid_at,
      notes: row.notes,
      created_at: row.created_at,
      line_items: lineItemsByInvoiceId.get(row.id) ?? [],
      xero_transaction_id: row.xero_transaction_id ?? null,
      xero_matched_at: row.xero_matched_at ?? null,
      hold_reason: (row as any).hold_reason ?? null,
      held_child_ids: (row as any).held_child_ids ?? [],
      recalculated_at: (row as any).recalculated_at ?? null,
      // 0098 (approval, scheduling, delivery) — all empty before it's run.
      approved_at: (row as any).approved_at ?? null,
      approved_by: (row as any).approved_by ?? null,
      scheduled_for: (row as any).scheduled_for ?? null,
      send_claimed_at: (row as any).send_claimed_at ?? null,
      send_attempts: (row as any).send_attempts ?? 0,
      last_send_error: (row as any).last_send_error ?? null,
      last_send_attempt_at: (row as any).last_send_attempt_at ?? null,
      delivery_id: (row as any).delivery_id ?? null,
      transition_run_id: (row as any).transition_run_id ?? null,
      cleared_at: (row as any).cleared_at ?? null,
      cleared_reason: (row as any).cleared_reason ?? null,
      bill_payer_ap: (billPayer as any)?.pays_by_automatic_payment === true,
      allocations: (paymentsByInvoiceId.get(row.id) ?? []).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
      paid_amount: Math.round((paymentsByInvoiceId.get(row.id) ?? []).reduce((n, a) => n + a.amount, 0) * 100) / 100,
      // Only while the invoice is Paid: if a payment on it is later reversed it's owed again in full.
      write_off: row.status === "paid" ? writeOffBy.get(row.id) ?? null : null,
      bill_payer_reference: bankReferenceOf(billPayer as any),
      bill_payer_emails_off: emailsOff.has(row.bill_payer_id),
      posted_automatically_at: (row as any).posted_automatically_at ?? null,
      // 0103 — the account summary saved when it was sent.
      // undefined (not null) when 0103 hasn't been run, so nothing tries to save one.
      account_summary: "account_summary" in (row as any) ? (row as any).account_summary ?? null : undefined,
    };
  });
}

/** Payment kept as family credit (approved in Fees → Match payments), by family. Empty before 0088. */
export async function getFamilyCredits(billPayerId?: string, client?: InvoicesClient): Promise<FamilyCredit[]> {
  const supabase = client ?? createClient();
  let q = supabase.from("fee_payment_allocations").select("id, approval_id, bill_payer_id, amount, payment_date").is("invoice_id", null).is("reversed_at", null);
  if (billPayerId) q = q.eq("bill_payer_id", billPayerId);
  const { data, error } = await q;
  if (error) return [];
  return ((data ?? []) as any[]).map((a) => ({ id: a.id, approvalId: a.approval_id, billPayerId: a.bill_payer_id, amount: Number(a.amount), date: String(a.payment_date).slice(0, 10) }));
}

export async function getInvoiceById(id: string, client?: InvoicesClient): Promise<Invoice | null> {
  const invoices = await getInvoicesList({ ids: [id] }, client);
  return invoices.find((i) => i.id === id) ?? null;
}

/** Every invoice that has at least one line item for this child (most
 * recently issued first) — for the child profile's Invoices tab. Reuses
 * getInvoicesList rather than a separate query, since invoices are
 * bill-payer-level (one invoice can cover several siblings) and the
 * dataset is small enough that filtering in JS is simplest and keeps this
 * in lockstep with the one real invoices query path. */
export async function getInvoicesForChild(childId: string): Promise<Invoice[]> {
  const invoices = await getInvoicesList();
  return invoices
    .filter((invoice) => invoice.line_items.some((item) => item.child_id === childId))
    .sort((a, b) => (a.issued_date < b.issued_date ? 1 : a.issued_date > b.issued_date ? -1 : 0));
}

/** True when this bill payer has had some OTHER invoice actually sent
 * (sent or paid) before — drafts and voids don't count. Used to decide
 * whether an invoice email gets the full first-time "how to pay"
 * explanation or just the short repeat version (see sendInvoice). Note
 * this only sees invoices created in this app — a long-standing family
 * moving onto this system from the old one will get the full explanation
 * once more here, which is a reasonable re-introduction rather than a
 * bug. */
export async function hasPriorInvoiceForBillPayer(billPayerId: string, excludeInvoiceId: string, client?: InvoicesClient): Promise<boolean> {
  const supabase = client ?? createClient();
  const { data, error } = await supabase
    .from("invoices")
    .select("id")
    .eq("bill_payer_id", billPayerId)
    .neq("id", excludeInvoiceId)
    .in("status", ["sent", "paid"])
    // Only invoices that were actually emailed: ones created at the Earlydesk
    // start (never emailed) mustn't stop a family getting the full first email.
    .not("sent_to_email", "is", null)
    .limit(1);
  if (error) throw new Error(`Could not check this family's invoice history: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** Every family with at least one sent-but-unpaid invoice, and what they
 * currently owe in total — the figure a statement would show. A family
 * that's fully paid up (or only has drafts/voids) doesn't appear here. */
export async function getFamilyStatements(): Promise<FamilyStatement[]> {
  const sentInvoices = await getInvoicesList({ status: "sent" });

  const byBillPayer = new Map<string, FamilyStatement>();
  sentInvoices.forEach((invoice) => {
    const existing = byBillPayer.get(invoice.bill_payer_id);
    if (existing) {
      existing.outstandingInvoices.push(invoice);
      existing.totalOwing = Math.round((existing.totalOwing + (invoiceBalance(invoice) ?? 0)) * 100) / 100;
    } else {
      byBillPayer.set(invoice.bill_payer_id, {
        bill_payer_id: invoice.bill_payer_id,
        bill_payer_name: invoice.bill_payer_name,
        bill_payer_email: invoice.bill_payer_email,
        outstandingInvoices: [invoice],
        totalOwing: invoiceBalance(invoice) ?? 0,
      });
    }
  });

  return Array.from(byBillPayer.values()).sort((a, b) => b.totalOwing - a.totalOwing);
}

// One family's outstanding balance, reshaped for the Finance Overview's
// "Outstanding family accounts" table — same source data as
// getFamilyStatements, just with the next due date and an overdue flag
// pulled out so the table can show them without the page re-deriving it.
export type OutstandingFamilyAccount = {
  bill_payer_id: string;
  bill_payer_name: string;
  balance: number;
  nextDueDate: string | null;
  overdue: boolean;
};

/** Every family with an outstanding balance (same set as
 * getFamilyStatements), sorted overdue-first, then soonest-due, then
 * largest balance — matching how you'd actually want to triage a list of
 * accounts to chase. */
export async function getOutstandingFamilyAccounts(): Promise<OutstandingFamilyAccount[]> {
  const statements = await getFamilyStatements();

  const accounts: OutstandingFamilyAccount[] = statements.map((statement) => {
    const dueDates = statement.outstandingInvoices
      .map((invoice) => invoice.due_date)
      .filter((d): d is string => Boolean(d));
    const nextDueDate = dueDates.length > 0 ? dueDates.reduce((earliest, d) => (d < earliest ? d : earliest)) : null;
    const overdue = statement.outstandingInvoices.some((invoice) => isOverdue(invoice.due_date));

    return {
      bill_payer_id: statement.bill_payer_id,
      bill_payer_name: statement.bill_payer_name,
      balance: statement.totalOwing,
      nextDueDate,
      overdue,
    };
  });

  return accounts.sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (a.nextDueDate && b.nextDueDate) return a.nextDueDate < b.nextDueDate ? -1 : a.nextDueDate > b.nextDueDate ? 1 : 0;
    if (a.nextDueDate) return -1;
    if (b.nextDueDate) return 1;
    return b.balance - a.balance;
  });
}

/** True once migration 0098 (approving and scheduling invoices) has been run. */
export async function invoiceWorkflowReady(client?: InvoicesClient): Promise<boolean> {
  const supabase = client ?? createClient();
  const { error } = await (supabase.from("invoices") as any).select("approved_at").limit(1);
  return !error;
}
