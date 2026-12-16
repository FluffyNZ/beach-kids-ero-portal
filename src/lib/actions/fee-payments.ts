"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { ensureValidXeroAccessToken } from "@/lib/data/xero";
import { getXeroAccountNames, getXeroBankTransactionsSince, getXeroInvoicePaymentsSince, type XeroFeeTransaction } from "@/lib/xero/client";
import { autoLinkStatementLines } from "@/lib/expenses/link";
import { nzTodayDateString } from "@/lib/utils";
import {
  WINZ_REASON,
  changeReason,
  classifyBankTransactionType,
  looksLikeInternalTransfer,
  receiptFingerprint,
  round2,
} from "@/lib/fees/matching";

// Fees → Match payments. Read-only towards Xero: this file only READS
// from Xero (via lib/xero/client.ts, GET requests only) and writes to
// Earlydesk's own tables. Every credit to a family goes through
// approve_fee_payment (migration 0088), which re-checks everything and
// is safe to call twice.

export type FeeResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

/** Days of Xero history each sync reads. */
const SYNC_DAYS = 90;

const ERRORS: Record<string, string> = {
  fees_not_authorised: "Only the authorised Fees approver can do this.",
  fees_receipt_missing: "That payment couldn't be found — sync again and retry.",
  fees_family_missing: "That family couldn't be found.",
  fees_bad_amount: "One of the amounts isn't valid.",
  fees_invoice_twice: "The same invoice is listed twice.",
  fees_invoice_not_family: "One of the invoices belongs to a different family.",
  fees_invoice_not_open: "One of the invoices isn't open any more (it may have been paid or voided).",
  fees_more_than_owed: "One amount is more than that invoice still owes.",
  fees_nothing_allocated: "Choose at least one invoice, or keep the payment as credit.",
  fees_more_than_payment: "The amounts add up to more than the payment.",
  fees_link_target_missing: "That hand-recorded payment couldn't be found, or isn't marked paid/received.",
  fees_link_kind: "That can't be linked.",
  fees_reason_required: "Please give a reason for reversing.",
  fees_approval_missing: "That approval couldn't be found.",
  invoice_has_payments: "This invoice has matched payments — reverse them before voiding it.",
};

function friendly(message: string | undefined): string {
  const m = message ?? "";
  for (const key of Object.keys(ERRORS)) if (m.includes(key)) return ERRORS[key];
  if (/fee_bank_receipts|approve_fee_payment|does not exist|schema cache/i.test(m))
    return "Match payments needs the 0088 database update applied first.";
  if (/duplicate key value.*fee_payment_approvals_one_active/i.test(m)) return "This payment has already been approved.";
  if (/duplicate key value.*link_once/i.test(m)) return "That hand-recorded payment is already linked to another bank payment.";
  return m || "Something went wrong.";
}

async function requireApprover(): Promise<{ id: string } | null> {
  const profile = await getCurrentProfile();
  return profile?.role === "admin" ? { id: profile.id } : null;
}

function refresh() {
  for (const p of ["/finances/payments", "/finances/fees", "/finances/clients", "/finances/invoices", "/finances/statements", "/finances", "/finances/match-expenses", "/finances/funding"])
    revalidatePath(p, "layout");
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Xero's own line detail (migration 0128): account, GST type, amounts. */
const LINE_COLUMNS = ["xero_lines", "line_amount_types", "sub_total", "total_tax"] as const;

function toRow(t: XeroFeeTransaction, bankAccountId: string, seenAt: string, accountNames?: Map<string, string>) {
  const cls = t.source === "invoice_payment" ? { direction: "in" as const, isTransfer: false } : classifyBankTransactionType(t.xeroType);
  const text = [t.payerName, t.reference, t.details].filter(Boolean).join(" ");
  const isTransfer = cls.isTransfer || (cls.direction === "in" && looksLikeInternalTransfer(text));
  const amount = round2(Math.abs(t.amount));
  return {
    source: t.source,
    xero_id: t.xeroId,
    bank_account_id: t.bankAccountId ?? bankAccountId,
    xero_type: t.xeroType,
    direction: cls.direction,
    is_transfer: isTransfer,
    txn_date: t.date,
    amount,
    payer_name: t.payerName,
    reference: t.reference,
    details: t.details,
    xero_invoice_number: t.xeroInvoiceNumber,
    xero_status: t.status,
    is_reconciled: t.isReconciled,
    xero_updated_at: t.updatedAt,
    fingerprint: receiptFingerprint({ date: t.date, amount, status: t.status, reference: t.reference, payerName: t.payerName, direction: cls.direction }),
    last_seen_at: seenAt,
    ...(t.source === "bank_transaction"
      ? {
          xero_lines: (t.lines ?? []).map((l) => ({ ...l, account_name: l.account_code ? accountNames?.get(l.account_code) ?? null : null })),
          line_amount_types: t.lineAmountTypes ?? null,
          sub_total: t.subTotal ?? null,
          total_tax: t.totalTax ?? null,
        }
      : {}),
  };
}

function withoutLineColumns<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const c of LINE_COLUMNS) delete copy[c];
  return copy as T;
}

export type SyncSummary = {
  from: string;
  to: string;
  read: number;
  incoming: number;
  outgoing: number;
  transfers: number;
  added: number;
  flagged: number;
  /** Decided expenses flagged because Xero changed (0128). */
  expenseFlagged?: number;
  invoicePaymentsRead: boolean;
  truncated: boolean;
  note: string | null;
};

/** Reads the chosen bank account's transactions (and payments on Xero
 * invoices) for the last 90 days from Xero and stores them for review.
 * Never changes a family balance and never writes to Xero. Safe to run
 * as often as you like: each Xero record is stored once. */
export async function syncFeePayments(): Promise<FeeResult<{ summary: SyncSummary }>> {
  const me = await requireApprover();
  if (!me) return { ok: false, error: ERRORS.fees_not_authorised };
  const supabase = createClient();

  const { data: conn } = await supabase.from("xero_connection").select("*").eq("id", true).maybeSingle();
  const bankAccountId: string | null = (conn as any)?.bank_account_id ?? null;
  if (!bankAccountId) return { ok: false, error: "Connect Xero and choose the bank account first (Finance → Connections)." };

  const to = nzTodayDateString();
  const from = addDays(to, -SYNC_DAYS);
  const startedAt = new Date().toISOString();

  const { data: syncRow, error: syncErr } = await (supabase.from("fee_payment_syncs") as any)
    .insert({ from_date: from, to_date: to, bank_account_id: bankAccountId, bank_account_name: (conn as any)?.bank_account_name ?? null, synced_by: me.id, started_at: startedAt })
    .select("id")
    .single();
  if (syncErr) return { ok: false, error: friendly(syncErr.message) };

  const fail = async (message: string) => {
    await (supabase.from("fee_payment_syncs") as any).update({ finished_at: new Date().toISOString(), ok: false, error: message.slice(0, 500) }).eq("id", syncRow.id);
    refresh();
    return { ok: false as const, error: message };
  };

  try {
    const token = await ensureValidXeroAccessToken();
    if (!token) return await fail("Xero isn't connected — reconnect it in Finance → Connections.");

    const bank = await getXeroBankTransactionsSince(token.accessToken, token.tenantId, bankAccountId, from);
    let payments: { rows: XeroFeeTransaction[]; truncated: boolean } = { rows: [], truncated: false };
    let invoicePaymentsRead = true;
    let note: string | null = null;
    try {
      payments = await getXeroInvoicePaymentsSince(token.accessToken, token.tenantId, bankAccountId, from);
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) {
        invoicePaymentsRead = false;
        note = "Payments on Xero invoices weren't read: reconnect Xero in Finance → Connections to allow read-only access to payments.";
      } else throw e;
    }

    // Account names for the expense review (settings.read). Not essential:
    // without them the codes still show.
    const accountNames = await getXeroAccountNames(token.accessToken, token.tenantId).catch(() => new Map<string, string>());
    const seenAt = new Date().toISOString();
    let rows: any[] = [...bank.rows, ...payments.rows].map((t) => toRow(t, bankAccountId, seenAt, accountNames));

    // Which of these are new? (for the summary only)
    const existing = new Set<string>();
    for (let i = 0; i < rows.length; i += 300) {
      const ids = rows.slice(i, i + 300).map((r) => r.xero_id);
      const { data } = await (supabase.from("fee_bank_receipts") as any).select("source, xero_id").in("xero_id", ids);
      ((data ?? []) as any[]).forEach((r) => existing.add(`${r.source}:${r.xero_id}`));
    }
    for (let i = 0; i < rows.length; i += 200) {
      // Only Xero's own fields are written: state, decisions and approvals
      // are never touched by a sync.
      let { error } = await (supabase.from("fee_bank_receipts") as any).upsert(rows.slice(i, i + 200), { onConflict: "source,xero_id" });
      if (error && /xero_lines|line_amount_types|sub_total|total_tax/i.test(error.message)) {
        // Before database update 0128: store what the table has room for.
        rows = rows.map(withoutLineColumns);
        ({ error } = await (supabase.from("fee_bank_receipts") as any).upsert(rows.slice(i, i + 200), { onConflict: "source,xero_id" }));
      }
      if (error) return await fail(friendly(error.message));
    }

    // Anything already approved that changed (or vanished) in Xero → flag it.
    const current = new Map(rows.map((r) => [`${r.source}:${r.xero_id}`, r]));
    const { data: approved } = await (supabase.from("fee_bank_receipts") as any)
      .select("id, source, xero_id, approved_fingerprint, needs_recheck, recheck_reason")
      .eq("state", "approved")
      .eq("bank_account_id", bankAccountId)
      .gte("txn_date", from)
      .lte("txn_date", to);
    let flagged = 0;
    for (const a of (approved ?? []) as any[]) {
      const key = `${a.source}:${a.xero_id}`;
      const cur = current.get(key) ?? null;
      const sourceRead = a.source === "bank_transaction" ? !bank.truncated : invoicePaymentsRead && !payments.truncated;
      if (!cur && !sourceRead) continue; // couldn't read the whole range — don't guess
      const reason = changeReason(a.approved_fingerprint, cur ? { fingerprint: cur.fingerprint, status: cur.xero_status } : null);
      if (reason && !(a.needs_recheck && a.recheck_reason === reason)) {
        await (supabase.from("fee_bank_receipts") as any).update({ needs_recheck: true, recheck_reason: reason }).eq("id", a.id);
        flagged++;
      }
    }

    // Expenses (0128): flag decided expenses whose bank record changed or
    // vanished, and link bank statement lines now in Xero. Skipped quietly
    // before that update.
    let expenseFlagged = 0;
    try {
      let missing: string[] = [];
      if (!bank.truncated) {
        const seen = new Set(bank.rows.map((r) => r.xeroId));
        const { data: inRange } = await (supabase.from("fee_bank_receipts") as any)
          .select("id, xero_id")
          .eq("source", "bank_transaction")
          .eq("bank_account_id", bankAccountId)
          .eq("direction", "out")
          .gte("txn_date", from)
          .lte("txn_date", to);
        missing = ((inRange ?? []) as any[]).filter((r) => !seen.has(r.xero_id)).map((r) => r.id);
      }
      const { data: n, error: flagError } = await (supabase as any).rpc("expense_reviews_flag_changes", { p_missing: missing });
      if (!flagError) expenseFlagged = Number(n ?? 0);
      await autoLinkStatementLines(supabase, bankAccountId);
    } catch {
      /* expenses not set up yet */
    }

    const summary: SyncSummary = {
      from,
      to,
      read: rows.length,
      incoming: rows.filter((r) => r.direction === "in" && !r.is_transfer).length,
      outgoing: rows.filter((r) => r.direction === "out" && !r.is_transfer).length,
      transfers: rows.filter((r) => r.is_transfer).length,
      added: rows.filter((r) => !existing.has(`${r.source}:${r.xero_id}`)).length,
      flagged,
      expenseFlagged,
      invoicePaymentsRead,
      truncated: bank.truncated || payments.truncated,
      note: bank.truncated || payments.truncated ? "Xero had more records than one sync reads; the oldest were read first — sync again to continue." : note,
    };
    if (note && summary.note !== note) summary.note = `${summary.note} ${note}`;

    await (supabase.from("fee_payment_syncs") as any)
      .update({ finished_at: new Date().toISOString(), ok: true, error: summary.note, counts: summary })
      .eq("id", syncRow.id);
    refresh();
    return { ok: true, summary };
  } catch (e: any) {
    const status = e?.status;
    const text = String(e?.message ?? e);
    const message =
      /invalid_grant|refresh token not found|didn't return a valid token \(400\)/i.test(text)
        ? "Xero has ended Earlydesk's connection (it does this when a connection isn't used for 60 days). Reconnect in Finance → Connections: Disconnect, then Connect to Xero and choose the bank account again."
        : status === 401 || status === 403
        ? "Xero refused the request — reconnect Xero in Finance → Connections and try again."
        : status === 429
          ? "Xero's rate limit was reached — wait a minute and sync again."
          : `Couldn't read from Xero: ${String(e?.message ?? e).slice(0, 200)}`;
    return await fail(message);
  }
}

export async function approveFeePayment(input: {
  receiptId: string;
  familyId: string;
  lines: { invoiceId: string; amount: number }[];
  credit: number;
  requestKey: string;
  fingerprint: string;
}): Promise<FeeResult<{ status: string; balanceBefore: number | null; balanceAfter: number | null }>> {
  if (!(await requireApprover())) return { ok: false, error: ERRORS.fees_not_authorised };
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("approve_fee_payment", {
    p_receipt_id: input.receiptId,
    p_bill_payer_id: input.familyId,
    p_lines: input.lines.filter((l) => l.amount > 0).map((l) => ({ invoice_id: l.invoiceId, amount: round2(l.amount) })),
    p_credit: round2(input.credit || 0),
    p_request_key: input.requestKey,
    p_fingerprint: input.fingerprint,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  const status = data?.status as string;
  if (status === "already_approved") return { ok: false, error: "This payment has already been approved — nothing was credited again." };
  if (status === "not_pending") return { ok: false, error: "This payment is marked Not fees. Restore it first." };
  if (status === "not_a_receipt") return { ok: false, error: "Only incoming payments can be matched to fees." };
  if (status === "changed") return { ok: false, error: "This payment changed in Xero since you opened it. Close and review it again." };
  refresh();
  return { ok: true, status, balanceBefore: data?.balance_before ?? null, balanceAfter: data?.balance_after ?? null };
}

export async function linkFeePayment(input: {
  receiptId: string;
  kind: "invoice" | "income";
  targetId: string;
  requestKey: string;
  fingerprint: string;
}): Promise<FeeResult<{ status: string }>> {
  if (!(await requireApprover())) return { ok: false, error: ERRORS.fees_not_authorised };
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("link_fee_payment", {
    p_receipt_id: input.receiptId,
    p_kind: input.kind,
    p_target_id: input.targetId,
    p_request_key: input.requestKey,
    p_fingerprint: input.fingerprint,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  const status = data?.status as string;
  if (status === "already_approved") return { ok: false, error: "This payment has already been approved or linked." };
  if (status === "not_pending") return { ok: false, error: "This payment is marked Not fees. Restore it first." };
  if (status === "changed") return { ok: false, error: "This payment changed in Xero since you opened it. Close and review it again." };
  refresh();
  return { ok: true, status };
}

export async function reverseFeePayment(approvalId: string, reason: string): Promise<FeeResult<{ status: string }>> {
  if (!(await requireApprover())) return { ok: false, error: ERRORS.fees_not_authorised };
  if (!reason.trim()) return { ok: false, error: ERRORS.fees_reason_required };
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("reverse_fee_payment", { p_approval_id: approvalId, p_reason: reason.trim().slice(0, 500) });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true, status: data?.status ?? "reversed" };
}

export async function setFeeReceiptNotFees(receiptId: string, notFees: boolean, reason?: string): Promise<FeeResult> {
  if (!(await requireApprover())) return { ok: false, error: ERRORS.fees_not_authorised };
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("set_fee_receipt_not_fees", {
    p_receipt_id: receiptId,
    p_not_fees: notFees,
    p_reason: (reason ?? "").trim().slice(0, 300) || null,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  if (data?.status === "approved_first_reverse") return { ok: false, error: "This payment is approved — reverse the match first." };
  refresh();
  return { ok: true };
}

/** Mark several payments Not fees (or restore them) in one go — the quick
 * path from the list. Payments that are already approved are skipped. */
export async function setFeeReceiptsNotFees(receiptIds: string[], notFees: boolean): Promise<FeeResult<{ changed: number; skipped: number }>> {
  if (!(await requireApprover())) return { ok: false, error: ERRORS.fees_not_authorised };
  const ids = Array.from(new Set(receiptIds)).slice(0, 500);
  const supabase = createClient();
  let changed = 0;
  let skipped = 0;
  for (const id of ids) {
    const { data, error } = await (supabase as any).rpc("set_fee_receipt_not_fees", { p_receipt_id: id, p_not_fees: notFees, p_reason: null });
    if (error) {
      refresh();
      return { ok: false, error: `${friendly(error.message)}${changed ? ` (${changed} were already done)` : ""}` };
    }
    if (data?.state === (notFees ? "not_fees" : "pending")) changed++;
    else skipped++;
  }
  refresh();
  return { ok: true, changed, skipped };
}

/** Record payments as WINZ subsidy payments (or put them back in the
 * queue). A WINZ payment is stored against WINZ, not a family: it leaves
 * the matching queue and never changes a family's balance. Approved
 * payments are skipped (reverse the match first). */
export async function setFeeReceiptsWinz(receiptIds: string[], winz: boolean): Promise<FeeResult<{ changed: number; skipped: number }>> {
  if (!(await requireApprover())) return { ok: false, error: ERRORS.fees_not_authorised };
  const ids = Array.from(new Set(receiptIds)).slice(0, 500);
  if (ids.length === 0) return { ok: true, changed: 0, skipped: 0 };
  const supabase = createClient();
  const { data: rows, error: readError } = await (supabase.from("fee_bank_receipts") as any).select("id, state, not_fees_reason").in("id", ids);
  if (readError) return { ok: false, error: friendly(readError.message) };
  const current = new Map(((rows ?? []) as Array<{ id: string; state: string; not_fees_reason: string | null }>).map((r) => [r.id, r]));
  let changed = 0;
  let skipped = 0;
  for (const id of ids) {
    const row = current.get(id);
    const isWinz = row?.state === "not_fees" && row.not_fees_reason === WINZ_REASON;
    if (!row || row.state === "approved" || (winz && isWinz) || (!winz && !isWinz)) {
      skipped++;
      continue;
    }
    // A line already marked "Not fees" goes back to the queue first, so the reason can be set.
    if (winz && row.state === "not_fees") {
      const back = await (supabase as any).rpc("set_fee_receipt_not_fees", { p_receipt_id: id, p_not_fees: false, p_reason: null });
      if (back.error) {
        refresh();
        return { ok: false, error: `${friendly(back.error.message)}${changed ? ` (${changed} were already done)` : ""}` };
      }
    }
    const { data, error } = await (supabase as any).rpc("set_fee_receipt_not_fees", { p_receipt_id: id, p_not_fees: winz, p_reason: winz ? WINZ_REASON : null });
    if (error) {
      refresh();
      return { ok: false, error: `${friendly(error.message)}${changed ? ` (${changed} were already done)` : ""}` };
    }
    if (data?.state === (winz ? "not_fees" : "pending")) changed++;
    else skipped++;
  }
  refresh();
  return { ok: true, changed, skipped };
}

export async function keepFeePaymentAfterChange(receiptId: string): Promise<FeeResult> {
  if (!(await requireApprover())) return { ok: false, error: ERRORS.fees_not_authorised };
  const supabase = createClient();
  const { error } = await (supabase as any).rpc("keep_fee_payment_after_change", { p_receipt_id: receiptId });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}
