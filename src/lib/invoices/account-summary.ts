// The account summary on a weekly invoice: what the family owed before
// this invoice, what they've paid since the last one, this invoice, and the
// total they now owe.
//
// It is worked out from the same ledger as the Family account page and
// Statements (finance-ledger.ts), so the "Balance brought forward" here is
// exactly the balance those pages show, and "Total outstanding balance" is
// that balance once this invoice is issued. Nothing is charged twice: earlier
// invoices only ever reach this invoice as part of the balance brought
// forward, and this invoice's own amount stays separate (for accounting and
// FamilyBoost it is still just this week's fees).
//
// It is worked out just before an invoice is emailed (or issued) and saved
// with the invoice, so the PDF made again later shows what the family was
// sent. Drafts are never part of it: only issued invoices and approved
// payments count.

import type { FamilyCredit, Invoice } from "@/lib/types";
import { accountBalances, ledgerEntries, round2 } from "@/lib/finance-ledger";

export type AccountSummary = {
  v: 1;
  /** NZ date the summary was worked out (YYYY-MM-DD). */
  asAt: string;
  /** What the account owed once the previous invoice was issued (0 if this is the first). */
  previousBalance: number;
  /** Payments and credits received since then (a positive number). */
  paymentsReceived: number;
  /** What the account owes before this invoice. Negative = in credit. */
  broughtForward: number;
  /** This week's fees before WINZ. */
  weekFees: number;
  /** WINZ subsidy on this invoice (a positive number). */
  winz: number;
  /** This invoice: this week's fees less WINZ (the invoice total). */
  invoiceTotal: number;
  /** Balance brought forward plus this invoice. Negative = in credit. */
  totalOutstanding: number;
  /** 0160: earlier weeks with no fees for this family (a pause, or every child's week made free) to mention on this invoice. Information only: no figure above includes them. */
  noFeeWeeks?: Array<{ week: string; reason: string }>;
};

type SummaryInvoice = Pick<Invoice, "id" | "total_due" | "line_items">;

/** This week's fees and WINZ, from the invoice's lines, so fees − WINZ is always the invoice total. */
export function weekFigures(inv: SummaryInvoice): { weekFees: number; winz: number; invoiceTotal: number } {
  const invoiceTotal = round2(inv.total_due);
  // WINZ as it actually reduced each child's fee (never more than the fee).
  const winz = round2(inv.line_items.reduce((n, li) => n + Math.max(0, Number(li.fee_total) - Number(li.parent_pays)), 0));
  return { weekFees: round2(invoiceTotal + winz), winz, invoiceTotal };
}

/**
 * The summary for `invoice`, given every invoice on the family account and
 * any payments kept as credit. The invoice itself is left out of the
 * balance brought forward whatever its status, so a draft, an invoice being
 * sent now, or one shown again later are all treated the same way.
 */
export function computeAccountSummary(invoice: SummaryInvoice, familyInvoices: Invoice[], credits: FamilyCredit[], asAt: string): AccountSummary {
  const others = familyInvoices.filter((i) => i.id !== invoice.id);
  const entries = ledgerEntries(others, credits);
  const broughtForward = entries.length ? entries[entries.length - 1].balance : 0;
  // The previous invoice: the last charge in the ledger. Payments on or after
  // its date come after it (charges sort first within a day).
  let last = -1;
  entries.forEach((e, i) => {
    if (e.kind === "charge") last = i;
  });
  const previousBalance = last >= 0 ? entries[last].balance : 0;
  const paymentsReceived = round2(entries.slice(last + 1).reduce((n, e) => n + (e.kind === "payment" ? e.amount : -e.amount), 0));
  const week = weekFigures(invoice);
  return {
    v: 1,
    asAt,
    previousBalance: round2(previousBalance),
    paymentsReceived,
    broughtForward: round2(broughtForward),
    ...week,
    totalOutstanding: round2(broughtForward + week.invoiceTotal),
  };
}

/**
 * For an invoice issued before summaries were saved with invoices: the
 * family's account as it stands today, the same figures as the payment page.
 * This invoice shows what's still unpaid on it; everything else the family
 * owes (less any credit) is "previous outstanding fees". The invoice itself
 * and its amount are unchanged.
 */
export function currentAccountSummary(invoice: SummaryInvoice & { status: string; paid_amount?: number }, familyInvoices: Invoice[], credits: FamilyCredit[], asAt: string): AccountSummary {
  const net = round2(accountBalances(familyInvoices, asAt, credits).net);
  const unpaid = invoice.status === "sent" ? Math.max(0, round2(invoice.total_due - (invoice.paid_amount ?? 0))) : 0;
  const week = weekFigures(invoice);
  return {
    v: 1,
    asAt,
    previousBalance: round2(net - unpaid),
    paymentsReceived: 0,
    broughtForward: round2(net - unpaid),
    weekFees: week.weekFees,
    winz: week.winz,
    invoiceTotal: unpaid,
    totalOutstanding: net,
  };
}

/** A saved summary, if it is one this code understands. */
export function readAccountSummary(value: unknown): AccountSummary | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  const nums = ["previousBalance", "paymentsReceived", "broughtForward", "weekFees", "winz", "invoiceTotal", "totalOutstanding"];
  if (s.v !== 1 || typeof s.asAt !== "string" || !nums.every((k) => typeof s[k] === "number" && Number.isFinite(s[k]))) return null;
  return s as unknown as AccountSummary;
}

export type SummaryRow = { key: string; label: string; amount: number; /** Shown as a deduction (−$…). */ minus?: boolean; emphasis?: "subtotal" | "total" };

/**
 * The account summary families see on the email and PDF:
 *
 *   Previous outstanding fees   $180.00   (or "Credit on your account −$40.00")
 *   This week's fees             $90.00   (this invoice's total)
 *   Total amount owing          $270.00   (or "Account in credit")
 *
 * Empty when nothing was owing (or in credit) before this invoice: then the
 * amount owing is just this week's fees and no table is needed.
 */
export function accountSummaryRows(s: AccountSummary): SummaryRow[] {
  if (round2(s.broughtForward) === 0) return [];
  return [
    s.broughtForward > 0
      ? { key: "previous", label: "Previous outstanding fees", amount: s.broughtForward }
      : { key: "credit", label: "Credit on your account", amount: -s.broughtForward, minus: true },
    { key: "fees", label: "This week’s fees", amount: s.invoiceTotal },
    s.totalOutstanding < 0
      ? { key: "total", label: "Account in credit", amount: -s.totalOutstanding, emphasis: "total" }
      : { key: "total", label: "Total amount owing", amount: s.totalOutstanding, emphasis: "total" },
  ];
}

/** "$1,234.50", "−$45.00" for deductions (a real minus sign), "$0.00" never signed. */
export function summaryMoney(amount: number, minus = false): string {
  const a = Math.abs(round2(amount));
  const text = `$${a.toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return minus && a > 0 ? `−${text}` : text;
}

/** The headline for the lilac panel: label, figure and a short line under it. */
export function accountHeadline(s: AccountSummary, dueText: string): { label: string; figure: number; hint: string; nothingToPay: boolean } {
  if (s.totalOutstanding < 0) return { label: "Your account is in credit", figure: -s.totalOutstanding, hint: "Nothing to pay this week. Thank you", nothingToPay: true };
  if (round2(s.totalOutstanding) === 0) return { label: "Total amount owing", figure: 0, hint: "Nothing to pay. Thank you", nothingToPay: true };
  const earlier = s.broughtForward > 0 ? `Includes ${summaryMoney(s.broughtForward)} of previous outstanding fees · ` : "";
  return { label: "Total amount owing", figure: s.totalOutstanding, hint: `${earlier}${dueText}`, nothingToPay: false };
}
