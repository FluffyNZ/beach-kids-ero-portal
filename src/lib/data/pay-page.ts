import "server-only";
// What a family's payment page shows. The page is opened from the link in
// an invoice email, with nobody signed in, so this reads with the server's
// own key — but only ever the one invoice named by a valid, unexpired,
// signed link, and only the few details needed to pay it. It never writes.
import { createAdminClient } from "@/lib/supabase/admin";
import { getInvoiceById } from "@/lib/data/invoices";
import { getBillingSettings, cardPaymentsLive } from "@/lib/invoices/billing-settings";
import { checkPayToken } from "@/lib/invoices/pay-link";
import { paymentReferenceSuggestion } from "@/lib/email/invoice-email";
import { formatAccount, periodOf } from "@/lib/email/weekly-invoice-email";
import { invoiceBalance } from "@/lib/finance-format";

export type PayPageClosed = { state: "invalid" | "expired" | "unavailable"; centreName: string; phone: string };
export type PayPageInvoice = {
  state: "open" | "paid" | "void";
  centreName: string;
  phone: string;
  invoiceNumber: string;
  period: string;
  dueDate: string | null;
  /** What is still owed on this invoice right now. */
  amount: number;
  payee: string;
  /** Shown with hyphens. */
  account: string;
  /** Copied as digits only. */
  accountDigits: string;
  reference: string;
  cardPayments: boolean;
};
export type PayPage = PayPageClosed | PayPageInvoice;

export function hasInvoice(page: PayPage): page is PayPageInvoice {
  return page.state === "open" || page.state === "paid" || page.state === "void";
}

const FALLBACK = { centreName: "Beach Kids Waihi", phone: "027 600 0705" };

export async function getPayPage(token: string): Promise<PayPage> {
  const check = await checkPayToken(token);
  if (!check.ok) return { state: check.reason, ...FALLBACK };
  try {
    const admin = createAdminClient() as any;
    const [invoice, settings] = await Promise.all([getInvoiceById(check.invoiceId, admin), getBillingSettings(admin)]);
    const who = { centreName: settings.centreName, phone: settings.phone };
    // Only invoices that have actually been issued can be paid from a link.
    if (!invoice || invoice.status === "draft") return { state: "unavailable", ...who };
    const balance = invoice.status === "void" ? 0 : invoiceBalance(invoice) ?? 0;
    const account = formatAccount(settings.bankAccountNumber);
    return {
      state: invoice.status === "void" ? "void" : balance > 0 ? "open" : "paid",
      ...who,
      invoiceNumber: invoice.invoice_number,
      period: periodOf(invoice.week_start_date),
      dueDate: invoice.due_date,
      amount: balance,
      payee: settings.bankAccountName,
      account,
      accountDigits: account.replace(/\D/g, ""),
      reference: paymentReferenceSuggestion(invoice),
      cardPayments: cardPaymentsLive(settings),
    };
  } catch {
    return { state: "unavailable", ...FALLBACK };
  }
}
