import "server-only";
// One place that turns an invoice into what the family receives: the
// email (subject, HTML, plain text) and the PDF. Previews, test sends,
// Send now, bulk sends and scheduled sends all come through here, so they
// can't differ. Nothing here writes anything.
import { getBillingSettings, cardPaymentsLive, type BillingSettings } from "@/lib/invoices/billing-settings";
import { paymentReferenceSuggestion } from "@/lib/email/invoice-email";
import { getInvoiceFromAddress } from "@/lib/email/resend-client";
import { renderWeeklyInvoiceEmail, type InvoiceEmailInput, type RenderedInvoiceEmail } from "@/lib/email/weekly-invoice-email";
import { buildInvoicePdf, invoicePdfName, type PaymentInfo } from "@/lib/invoices/pdf";
import { payUrl } from "@/lib/invoices/pay-link";
import { cardFee } from "@/lib/invoices/card-fee";
import { createClient } from "@/lib/supabase/server";
import { nzTodayDateString } from "@/lib/utils";
import { getFamilyCredits, getInvoicesList } from "@/lib/data/invoices";
import { bankReferenceFor } from "@/lib/billing/bank-reference-store";
import { computeAccountSummary, currentAccountSummary, readAccountSummary, type AccountSummary } from "@/lib/invoices/account-summary";
import type { Invoice } from "@/lib/types";
import { getFamilyNoFeeWeeks } from "@/lib/data/holiday-fees";
import { weekFeeRows, noFeeWeeksSentence } from "@/lib/fees/pause";
import { addDays } from "@/lib/utils";

type Client = ReturnType<typeof createClient>;

export type InvoiceDocuments = {
  from: string;
  replyTo: string | null;
  email: RenderedInvoiceEmail;
  pdf: Uint8Array;
  filename: string;
  settings: BillingSettings;
  /** The account summary shown (null when there isn't one: invoices sent before it existed). */
  account: AccountSummary | null;
  /** The bank reference shown. */
  reference: string;
};

const firstName = (full: string) => full.trim().split(/\s+/)[0] || full;

export function pdfPaymentInfo(invoice: Pick<Invoice, "bill_payer_reference" | "line_items">, settings: BillingSettings, reference?: string | null): PaymentInfo {
  return {
    accountName: settings.bankAccountName,
    accountNumber: settings.bankAccountNumber,
    reference: reference || paymentReferenceSuggestion(invoice),
    phone: settings.phone,
    centreName: settings.centreName,
    address: settings.address,
    licenceNumber: settings.licenceNumber,
    gstNumber: settings.gstNumber,
    email: settings.email,
    cardPayments: cardPaymentsLive(settings),
  };
}

/** Family credit kept on the account (payments approved as credit, not yet against an invoice). */
async function familyCredit(supabase: Client, billPayerId: string): Promise<number> {
  const { data, error } = await (supabase.from("fee_payment_allocations") as any).select("amount").eq("bill_payer_id", billPayerId).is("invoice_id", null).is("reversed_at", null);
  if (error) return 0;
  return Math.round(((data ?? []) as Array<{ amount: number }>).reduce((n, a) => n + Number(a.amount), 0) * 100) / 100;
}

export async function emailInputFor(invoice: Invoice, settings: BillingSettings, extras: { credit: number; payUrl: string | null; today: string; assetBase?: string; account?: AccountSummary | null; reference?: string | null }): Promise<InvoiceEmailInput> {
  return {
    greeting: firstName(invoice.bill_payer_name),
    number: invoice.invoice_number,
    issued: invoice.issued_date,
    due: invoice.due_date,
    weekStart: invoice.week_start_date,
    net: invoice.total_due,
    applied: invoice.status === "paid" ? invoice.total_due : invoice.paid_amount ?? 0,
    credit: extras.credit,
    automaticPayment: invoice.bill_payer_ap === true,
    paymentPending: false,
    today: extras.today,
    payee: settings.bankAccountName,
    account: settings.bankAccountNumber,
    reference: extras.reference || paymentReferenceSuggestion(invoice),
    phone: settings.phone,
    payUrl: extras.payUrl,
    summary: extras.account ?? null,
    cardFeeFull: extras.account && extras.account.totalOutstanding > 0 ? cardFee(extras.account.totalOutstanding, settings.cardFee).fee : undefined,
    cardPayments: cardPaymentsLive(settings),
    cardFee: cardFee(Math.max(0, invoice.status === "paid" ? 0 : invoice.total_due - (invoice.paid_amount ?? 0)), settings.cardFee).fee,
    note: invoice.notes,
    assetBase: extras.assetBase,
    feeRows: weekFeeRows(invoice.line_items),
    noFeeNote: extras.account?.noFeeWeeks?.length ? noFeeWeeksSentence(extras.account.noFeeWeeks) : "",
  };
}

/**
 * Whole weeks with no fees for this family since their last issued invoice
 * (at most 12 weeks back) that were set to be mentioned on the next invoice.
 * Information for the family only. If it can't be read, nothing is mentioned.
 */
async function earlierNoFeeWeeks(supabase: Client, invoice: Invoice, family: Invoice[]): Promise<Array<{ week: string; reason: string }>> {
  const week = String(invoice.week_start_date).slice(0, 10);
  const lastIssued = family.filter((i) => i.id !== invoice.id && (i.status === "sent" || i.status === "paid") && !i.transition_run_id && String(i.week_start_date).slice(0, 10) < week).map((i) => String(i.week_start_date).slice(0, 10)).sort().pop();
  const earliest = addDays(week, -84);
  const from = lastIssued && addDays(lastIssued, 7) > earliest ? addDays(lastIssued, 7) : earliest;
  const to = addDays(week, -7);
  if (from > to) return [];
  try {
    const weeks = await getFamilyNoFeeWeeks(invoice.bill_payer_id, from, to, { client: supabase });
    return weeks.filter((w) => w.whole && w.mention).map((w) => ({ week: w.week, reason: w.reason }));
  } catch {
    return [];
  }
}

/**
 * The account summary for this invoice. A draft's is worked out now, from
 * the family's issued invoices and approved payments (the same figures as
 * the Family account page and Statements). A sent invoice shows the one it
 * was sent with; invoices sent before summaries existed have none, and keep
 * their original layout.
 */
export async function accountSummaryFor(supabase: Client, invoice: Invoice, today: string): Promise<AccountSummary | null> {
  if (invoice.status === "void") return null;
  // An issued invoice shows what it was sent with…
  if (invoice.status !== "draft") {
    const saved = readAccountSummary(invoice.account_summary);
    if (saved) return saved;
    // …or, if it was issued before summaries were saved, the account as it stands today (as the payment page shows it).
    const [family, credits] = await Promise.all([getInvoicesList({ billPayerId: invoice.bill_payer_id }, supabase), getFamilyCredits(invoice.bill_payer_id, supabase)]);
    const current = currentAccountSummary(invoice, family, credits, today);
    // Nothing else owed or in credit: the email shows this invoice as before (overdue, part paid or paid).
    return Math.abs(current.broughtForward) < 0.005 ? null : current;
  }
  // A draft (preview, test send, Send now, scheduled send): always worked out now from the family's account.
  const [family, credits] = await Promise.all([getInvoicesList({ billPayerId: invoice.bill_payer_id }, supabase), getFamilyCredits(invoice.bill_payer_id, supabase)]);
  const summary = computeAccountSummary(invoice, family, credits, today);
  const noFeeWeeks = await earlierNoFeeWeeks(supabase, invoice, family);
  return noFeeWeeks.length ? { ...summary, noFeeWeeks } : summary;
}

/**
 * `forSend` is for the real send only: it gives a family their
 * child's-name reference if they don't have one yet. Previews and test
 * sends work out the same reference without saving anything.
 */
export async function buildInvoiceDocuments(invoice: Invoice, client?: Client, opts: { assetBase?: string; forSend?: boolean } = {}): Promise<InvoiceDocuments> {
  const supabase = client ?? createClient();
  const today = nzTodayDateString();
  const [settings, credit, link, reference, account] = await Promise.all([
    getBillingSettings(supabase),
    familyCredit(supabase, invoice.bill_payer_id),
    payUrl(invoice.id),
    bankReferenceFor(supabase, invoice.bill_payer_id, { save: opts.forSend === true }).catch(() => null),
    accountSummaryFor(supabase, invoice, today),
  ]);
  const shownReference = reference || paymentReferenceSuggestion(invoice);
  const email = renderWeeklyInvoiceEmail(await emailInputFor(invoice, settings, { credit, payUrl: link, today, assetBase: opts.assetBase, account, reference: shownReference }));
  const pdf = buildInvoicePdf(invoice, pdfPaymentInfo(invoice, settings, shownReference), account);
  return { from: getInvoiceFromAddress(), replyTo: settings.email, email, pdf, filename: invoicePdfName(invoice.invoice_number), settings, account, reference: shownReference };
}
