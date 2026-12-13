// The weekly invoice email, in the Earlydesk design (DM Sans, charcoal and
// lilac, the lilac coastline panel), built from the shared pieces in
// ./brand so receipts and statements look the same. One renderer for
// previews, test sends, single, bulk and scheduled sends. It has no side
// effects: it only turns an invoice snapshot into a subject, HTML and
// plain text.
//
// What the family sees adapts to where the invoice stands:
//   due · partial · overdue · ap (automatic payment) · pending · credit · paid

import { amountPanel, bankDetails, button, closing, esc as escHtml, greeting, money as moneyOf, notice, para, plainText, renderEmailDocument, row } from "@/lib/email/brand";

export type InvoiceEmailMode = "due" | "partial" | "overdue" | "ap" | "pending" | "credit" | "paid";

export type InvoiceEmailInput = {
  /** Parent's first name. */
  greeting: string;
  number: string;
  /** NZ calendar dates, YYYY-MM-DD. */
  issued: string;
  due: string | null;
  weekStart: string;
  /** Net fees for the period (what the family pays for this week), in dollars. */
  net: number;
  /** Payments already applied to this invoice. */
  applied: number;
  /** Family credit on the account that goes towards this invoice (0 if none). */
  credit: number;
  /** The family has told the centre they pay by automatic payment. */
  automaticPayment: boolean;
  /** A card payment is being confirmed. */
  paymentPending: boolean;
  /** Today in NZ, YYYY-MM-DD (decides "overdue"). */
  today: string;
  payee: string;
  /** NZ bank account, any spacing; shown as 00-0000-0000000-000. */
  account: string;
  reference: string;
  phone: string;
  /** Secure Earlydesk page with copy buttons (and the card button when enabled). */
  payUrl: string | null;
  /** True only when card payments are switched on: adds the card button. */
  cardPayments: boolean;
  /** The fee added when paying by card, so the email can say so up front. */
  cardFee?: number;
  /** A note to the family from the invoice, if any. */
  note?: string | null;
  /** Where the three pictures are hosted (no trailing slash). */
  assetBase?: string;
};

export type InvoiceEmailFacts = {
  mode: InvoiceEmailMode;
  period: string;
  amount: string;
  leftToPay: number;
  label: string;
  hint: string;
  canPay: boolean;
};

export const esc = escHtml;
const cents = (n: number) => Math.round(n * 100);
export const money = moneyOf;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function dateNZ(iso: string, style: "long" | "short" = "long"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return "";
  const month = MONTHS[Number(m[2]) - 1];
  return `${Number(m[3])} ${style === "short" ? month.slice(0, 3) : month} ${m[1]}`;
}
function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** "7–11 December 2026" for the Monday of a billing week. */
export function periodOf(weekStart: string): string {
  const end = addDays(weekStart, 4);
  const a = dateNZ(weekStart);
  const b = dateNZ(end);
  if (weekStart.slice(0, 7) === end.slice(0, 7)) return `${a.split(" ")[0]}–${b}`;
  if (weekStart.slice(0, 4) === end.slice(0, 4)) return `${a.slice(0, -5)} – ${b}`;
  return `${a} – ${b}`;
}
export function formatAccount(s: string): string {
  const n = s.replace(/\D/g, "");
  if (n.length < 15 || n.length > 16) return s.trim();
  return [n.slice(0, 2), n.slice(2, 6), n.slice(6, 13), n.slice(13)].join("-");
}

/** Where the invoice stands for the family, and the few words that go with it. */
export function invoiceEmailFacts(d: InvoiceEmailInput): InvoiceEmailFacts {
  const net = cents(d.net);
  const applied = Math.min(net, Math.max(0, cents(d.applied)));
  const owing = net - applied;
  const creditUsed = Math.min(owing, Math.max(0, cents(d.credit)));
  const left = owing - creditUsed;
  const mode: InvoiceEmailMode =
    owing === 0
      ? "paid"
      : d.paymentPending
      ? "pending"
      : creditUsed > 0
      ? "credit"
      : d.automaticPayment
      ? "ap"
      : d.due && d.due < d.today
      ? "overdue"
      : applied > 0
      ? "partial"
      : "due";
  const settled = left === 0;
  const dueText = d.due ? dateNZ(d.due) : "within 7 days";
  const label =
    mode === "paid" ? "Balance remaining" : mode === "pending" ? "Payment pending" : mode === "ap" ? "Automatic payment" : mode === "credit" ? (settled ? "Covered by your credit" : "Left to pay") : mode === "overdue" ? "Overdue" : mode === "partial" ? "Left to pay" : "Amount due";
  const hint = settled ? "No payment needed" : mode === "pending" ? "Please wait for confirmation" : mode === "overdue" ? `Was due ${dueText}` : `Due ${dueText}`;
  return { mode, period: periodOf(d.weekStart), amount: money(left / 100), leftToPay: left / 100, label, hint, canPay: !settled && mode !== "ap" && mode !== "pending" };
}

export type RenderedInvoiceEmail = { subject: string; preheader: string; html: string; text: string; facts: InvoiceEmailFacts };

export function renderWeeklyInvoiceEmail(d: InvoiceEmailInput): RenderedInvoiceEmail {
  const f = invoiceEmailFacts(d);
  const { mode, period, amount, label, hint, canPay } = f;
  const settled = f.leftToPay === 0;
  const name = d.greeting.trim() || "there";
  const dueLong = d.due ? dateNZ(d.due) : "";
  const issued = dateNZ(d.issued, "short");
  const payUrl = canPay && d.payUrl ? d.payUrl : null;
  const card = payUrl && d.cardPayments ? `${payUrl}${payUrl.includes("?") ? "&" : "?"}pay=card` : null;
  // The card fee is paid by the parent: say so before they choose card.
  const cardNote = card ? (d.cardFee && d.cardFee > 0 ? `A ${money(d.cardFee)} card fee applies. You’ll see it and the total before you pay.` : "You’ll see the card fee and total before you pay.") : "";
  const payee = d.payee.trim();
  const bankNo = formatAccount(d.account);
  const phone = d.phone.trim();
  const applied = Math.min(d.net, Math.max(0, d.applied));
  const creditUsed = Math.min(d.net - applied, Math.max(0, d.credit));

  const subject = `Beach Kids Waihi | ${settled ? "Nothing to pay" : mode === "pending" ? "Payment pending" : mode === "overdue" ? "Payment overdue" : "Weekly invoice"} | ${period}`;
  const preheader = settled
    ? "No payment needed. Your PDF invoice is attached."
    : mode === "ap"
    ? "Your automatic payment details and weekly invoice."
    : mode === "pending"
    ? "We’re confirming your payment. Please don’t pay again."
    : mode === "overdue"
    ? `${amount} was due ${dueLong}. ${card ? "Pay by card or bank transfer." : "Bank transfer details inside."}`
    : `${amount} due ${dueLong || "within 7 days"}. ${card ? "Pay by card or bank transfer." : "Bank transfer details inside."}`;
  const detail =
    mode === "credit"
      ? `This week’s fees are ${money(d.net)}. Your account has ${money(d.credit)} in credit, and ${money(creditUsed)} of it goes towards this invoice${applied > 0 ? `, along with ${money(applied)} already paid` : ""}.`
      : applied > 0
      ? `This week’s fees are ${money(d.net)}. We’ve applied ${money(applied)} in payments or credits.`
      : "";
  const note = settled
    ? "Thanks, you’re all sorted for this invoice."
    : mode === "pending"
    ? "We’re checking your payment. Please wait for confirmation before paying again."
    : mode === "ap"
    ? "If your automatic payment covers this invoice, you’re all sorted. If the amount has changed, please check your payment in your banking app."
    : mode === "overdue"
    ? "If you’ve already paid, thank you, and there’s no need to pay again. If you need a bit more time, just get in touch and we’ll sort out a plan."
    : "If you’ve paid in full or your automatic payment covers this invoice, you’re all sorted.";
  const intro = `Your invoice for ${period} is attached.`;
  const family = d.note?.trim() ? d.note.trim() : "";

  const text = plainText([
    `Kia ora ${name},`,
    intro,
    `Invoice ${d.number}\nIssued ${issued}`,
    `${label}   ${amount} NZD\n${hint}`,
    detail,
    family ? `Note: ${family}` : "",
    canPay ? `Bank transfer (no fee)\nAccount name   ${payee}\nAccount number   ${bankNo}\nFamily reference   ${d.reference}${payUrl ? `\nCopy bank details\n${payUrl}` : ""}` : "",
    card ? `Pay by credit or debit card\n${card}\n${cardNote}` : "",
    note,
    `Need a hand? Just reply or text us on ${phone}.`,
    "Ngā mihi nui,\nThe Beach Kids Waihi team",
  ]);

  const body = [
    greeting(name, `Your invoice for <strong>${esc(period)}</strong> is attached.`),
    amountPanel({ label, figure: amount, hint, assetBase: d.assetBase }),
    detail ? row(para(esc(detail), "font-size:15px;line-height:22px;"), "padding:14px 0 0;") : "",
    family ? `<tr><td style="font-size:1px;line-height:14px;height:14px;">&nbsp;</td></tr>${notice(`<strong>Note:</strong> ${esc(family).replace(/\n/g, "<br>")}`, "canvas")}` : "",
    canPay ? bankDetails({ payee, account: bankNo, reference: d.reference, copyUrl: payUrl }) : "",
    card ? button(card, "Pay by credit or debit card", esc(cardNote)) : "",
    closing({ linesHtml: [esc(note)], phone, signoff: "The Beach Kids Waihi team" }),
  ].join("\n");

  const html = renderEmailDocument({ subject, preheader, title: "Weekly invoice", meta: [d.number, `Issued ${issued}`], body, assetBase: d.assetBase });
  return { subject, preheader, html, text, facts: f };
}
