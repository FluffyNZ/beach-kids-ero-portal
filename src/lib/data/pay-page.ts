import "server-only";
// What a family's payment page shows. The page is opened from the link in
// an invoice email, with nobody signed in, so this reads with the server's
// own key — but only ever the one invoice named by a valid, unexpired,
// signed link, and only the few details needed to pay it. It never writes.
import { createAdminClient } from "@/lib/supabase/admin";
import { getInvoiceById } from "@/lib/data/invoices";
import { getBillingSettings, cardOffer } from "@/lib/invoices/billing-settings";
import { cardFee, cardFeeRateText } from "@/lib/invoices/card-fee";
import { checkPayToken } from "@/lib/invoices/pay-link";
import { paymentReferenceSuggestion } from "@/lib/email/invoice-email";
import { formatAccount, periodOf } from "@/lib/email/weekly-invoice-email";
import { invoiceBalance } from "@/lib/finance-format";
import { getFamilyCredits, getInvoicesList } from "@/lib/data/invoices";
import { accountBalances } from "@/lib/finance-ledger";
import { nzTodayDateString } from "@/lib/utils";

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
  /** For the server only (never shown): which invoice and family this is. */
  invoiceId: string;
  billPayerId: string;
  /** The card option, when this viewer is offered it: the fee added and the total charged. */
  card: { fee: number; total: number; rate: string; test: boolean } | null;
  /** A card payment that has just been made on Stripe's page and is being confirmed, or a finished test. */
  cardNotice: "confirming" | "test_paid" | null;
  /**
   * The family's whole account, when it owes more than this invoice: the
   * total outstanding (all sent invoices, less credit held), and the card
   * fee and total for paying all of it by card (when that's offered).
   */
  full: { amount: number; otherInvoices: number; card: { fee: number; total: number; test: boolean } | null } | null;
};
export type PayPage = PayPageClosed | PayPageInvoice;

export function hasInvoice(page: PayPage): page is PayPageInvoice {
  return page.state === "open" || page.state === "paid" || page.state === "void";
}

const FALLBACK = { centreName: "Beach Kids Waihi", phone: "027 600 0705" };

export async function getPayPage(token: string, opts: { viewerAdmin?: boolean; returned?: string | null } = {}): Promise<PayPage> {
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
    const offer = cardOffer(settings, { admin: opts.viewerAdmin === true });
    const fee = cardFee(balance, offer.rate);
    let cardNotice: PayPageInvoice["cardNotice"] = null;
    if (settings.cardReady && (offer.offered || opts.returned === "done")) {
      // The latest card payment for this invoice, in the mode this viewer is using.
      const { data: last } = await admin.from("card_payments").select("status, paid_at, livemode").eq("invoice_id", invoice.id).eq("livemode", !offer.test).order("created_at", { ascending: false }).limit(1);
      const row = (last ?? [])[0];
      if (row?.status === "open" && opts.returned === "done") cardNotice = "confirming";
      else if (row?.status === "paid" && row.livemode === false && row.paid_at && Date.now() - new Date(row.paid_at).getTime() < 15 * 60_000) cardNotice = "test_paid";
    }
    // Everything the family owes (sent invoices less credit held) — the same
    // figure as their account page, statements and the invoice summary.
    let full: PayPageInvoice["full"] = null;
    if (invoice.status !== "void") {
      const [family, credits] = await Promise.all([getInvoicesList({ billPayerId: invoice.bill_payer_id }, admin), getFamilyCredits(invoice.bill_payer_id, admin)]);
      const net = accountBalances(family, nzTodayDateString(), credits).net;
      if (net > balance + 0.004) {
        // Paying the whole balance by card needs the 0104 update.
        const fullCardReady = offer.offered && settings.cardReady && !(await admin.from("card_payments").select("scope").limit(1)).error;
        const f = cardFee(net, offer.rate);
        full = { amount: net, otherInvoices: Math.round((net - balance) * 100) / 100, card: fullCardReady ? { fee: f.fee, total: f.total, test: offer.test } : null };
      }
    }
    return {
      full,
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
      invoiceId: invoice.id,
      billPayerId: invoice.bill_payer_id,
      card: offer.offered && balance > 0 && invoice.status !== "void" ? { fee: fee.fee, total: fee.total, rate: cardFeeRateText(offer.rate), test: offer.test } : null,
      cardNotice,
    };
  } catch {
    return { state: "unavailable", ...FALLBACK };
  }
}
