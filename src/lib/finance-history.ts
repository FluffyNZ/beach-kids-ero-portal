// A family account's transaction history, for the account page: each
// invoice as a charge, and each payment once — with the invoices it paid and
// anything kept as credit — and the running balance after every line.
//
// Built from the same invoices, approved payments and credit as the ledger
// (finance-ledger.ts), so the balance it ends on is exactly the account
// balance on Statements and on invoices. The difference is presentation: the
// ledger has one line per invoice a payment touched; this groups those back
// into the one payment the family made.

import type { FamilyCredit, Invoice } from "@/lib/types";
import { fmtDate, fmtWeek, nzDateOf } from "@/lib/finance-format";
import { round2 } from "@/lib/finance-ledger";

export type HistoryPart = { invoiceId: string | null; invoiceNumber: string | null; amount: number; fromCredit: boolean };

export type HistoryRow = {
  key: string;
  date: string;
  kind: "charge" | "payment";
  title: string;
  detail: string;
  amount: number;
  /** Running balance after this line. Negative = in credit. */
  balance: number;
  invoiceId: string | null;
  /** Payments: where the money went. */
  parts: HistoryPart[];
};

export function transactionHistory(invoices: Invoice[], credits: FamilyCredit[] = []): HistoryRow[] {
  const rows: Omit<HistoryRow, "balance">[] = [];
  const numberOf = new Map(invoices.map((i) => [i.id, i.invoice_number]));

  for (const inv of invoices) {
    if (inv.status !== "sent" && inv.status !== "paid") continue;
    rows.push({
      key: `charge-${inv.id}`,
      date: inv.issued_date,
      kind: "charge",
      title: `Invoice ${inv.invoice_number}`,
      detail: `Week of ${fmtWeek(inv.week_start_date)}${inv.transition_run_id ? " · starting balance" : ""}`,
      amount: round2(inv.total_due),
      invoiceId: inv.id,
      parts: [],
    });
  }

  // Approved payments, grouped back into the payment the family made.
  type Group = { date: string; method: "bank" | "card"; parts: HistoryPart[] };
  const groups = new Map<string, Group>();
  const group = (approvalId: string, date: string, method: "bank" | "card") => {
    const k = `${approvalId}|${date}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { date, method, parts: [] }));
    if (method === "card") g.method = "card";
    return g;
  };
  for (const inv of invoices) {
    if (inv.status !== "sent" && inv.status !== "paid") continue;
    for (const a of inv.allocations ?? []) {
      group(a.approvalId, a.date, a.method === "card" ? "card" : "bank").parts.push({ invoiceId: inv.id, invoiceNumber: inv.invoice_number, amount: round2(a.amount), fromCredit: a.fromCredit === true });
    }
  }
  for (const c of credits) group(c.approvalId, c.date, "bank").parts.push({ invoiceId: null, invoiceNumber: null, amount: round2(c.amount), fromCredit: false });
  for (const [k, g] of Array.from(groups.entries())) {
    const total = round2(g.parts.reduce((n, p) => n + p.amount, 0));
    const onInvoices = g.parts.filter((p) => p.invoiceId).sort((a, b) => (a.invoiceNumber ?? "").localeCompare(b.invoiceNumber ?? ""));
    const credit = round2(g.parts.filter((p) => !p.invoiceId).reduce((n, p) => n + p.amount, 0));
    const bits = [
      ...onInvoices.map((p) => `${p.invoiceNumber} $${p.amount.toFixed(2)}${p.fromCredit ? " (from credit)" : ""}`),
      ...(credit > 0 ? [`$${credit.toFixed(2)} kept as credit`] : []),
    ];
    rows.push({
      key: `payment-${k}`,
      date: g.date,
      kind: "payment",
      title: g.method === "card" ? "Card payment" : "Payment received",
      detail: bits.length ? `Paid ${bits.join(" · ")}` : "",
      amount: total,
      invoiceId: onInvoices.length === 1 ? onInvoices[0].invoiceId : null,
      parts: [...onInvoices, ...(credit > 0 ? [{ invoiceId: null, invoiceNumber: null, amount: credit, fromCredit: false }] : [])],
    });
  }

  // Marked paid by hand (no matched payment covers it), as in the ledger.
  for (const inv of invoices) {
    if (inv.status !== "paid") continue;
    const covered = round2((inv.allocations ?? []).reduce((n, a) => n + a.amount, 0));
    const left = round2(inv.total_due - covered);
    if (left <= 0) continue;
    // A small balance written off (0162) is shown as that, never as a payment received.
    const off = inv.write_off ? round2(Math.min(inv.write_off.amount, left)) : 0;
    if (off > 0) {
      rows.push({ key: `writeoff-${inv.id}`, date: inv.write_off!.date, kind: "payment", title: "Written off", detail: `${numberOf.get(inv.id)} $${off.toFixed(2)} · ${inv.write_off!.reason} · not a payment`, amount: off, invoiceId: inv.id, parts: [{ invoiceId: inv.id, invoiceNumber: inv.invoice_number, amount: off, fromCredit: false }] });
    }
    const rest = round2(left - off);
    if (rest <= 0) continue;
    rows.push({
      key: `byhand-${inv.id}`,
      date: inv.paid_at ? nzDateOf(inv.paid_at) : inv.issued_date,
      kind: "payment",
      title: "Payment recorded",
      detail: `Paid ${numberOf.get(inv.id)} $${rest.toFixed(2)}${inv.xero_transaction_id ? " · Xero bank transaction" : " · marked paid"}${inv.paid_at ? "" : ` · date not recorded (${fmtDate(inv.issued_date)} shown)`}`,
      amount: rest,
      invoiceId: inv.id,
      parts: [{ invoiceId: inv.id, invoiceNumber: inv.invoice_number, amount: rest, fromCredit: false }],
    });
  }

  rows.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.kind !== b.kind ? (a.kind === "charge" ? -1 : 1) : a.title.localeCompare(b.title)));
  let balance = 0;
  return rows.map((r) => {
    balance = round2(balance + (r.kind === "charge" ? r.amount : -r.amount));
    return { ...r, balance };
  });
}

/** Each payment's share of one invoice: "Paid $45.00 on 2 Dec 2026 (bank payment)". */
export function invoicePaymentLines(inv: Invoice): string[] {
  const lines = (inv.allocations ?? []).map((a) => `$${a.amount.toFixed(2)} on ${fmtDate(a.date)} · ${a.fromCredit ? "from credit" : a.method === "card" ? "card payment" : "bank payment"}`);
  if (inv.status === "paid") {
    const covered = round2((inv.allocations ?? []).reduce((n, a) => n + a.amount, 0));
    const rest = round2(inv.total_due - covered);
    const off = inv.write_off ? round2(Math.min(inv.write_off.amount, Math.max(0, rest))) : 0;
    if (off > 0) lines.push(`$${off.toFixed(2)} written off on ${fmtDate(inv.write_off!.date)} · ${inv.write_off!.reason}`);
    if (round2(rest - off) > 0) lines.push(`$${round2(rest - off).toFixed(2)}${inv.paid_at ? ` on ${fmtDate(nzDateOf(inv.paid_at))}` : ""} · marked paid`);
  }
  return lines;
}
