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
import type { Invoice } from "@/lib/types";

type Client = ReturnType<typeof createClient>;

export type InvoiceDocuments = {
  from: string;
  replyTo: string | null;
  email: RenderedInvoiceEmail;
  pdf: Uint8Array;
  filename: string;
  settings: BillingSettings;
};

const firstName = (full: string) => full.trim().split(/\s+/)[0] || full;

export function pdfPaymentInfo(invoice: Pick<Invoice, "bill_payer_reference" | "line_items">, settings: BillingSettings): PaymentInfo {
  return {
    accountName: settings.bankAccountName,
    accountNumber: settings.bankAccountNumber,
    reference: paymentReferenceSuggestion(invoice),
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

export async function emailInputFor(invoice: Invoice, settings: BillingSettings, extras: { credit: number; payUrl: string | null; today: string; assetBase?: string }): Promise<InvoiceEmailInput> {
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
    reference: paymentReferenceSuggestion(invoice),
    phone: settings.phone,
    payUrl: extras.payUrl,
    cardPayments: cardPaymentsLive(settings),
    cardFee: cardFee(Math.max(0, invoice.status === "paid" ? 0 : invoice.total_due - (invoice.paid_amount ?? 0)), settings.cardFee).fee,
    note: invoice.notes,
    assetBase: extras.assetBase,
  };
}

export async function buildInvoiceDocuments(invoice: Invoice, client?: Client, opts: { assetBase?: string } = {}): Promise<InvoiceDocuments> {
  const supabase = client ?? createClient();
  const [settings, credit, link] = await Promise.all([getBillingSettings(supabase), familyCredit(supabase, invoice.bill_payer_id), payUrl(invoice.id)]);
  const email = renderWeeklyInvoiceEmail(await emailInputFor(invoice, settings, { credit, payUrl: link, today: nzTodayDateString(), assetBase: opts.assetBase }));
  const pdf = buildInvoicePdf(invoice, pdfPaymentInfo(invoice, settings));
  return { from: getInvoiceFromAddress(), replyTo: settings.email, email, pdf, filename: invoicePdfName(invoice.invoice_number), settings };
}
