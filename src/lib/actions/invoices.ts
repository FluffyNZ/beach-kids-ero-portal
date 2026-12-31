"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getWeeklyFeesByFamily } from "@/lib/data/fees";
import { getFamilyStatements } from "@/lib/data/invoices";
import { getResendClient, getInvoiceFromAddress } from "@/lib/email/resend-client";
import { renderStatementEmail } from "@/lib/email/invoice-email";
import { insertInvoiceLines, invoiceLines, invoiceTotals } from "@/lib/invoice-build";
import { managementOnly } from "@/lib/data/profiles";
import { deliverInvoice } from "@/lib/invoices/deliver";
import { sendInvoiceTest } from "@/lib/actions/invoice-workflow";
import { addDays, nzTodayDateString } from "@/lib/utils";
import { copiedFromWeek } from "@/lib/fee-week-copies";
import { weekBillingBlock } from "@/lib/data/fee-pauses";
import { holidayFeeError } from "@/lib/fees/pause";

/** The two weeks copied for the move to Earlydesk are invoiced from Starting balances only, so they're never emailed. */
const HISTORICAL_WEEK = "Invoices for this week are created from Fees → Starting balances (issued without emailing), not drafted here. Nothing was drafted.";

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

// Assumption, not asked about yet: invoices are due a week after they're
// issued. Change this one constant if you'd rather bill on different terms.
const INVOICE_DUE_DAYS = 7;

type FeesSummary = Awaited<ReturnType<typeof getWeeklyFeesByFamily>>;

/** Inserts one family's draft (invoice + lines) from an already-loaded fee summary. */
async function insertDraft(
  supabase: ReturnType<typeof createClient>,
  summary: FeesSummary,
  billPayerId: string,
  weekStartDate: string,
  userId: string | null
): Promise<{ id: string } | { error: string; duplicate?: boolean }> {
  const family = summary.families.find((f) => f.bill_payer_id === billPayerId);
  if (!family) return { error: "Couldn't find this family's fees for that week." };

  // Dated in New Zealand time, the same as the weekly automatic drafts.
  const issuedDate = nzTodayDateString();
  const dueDate = addDays(issuedDate, INVOICE_DUE_DAYS);

  const totals = invoiceTotals(family);
  if (totals.hold_reason && !summary.agreementsReady) {
    return { error: "Some fees in this family need checking, and the 0089 database update (fee agreements) isn't in place yet to hold the draft. Apply it first." };
  }
  const { data: invoiceRow, error } = await supabase
    .from("invoices")
    .insert({
      bill_payer_id: billPayerId,
      week_start_date: weekStartDate,
      subtotal: totals.subtotal,
      winz_total: totals.winz_total,
      total_due: totals.total_due,
      issued_date: issuedDate,
      due_date: dueDate,
      created_by: userId,
      // Only sent when there's something held, so this still works before 0089.
      ...(totals.hold_reason ? { hold_reason: totals.hold_reason, held_child_ids: totals.held_child_ids } : {}),
    } as any)
    .select("id")
    .single<{ id: string }>();

  if (error || !invoiceRow) {
    if (error?.code === "23505") {
      return { error: "An invoice already exists for this family for this week — void it first if you need to redo it.", duplicate: true };
    }
    if (holidayFeeError(error?.message)) return { error: holidayFeeError(error?.message)! };
    return { error: `Could not create the invoice: ${error?.message ?? "unknown error"}` };
  }

  const lineItems = invoiceLines(invoiceRow.id, family);
  if (lineItems.length) {
    const { error: lineError } = await insertInvoiceLines(supabase, lineItems);
    if (lineError) {
      return { error: `The invoice was created but its line items failed to save: ${lineError.message}` };
    }
  }
  return { id: invoiceRow.id };
}

function revalidateInvoicing() {
  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
  revalidatePath("/finances/fees");
}

/** Freezes one family's current Fees by family numbers into a new draft
 * invoice — a snapshot, not a live view, so editing hours afterwards never
 * silently changes what was already billed. Blocked by a DB constraint
 * (not just this check) from creating a second active invoice for the same
 * family + week, so re-running this after a draft already exists for that
 * week just surfaces a clear error instead of double-billing. */
export async function createDraftInvoice(billPayerId: string, weekStartDate: string): Promise<{ id: string }> {
  if (copiedFromWeek(weekStartDate)) throw new Error(HISTORICAL_WEEK);
  const paused = await weekBillingBlock(weekStartDate);
  if (paused) throw new Error(`${paused} Nothing was drafted.`);
  const summary = await getWeeklyFeesByFamily(weekStartDate);
  if (summary.feeStateComplete === false) throw new Error("Fee pauses and waivers couldn't be loaded, so nothing was drafted. Refresh the page and try again.");
  if (!summary.closures.complete) throw new Error("Centre closures couldn't be loaded, so fees could include closed days. Refresh the page and try again — nothing was drafted.");
  const family = summary.families.find((f) => f.bill_payer_id === billPayerId);
  if (family && invoiceTotals(family).total_due <= 0 && !invoiceTotals(family).hold_reason && family.children.some((c) => c.no_charge)) {
    throw new Error("There's nothing to charge this family for this week (no fees this week), so there's no invoice to draft.");
  }
  const supabase = createClient();
  const result = await insertDraft(supabase, summary, billPayerId, weekStartDate, await currentUserId());
  if ("error" in result) throw new Error(result.error);
  revalidateInvoicing();
  return result;
}

export type BulkDraftResult = {
  created: Array<{ billPayerId: string; id: string }>;
  skipped: Array<{ billPayerId: string; familyName: string; reason: string }>;
  failed: Array<{ billPayerId: string; familyName: string; reason: string }>;
};

/** Drafts the week's invoice for each ticked family account (Fees). Fees
 * are worked out once for all of them. A family that already has an
 * invoice for the week is skipped, never duplicated (the database refuses
 * a second one too). Nothing is approved or sent. */
export async function createDraftInvoices(weekStartDate: string, billPayerIds: string[]): Promise<BulkDraftResult> {
  const refused = await managementOnly();
  if (refused) throw new Error(refused);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate)) throw new Error("Choose a billing week first.");
  if (copiedFromWeek(weekStartDate)) throw new Error(HISTORICAL_WEEK);
  const paused = await weekBillingBlock(weekStartDate);
  if (paused) throw new Error(`${paused} Nothing was drafted.`);
  const ids = Array.from(new Set(billPayerIds.filter(Boolean)));
  if (ids.length === 0) throw new Error("Tick at least one family account.");
  if (ids.length > 300) throw new Error("Draft at most 300 family accounts at a time.");

  const supabase = createClient();
  const [summary, userId, existingRes] = await Promise.all([
    getWeeklyFeesByFamily(weekStartDate),
    currentUserId(),
    (supabase.from("invoices") as any).select("bill_payer_id, status").eq("week_start_date", weekStartDate).neq("status", "void"),
  ]);
  if (!summary.closures.complete) {
    throw new Error("Centre closures couldn't be loaded, so fees could include closed days. Refresh the page and try again — nothing was drafted.");
  }
  if (summary.feeStateComplete === false) throw new Error("Fee pauses and waivers couldn't be loaded, so nothing was drafted. Refresh the page and try again.");
  if (existingRes.error) throw new Error(`Couldn't check this week's invoices: ${existingRes.error.message}`);
  const existing = new Set(((existingRes.data ?? []) as Array<{ bill_payer_id: string }>).map((r) => r.bill_payer_id));
  const nameOf = (id: string) => summary.families.find((f) => f.bill_payer_id === id)?.bill_payer_name ?? "Family account";

  const out: BulkDraftResult = { created: [], skipped: [], failed: [] };
  for (const id of ids) {
    if (existing.has(id)) {
      out.skipped.push({ billPayerId: id, familyName: nameOf(id), reason: "already has an invoice for this week" });
      continue;
    }
    const family = summary.families.find((f) => f.bill_payer_id === id);
    if (!family) {
      out.skipped.push({ billPayerId: id, familyName: nameOf(id), reason: "no fees for this week" });
      continue;
    }
    const totals = invoiceTotals(family);
    if (totals.total_due <= 0 && !totals.hold_reason) {
      out.skipped.push({ billPayerId: id, familyName: family.bill_payer_name, reason: "nothing to pay this week" });
      continue;
    }
    const r = await insertDraft(supabase, summary, id, weekStartDate, userId);
    if ("id" in r) {
      out.created.push({ billPayerId: id, id: r.id });
      existing.add(id);
    } else if (r.duplicate) out.skipped.push({ billPayerId: id, familyName: family.bill_payer_name, reason: "already has an invoice for this week" });
    else out.failed.push({ billPayerId: id, familyName: family.bill_payer_name, reason: r.error });
  }
  revalidateInvoicing();
  return out;
}

/** Recalculates a DRAFT invoice from the current fee agreements (e.g. once
 * a held child's 20 Hours ECE allocation is verified). Issued invoices are
 * never recalculated. */
export async function recalculateDraftInvoice(invoiceId: string): Promise<{ held: boolean; total: number; /** Nothing was left to charge (no fees this week), so the draft was retired. */ retired?: boolean; /** It had been approved or scheduled: it's a plain draft again and needs a fresh review (p210). */ reapprove?: boolean }> {
  const supabase = createClient();
  const { data: inv } = await (supabase.from("invoices") as any).select("*").eq("id", invoiceId).maybeSingle();
  if (!inv) throw new Error("Invoice not found.");
  if (inv.status !== "draft") throw new Error("Only a draft can be recalculated — issued invoices are never changed.");
  const week = String(inv.week_start_date).slice(0, 10);
  const paused = await weekBillingBlock(week);
  if (paused) throw new Error(`${paused} This draft can't be recalculated: clear it from Invoices → Drafts instead.`);
  const summary = await getWeeklyFeesByFamily(week);
  if (summary.feeStateComplete === false) throw new Error("Fee pauses and waivers couldn't be loaded, so the draft wasn't changed. Refresh the page and try again.");
  if (!summary.closures.complete) throw new Error("Centre closures couldn't be loaded, so fees could include closed days. The draft wasn't changed: refresh the page and try again.");
  const family = summary.families.find((f) => f.bill_payer_id === inv.bill_payer_id);
  if (!family) throw new Error("This family has no active children with fees for that week.");
  const totals = invoiceTotals(family);

  const { error: delError } = await supabase.from("invoice_line_items").delete().eq("invoice_id", invoiceId);
  if (delError) throw new Error(`Couldn't update the invoice lines: ${delError.message}`);
  const lines = invoiceLines(invoiceId, family);
  if (lines.length) {
    const { error: lineError } = await insertInvoiceLines(supabase, lines);
    if (lineError) throw new Error(`Couldn't update the invoice lines: ${lineError.message}`);
  }
  const { error } = await (supabase.from("invoices") as any)
    // An approval or schedule was for the amounts as they were: a recalculated draft goes back to a plain draft for a fresh review (p210).
    .update({ ...totals, recalculated_at: new Date().toISOString(), ...(inv.approved_at ? { approved_at: null, approved_by: null, scheduled_for: null, scheduled_by: null } : {}) })
    .eq("id", invoiceId)
    .eq("status", "draft");
  if (error) throw new Error(holidayFeeError(error.message) ?? `Couldn't update the invoice: ${error.message}`);

  // Every charge on it is now a no-fee week: there is nothing to invoice, so
  // the charge draft is retired (voided, never deleted). The no-fee record stays.
  let retired = false;
  if (totals.total_due <= 0 && !totals.hold_reason && family.children.some((c) => c.no_charge)) {
    const { data: { user } } = await supabase.auth.getUser();
    const cleared = { status: "void", cleared_at: new Date().toISOString(), cleared_by: user?.id ?? null, cleared_reason: "No fees this week: nothing left to charge" };
    let res = await (supabase.from("invoices") as any).update(cleared).eq("id", invoiceId).eq("status", "draft").select("id");
    // Before the 0160 update the cleared_* columns aren't there: void it as before.
    if (res.error && /cleared_/.test(res.error.message ?? "")) res = await (supabase.from("invoices") as any).update({ status: "void" }).eq("id", invoiceId).eq("status", "draft").select("id");
    retired = !res.error && Boolean(res.data?.length);
  }

  revalidatePath("/finances/invoices");
  revalidatePath("/finances/fees", "layout");
  revalidatePath("/finances/statements");
  return { held: !!totals.hold_reason, total: totals.total_due, ...(retired ? { retired } : {}), ...(inv.approved_at ? { reapprove: true } : {}) };
}

/** Emails one approved invoice to its family now (the same delivery as
 * Invoices → Send now). Drafts must be approved first. */
export async function sendInvoice(invoiceId: string) {
  const refused = await managementOnly();
  if (refused) throw new Error(refused);
  const r = await deliverInvoice(createClient(), invoiceId, { retryFailed: true });
  revalidateInvoicing();
  if (r.outcome !== "sent") throw new Error(`${r.number} wasn't sent: ${r.reason}`);
  if (r.warning) throw new Error(r.warning);
}

/** A test copy of the invoice email (with its PDF) to an authorised test
 * address. Nothing about the invoice changes: it isn't marked sent, isn't
 * owed, and the family's history is untouched. */
export async function sendTestInvoiceEmail(invoiceId: string, testEmail: string) {
  const r = await sendInvoiceTest(invoiceId, testEmail);
  if (!r.success) throw new Error(r.error);
}

export async function markInvoicePaid(invoiceId: string, paid: boolean) {
  const supabase = createClient();
  if (!paid) {
    // A bank payment approved (or linked) in Fees → Match payments is part of
    // the approval history: undo it there, so the history stays right.
    const [allocs, links] = await Promise.all([
      (supabase.from("fee_payment_allocations") as any).select("id").eq("invoice_id", invoiceId).is("reversed_at", null).limit(1),
      (supabase.from("fee_payment_approvals") as any).select("id").eq("linked_invoice_id", invoiceId).is("reversed_at", null).limit(1),
    ]);
    if ((!allocs.error && allocs.data?.length) || (!links.error && links.data?.length)) {
      throw new Error("This invoice was paid by a bank payment approved in Fees → Match payments. Reverse that match there instead.");
    }
  }
  const { error } = await (supabase.from("invoices") as any)
    .update({
      status: paid ? "paid" : "sent",
      paid_at: paid ? new Date().toISOString() : null,
      // Undoing a paid mark also clears any Xero match, so the invoice is
      // genuinely outstanding again rather than stuck "already matched"
      // the next time a Xero sync runs against it.
      ...(paid ? {} : { xero_transaction_id: null, xero_matched_at: null }),
    })
    .eq("id", invoiceId);
  if (error) throw new Error(`Could not update this invoice: ${error.message}`);

  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
  revalidatePath("/finances/xero");
}

/** Voids an invoice (e.g. it was drafted by mistake, or needs redoing) —
 * kept in the table rather than deleted, and frees up that family + week
 * to have a fresh invoice drafted for it. */
export async function voidInvoice(invoiceId: string) {
  const supabase = createClient();
  const { error } = await (supabase.from("invoices") as any).update({ status: "void" }).eq("id", invoiceId);
  if (error) {
    if (/invoice_has_payments/.test(error.message)) {
      throw new Error("This invoice has bank payments matched to it. Reverse them in Fees → Match payments before voiding it.");
    }
    throw new Error(`Could not void this invoice: ${error.message}`);
  }

  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
}

/** Emails a family a summary of everything they currently owe (every sent
 * invoice that isn't paid or voided yet), in one message — for chasing up
 * an overdue balance rather than re-sending each invoice individually. */
export async function sendStatement(billPayerId: string) {
  const statements = await getFamilyStatements();
  const statement = statements.find((s) => s.bill_payer_id === billPayerId);
  if (!statement) throw new Error("This family has nothing currently outstanding to send a statement for.");
  if (!statement.bill_payer_email) {
    throw new Error("This family has no email address on file — add one to their family account first.");
  }

  const resend = getResendClient();
  const { error } = await resend.emails.send({
    from: getInvoiceFromAddress(),
    to: statement.bill_payer_email,
    subject: "Statement of account — Beach Kids",
    html: renderStatementEmail(statement),
  });
  if (error) throw new Error(`Resend couldn't send this email: ${error.message}`);

  revalidatePath("/finances/statements");
}
