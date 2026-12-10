"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getWeeklyFeesByFamily } from "@/lib/data/fees";
import { getInvoiceById, getFamilyStatements, hasPriorInvoiceForBillPayer } from "@/lib/data/invoices";
import { getResendClient, getInvoiceFromAddress } from "@/lib/email/resend-client";
import { renderInvoiceEmail, renderStatementEmail } from "@/lib/email/invoice-email";
import { invoiceLines, invoiceTotals } from "@/lib/invoice-build";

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

/** Freezes one family's current Fees by family numbers into a new draft
 * invoice — a snapshot, not a live view, so editing hours afterwards never
 * silently changes what was already billed. Blocked by a DB constraint
 * (not just this check) from creating a second active invoice for the same
 * family + week, so re-running this after a draft already exists for that
 * week just surfaces a clear error instead of double-billing. */
export async function createDraftInvoice(billPayerId: string, weekStartDate: string): Promise<{ id: string }> {
  const summary = await getWeeklyFeesByFamily(weekStartDate);
  const family = summary.families.find((f) => f.bill_payer_id === billPayerId);
  if (!family) throw new Error("Couldn't find this family's fees for that week.");

  const supabase = createClient();
  const userId = await currentUserId();

  const issuedDate = new Date().toISOString().slice(0, 10);
  const dueDate = new Date(Date.now() + INVOICE_DUE_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const totals = invoiceTotals(family);
  if (totals.hold_reason && !summary.agreementsReady) {
    throw new Error("Some fees in this family need checking, and the 0089 database update (fee agreements) isn't in place yet to hold the draft. Apply it first.");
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
      throw new Error("An invoice already exists for this family for this week — void it first if you need to redo it.");
    }
    throw new Error(`Could not create the invoice: ${error?.message ?? "unknown error"}`);
  }

  const lineItems = invoiceLines(invoiceRow.id, family);
  if (lineItems.length) {
    const { error: lineError } = await supabase.from("invoice_line_items").insert(lineItems as any);
    if (lineError) {
      throw new Error(`The invoice was created but its line items failed to save: ${lineError.message}`);
    }
  }

  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
  revalidatePath("/finances/fees");
  return { id: invoiceRow.id };
}

/** Recalculates a DRAFT invoice from the current fee agreements (e.g. once
 * a held child's 20 Hours ECE allocation is verified). Issued invoices are
 * never recalculated. */
export async function recalculateDraftInvoice(invoiceId: string): Promise<{ held: boolean; total: number }> {
  const supabase = createClient();
  const { data: inv } = await (supabase.from("invoices") as any).select("id, status, bill_payer_id, week_start_date").eq("id", invoiceId).maybeSingle();
  if (!inv) throw new Error("Invoice not found.");
  if (inv.status !== "draft") throw new Error("Only a draft can be recalculated — issued invoices are never changed.");
  const week = String(inv.week_start_date).slice(0, 10);
  const summary = await getWeeklyFeesByFamily(week);
  const family = summary.families.find((f) => f.bill_payer_id === inv.bill_payer_id);
  if (!family) throw new Error("This family has no active children with fees for that week.");
  const totals = invoiceTotals(family);

  const { error: delError } = await supabase.from("invoice_line_items").delete().eq("invoice_id", invoiceId);
  if (delError) throw new Error(`Couldn't update the invoice lines: ${delError.message}`);
  const lines = invoiceLines(invoiceId, family);
  if (lines.length) {
    const { error: lineError } = await supabase.from("invoice_line_items").insert(lines as any);
    if (lineError) throw new Error(`Couldn't update the invoice lines: ${lineError.message}`);
  }
  const { error } = await (supabase.from("invoices") as any)
    .update({ ...totals, recalculated_at: new Date().toISOString() })
    .eq("id", invoiceId)
    .eq("status", "draft");
  if (error) throw new Error(`Couldn't update the invoice: ${error.message}`);

  revalidatePath("/finances/invoices");
  revalidatePath("/finances/fees", "layout");
  revalidatePath("/finances/statements");
  return { held: !!totals.hold_reason, total: totals.total_due };
}

/** Emails one invoice to its family via Resend, then marks it sent. Will
 * throw with a plain-language message if RESEND_API_KEY hasn't been set up
 * yet, or if the family has no email address on file — nothing silently
 * fails here. */
export async function sendInvoice(invoiceId: string) {
  const invoice = await getInvoiceById(invoiceId);
  if (!invoice) throw new Error("Invoice not found.");
  if (invoice.status === "void") throw new Error("This invoice has been voided.");
  if (invoice.hold_reason) throw new Error(`This draft is flagged — ${invoice.hold_reason}. Confirm the 20 Hours ECE on the child's Invoices tab (the draft then recalculates), or recalculate it once the fee is checked.`);
  if (!invoice.bill_payer_email) {
    throw new Error("This family has no email address on file — add one to their family account first.");
  }

  const isFirstInvoice = !(await hasPriorInvoiceForBillPayer(invoice.bill_payer_id, invoice.id));

  const resend = getResendClient();
  const { error } = await resend.emails.send({
    from: getInvoiceFromAddress(),
    to: invoice.bill_payer_email,
    subject: `Invoice ${invoice.invoice_number} — Beach Kids`,
    html: renderInvoiceEmail(invoice, { isFirstInvoice }),
  });
  if (error) throw new Error(`Resend couldn't send this email: ${error.message}`);

  const supabase = createClient();
  const { error: updateError } = await (supabase.from("invoices") as any)
    .update({ status: "sent", sent_at: new Date().toISOString(), sent_to_email: invoice.bill_payer_email })
    .eq("id", invoiceId);
  if (updateError) {
    throw new Error(`The email was sent, but the invoice couldn't be marked as sent: ${updateError.message}`);
  }

  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
}

/** Same email, same template, as a real send — but to an address you
 * choose instead of the family's real one on file, and clearly marked as
 * a test everywhere it shows up afterwards. Still moves the invoice to
 * "sent" so you can exercise the rest of the pipeline for real (it'll
 * show up in Statements and be a genuine candidate for Xero sync
 * matching) without any email ever reaching an actual parent. Use this to
 * try out the whole flow before sending real invoices; void the invoice
 * afterwards if you don't want it sitting in Statements as something a
 * real family owes. */
export async function sendTestInvoiceEmail(invoiceId: string, testEmail: string) {
  const invoice = await getInvoiceById(invoiceId);
  if (!invoice) throw new Error("Invoice not found.");
  if (invoice.status === "void") throw new Error("This invoice has been voided.");
  if (invoice.hold_reason) throw new Error("This draft is on hold until the held fees are checked and it's recalculated.");

  const trimmed = testEmail.trim();
  if (!trimmed || !trimmed.includes("@")) {
    throw new Error("Enter a valid email address to send the test to.");
  }

  // Same first-invoice check a real send would make, so the test preview
  // actually shows you the version this family would get.
  const isFirstInvoice = !(await hasPriorInvoiceForBillPayer(invoice.bill_payer_id, invoice.id));

  const resend = getResendClient();
  const { error } = await resend.emails.send({
    from: getInvoiceFromAddress(),
    to: trimmed,
    subject: `[TEST] Invoice ${invoice.invoice_number} — Beach Kids`,
    html: renderInvoiceEmail(invoice, { isFirstInvoice }),
  });
  if (error) throw new Error(`Resend couldn't send this test email: ${error.message}`);

  const supabase = createClient();
  const { error: updateError } = await (supabase.from("invoices") as any)
    .update({ status: "sent", sent_at: new Date().toISOString(), sent_to_email: `TEST → ${trimmed}` })
    .eq("id", invoiceId);
  if (updateError) {
    throw new Error(`The test email was sent, but the invoice couldn't be marked as sent: ${updateError.message}`);
  }

  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
  revalidatePath("/finances/xero");
}

/** Toggles an invoice between "sent" (outstanding) and "paid" — this is the
 * manual step that keeps the "currently owing" statement figure accurate,
 * since there's no live bank/Xero reconciliation wired in yet. */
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
