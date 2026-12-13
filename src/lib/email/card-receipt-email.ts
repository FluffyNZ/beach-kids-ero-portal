// The "we've received your card payment" email, in the Earlydesk design
// (shared pieces in ./brand). Sent once, after Stripe has confirmed the payment: to the
// family for a real payment, and only to the admin who ran it for a test.
import { amountPanel, closing, esc, greeting, keyValueRows, money, notice, para, plainText, renderEmailDocument, row, small } from "@/lib/email/brand";

export type CardReceiptInput = {
  greeting: string;
  centreName: string;
  invoiceNumber: string;
  period: string;
  /** What went against the invoice. */
  amount: number;
  /** The card fee added on top. */
  fee: number;
  /** What the card was charged. */
  total: number;
  /** When Stripe confirmed it (ISO timestamp). */
  paidAt: string;
  /** "Visa ending 4242", when Stripe has told us. */
  card: string | null;
  /** What's still owed on the invoice afterwards; null for a test. */
  leftOnInvoice: number | null;
  /** Any of the payment kept as credit on the family's account. */
  toCredit: number;
  /** "account": paid the family's whole balance, not one invoice (0104). */
  scope?: "invoice" | "account";
  /** For a whole-balance payment: what the account still owes afterwards; null for a test. */
  leftOnAccount?: number | null;
  phone: string;
  test: boolean;
  assetBase?: string;
};

function nzDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "long", year: "numeric" }).format(d);
}

export function renderCardReceiptEmail(d: CardReceiptInput): { subject: string; preheader: string; html: string; text: string } {
  const name = d.greeting.trim() || "there";
  const paidOn = nzDateTime(d.paidAt);
  const whole = d.scope === "account";
  const subject = `${d.test ? "[Test] " : ""}${d.centreName} | Payment received | ${whole ? "Account balance" : d.period}`;
  const preheader = whole ? `Thank you. We’ve received ${money(d.total)} by card for your account.` : `Thank you. We’ve received ${money(d.total)} by card for invoice ${d.invoiceNumber}.`;
  const after = whole
    ? d.test
      ? "This was a test payment made with Stripe’s test keys. No money moved, and nothing was recorded against the family’s account."
      : d.toCredit > 0
      ? `Your balance had changed by the time this payment arrived, so ${money(d.toCredit)} has been kept as credit on your account. We’ll be in touch about it.`
      : d.leftOnAccount && d.leftOnAccount > 0
      ? `${money(d.leftOnAccount)} is still owing on your account.`
      : "Your account is now paid in full. There’s nothing more to pay."
    : d.test
    ? "This was a test payment made with Stripe’s test keys. No money moved, and nothing was recorded against this invoice or the family’s account."
    : d.toCredit > 0
    ? `This invoice had already been paid, so ${money(d.toCredit)} has been kept as credit on your account. We’ll be in touch about it.`
    : d.leftOnInvoice && d.leftOnInvoice > 0
    ? `${money(d.leftOnInvoice)} is still to pay on this invoice.`
    : "This invoice is now paid in full. There’s nothing more to pay.";
  const rows = [
    whole ? { key: "Paid", value: "Your account balance", strong: false } : { key: "Invoice", value: `${d.invoiceNumber} · ${d.period}`, strong: false },
    { key: whole ? "Paid towards your account" : "Paid towards your invoice", value: money(d.amount) },
    ...(d.fee > 0 ? [{ key: "Card payment fee", value: money(d.fee) }] : []),
    { key: "Charged to your card", value: money(d.total) },
    ...(d.card ? [{ key: "Card", value: d.card, strong: false }] : []),
    ...(paidOn ? [{ key: "Date", value: paidOn, strong: false }] : []),
  ];
  const feeNote = d.fee > 0 ? "The card payment fee is charged by the card payment provider and isn’t a childcare fee." : "";

  const text = plainText([
    `Kia ora ${name},`,
    d.test ? "TEST PAYMENT: no money moved." : "",
    whole ? "Thank you. We’ve received your card payment for your account balance." : `Thank you. We’ve received your card payment for invoice ${d.invoiceNumber} (${d.period}).`,
    [`${whole ? "Paid towards your account" : "Paid towards your invoice"}   ${money(d.amount)}`, d.fee > 0 ? `Card payment fee   ${money(d.fee)}` : "", `Charged to your card   ${money(d.total)}`, d.card ? `Card   ${d.card}` : "", paidOn ? `Date   ${paidOn}` : ""].filter(Boolean).join("\n"),
    after,
    feeNote,
    `Need a hand? Just reply or text us on ${d.phone}.`,
    `Ngā mihi nui,\nThe ${d.centreName} team`,
  ]);

  const body = [
    d.test ? `<tr><td style="font-size:1px;line-height:20px;height:20px;">&nbsp;</td></tr>${notice("<strong>Test payment.</strong> No money moved.")}` : "",
    greeting(name, whole ? "Thank you. We’ve received your card payment for <strong>your account balance</strong>." : `Thank you. We’ve received your card payment for <strong>${esc(d.period)}</strong>.`),
    amountPanel({ label: "Payment received", figure: money(d.total), hint: paidOn ? `Paid by card on ${paidOn}` : "Paid by card", assetBase: d.assetBase }),
    row(keyValueRows(rows), "padding:16px 0 0;"),
    row(para(esc(after), "font-size:15px;line-height:22px;"), "padding:14px 0 0;"),
    feeNote ? row(small(esc(feeNote)), "padding:8px 0 0;") : "",
    closing({ linesHtml: [], phone: d.phone, signoff: `The ${d.centreName} team` }),
  ].join("\n");

  const html = renderEmailDocument({ subject, preheader, title: "Payment received", meta: [whole ? "Account balance" : d.invoiceNumber], body, assetBase: d.assetBase, centreName: d.centreName });
  return { subject, preheader, html, text };
}
