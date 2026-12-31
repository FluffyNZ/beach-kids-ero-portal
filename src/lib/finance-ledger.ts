import type { FamilyCredit, Invoice } from "@/lib/types";
import { waivedView } from "@/lib/fees/pause";
import { fmtDate, fmtWeek, invoiceBalance, isOverdueInvoice, isUnpaidInvoice, nzDateOf, sentAsTest } from "@/lib/finance-format";

// A family account's ledger, built from its invoices and approved payments:
// - a charge on each invoice's issue date, once it has been sent (status
//   sent or paid) — drafts and void invoices are never charges;
// - each payment approved in Fees → Match payments, on the payment's date,
//   for the amount it paid on that invoice (so part payments and one payment
//   covering several invoices show exactly what was paid);
// - payment left as family credit (approved explicitly), on its date;
// - for an invoice marked paid by hand (no matched payment), one payment of
//   the whole amount on the date it was marked paid — or of whatever the
//   matched payments didn't cover, if it was marked paid after a part payment.

export type LedgerEntry = {
  date: string;
  kind: "charge" | "payment";
  invoiceId: string;
  invoiceNumber: string;
  description: string;
  amount: number;
  /** Running balance after this entry. */
  balance: number;
};

/** " · Mia: Christmas holidays, no charge" for each child on the invoice who wasn't charged (0160). */
function noChargeNote(inv: Invoice): string {
  return inv.line_items
    .map((l) => ({ l, w: waivedView(l) }))
    .filter((x) => x.w)
    .map((x) => ` · ${x.l.child_name}: ${x.w!.reason}, no charge`)
    .join("");
}

export function ledgerEntries(invoices: Invoice[], credits: FamilyCredit[] = []): LedgerEntry[] {
  const raw: Omit<LedgerEntry, "balance">[] = [];
  for (const inv of invoices) {
    if (inv.status !== "sent" && inv.status !== "paid") continue;
    raw.push({
      date: inv.issued_date,
      kind: "charge",
      invoiceId: inv.id,
      invoiceNumber: inv.invoice_number,
      description: `Invoice ${inv.invoice_number} · week of ${fmtWeek(inv.week_start_date)}${sentAsTest(inv) ? " (sent as a test)" : ""}${noChargeNote(inv)}`,
      amount: inv.total_due,
    });
    const matched = inv.allocations ?? [];
    for (const a of matched) {
      raw.push({
        date: a.date,
        kind: "payment",
        invoiceId: inv.id,
        invoiceNumber: inv.invoice_number,
        description: `Payment for ${inv.invoice_number}${round2(a.amount) < round2(inv.total_due) ? " (part)" : ""} · ${a.fromCredit ? "from credit" : a.method === "card" ? "card payment" : "bank payment"}`,
        amount: a.amount,
      });
    }
    if (inv.status === "paid") {
      const covered = round2(matched.reduce((s, a) => s + a.amount, 0));
      const rest = round2(inv.total_due - covered);
      // A small balance written off (0162): not money received, and said so.
      const off = inv.write_off ? round2(Math.min(inv.write_off.amount, Math.max(0, rest))) : 0;
      if (off > 0) {
        raw.push({ date: inv.write_off!.date, kind: "payment", invoiceId: inv.id, invoiceNumber: inv.invoice_number, description: `Written off for ${inv.invoice_number} · ${inv.write_off!.reason} (not a payment)`, amount: off });
      }
      if (round2(rest - off) > 0) {
        raw.push({
          date: inv.paid_at ? nzDateOf(inv.paid_at) : inv.issued_date,
          kind: "payment",
          invoiceId: inv.id,
          invoiceNumber: inv.invoice_number,
          description: `Payment for ${inv.invoice_number}${matched.length ? " (rest, marked paid)" : ""}${inv.xero_transaction_id ? " · Xero bank transaction" : ""}${inv.paid_at ? "" : " · date not recorded"}`,
          amount: round2(rest - off),
        });
      }
    }
  }
  for (const c of credits) {
    raw.push({
      date: c.date,
      kind: "payment",
      invoiceId: "",
      invoiceNumber: "",
      description: `Payment kept as credit · received ${fmtDate(c.date)}`,
      amount: c.amount,
    });
  }
  raw.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date ? -1 : 1
      : a.kind !== b.kind
        ? a.kind === "charge" ? -1 : 1
        : a.invoiceNumber.localeCompare(b.invoiceNumber)
  );
  let balance = 0;
  return raw.map((e) => {
    balance += e.kind === "charge" ? e.amount : -e.amount;
    return { ...e, balance: round2(balance) };
  });
}

export type StatementSummary = {
  from: string;
  to: string;
  openingBalance: number;
  totalCharges: number;
  totalPayments: number;
  closingBalance: number;
  entries: LedgerEntry[];
  /** Invoices the family was sent and that were later voided, issued in the
   * period. Shown for information only: they are never charges, so they
   * don't change any total or balance. */
  voided: VoidedInvoiceLine[];
  /** 0160: weeks in the period with no fees for this family and no invoice (a pause, or every child's week made free). Information only. */
  noFeeWeeks?: Array<{ week: string; reason: string; children: string[] }>;
};

export type VoidedInvoiceLine = {
  date: string;
  invoiceId: string;
  invoiceNumber: string;
  description: string;
  /** What the invoice was for before it was voided. Nothing is owed on it. */
  originalAmount: number;
};

/** Voided invoices the family actually received (sent for real, not as a
 * test, and not a draft that was voided before sending), issued `from`…`to`. */
export function voidedInvoiceLines(invoices: Invoice[], from: string, to: string): VoidedInvoiceLine[] {
  return invoices
    .filter((inv) => inv.status === "void" && Boolean(inv.sent_at) && !sentAsTest(inv) && inv.issued_date >= from && inv.issued_date <= to)
    .map((inv) => ({
      date: inv.issued_date,
      invoiceId: inv.id,
      invoiceNumber: inv.invoice_number,
      description: `Invoice ${inv.invoice_number} · week of ${fmtWeek(inv.week_start_date)}`,
      originalAmount: inv.total_due,
    }))
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.invoiceNumber.localeCompare(b.invoiceNumber)));
}

/** Opening balance at the start of `from`, the charges and payments dated
 * `from`…`to` (inclusive) and the closing balance at the end of `to`. */
export function buildStatement(invoices: Invoice[], from: string, to: string, credits: FamilyCredit[] = []): StatementSummary {
  const all = ledgerEntries(invoices, credits);
  const before = all.filter((e) => e.date < from);
  const within = all.filter((e) => e.date >= from && e.date <= to);
  const openingBalance = before.length ? before[before.length - 1].balance : 0;
  const totalCharges = round2(within.filter((e) => e.kind === "charge").reduce((s, e) => s + e.amount, 0));
  const totalPayments = round2(within.filter((e) => e.kind === "payment").reduce((s, e) => s + e.amount, 0));
  return {
    from,
    to,
    openingBalance,
    totalCharges,
    totalPayments,
    closingBalance: round2(openingBalance + totalCharges - totalPayments),
    entries: within,
    voided: voidedInvoiceLines(invoices, from, to),
  };
}

/** Current balance and overdue portion for one family account. `credit` is
 * payment kept as family credit; `net` is what's owed after it. */
export function accountBalances(invoices: Invoice[], today: string, credits: FamilyCredit[] = []) {
  let outstanding = 0;
  let overdue = 0;
  let unpaidCount = 0;
  let overdueCount = 0;
  // Same rules as the invoice list's Unpaid and Overdue filters.
  for (const inv of invoices) {
    const balance = invoiceBalance(inv);
    if (!isUnpaidInvoice(inv, balance)) continue;
    outstanding += balance ?? 0;
    unpaidCount += 1;
    if (isOverdueInvoice(inv, today, balance)) {
      overdue += balance ?? 0;
      overdueCount += 1;
    }
  }
  const credit = round2(credits.reduce((n, c) => n + c.amount, 0));
  return { outstanding: round2(outstanding), overdue: round2(overdue), unpaidCount, overdueCount, credit, net: round2(outstanding - credit) };
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}
