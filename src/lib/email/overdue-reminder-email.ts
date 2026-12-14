// The overdue reminder, in the Earlydesk design (shared pieces in ./brand).
// Sent only when you choose to, from Family accounts, to families whose
// "Overdue reminders" setting is on. Pure: text in, HTML out.
import { amountPanel, bankDetails, button, closing, dataTable, esc, greeting, money, notice, plainText, renderEmailDocument, row, sectionHead } from "@/lib/email/brand";
import { formatAccount, periodOf } from "@/lib/email/weekly-invoice-email";

export type OverdueReminderInput = {
  greeting: string;
  centreName: string;
  /** Today, NZ (YYYY-MM-DD). */
  today: string;
  /** Unpaid invoices past their due date, oldest first: what's still owed on each. */
  overdue: Array<{ number: string; weekStart: string; due: string; owing: number }>;
  /** Everything the family owes, less any credit (includes invoices not yet due). */
  totalOwing: number;
  payee: string;
  account: string;
  reference: string;
  phone: string;
  /** Payment page (bank details and, when card payments are live, the card option). */
  payUrl: string | null;
  cardPayments: boolean;
  automaticPayment: boolean;
  test?: boolean;
  assetBase?: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function dateNZ(iso: string, style: "long" | "short" = "long"): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: style === "long" ? "long" : "short", year: "numeric" }).format(d);
}

export function renderOverdueReminderEmail(d: OverdueReminderInput): { subject: string; preheader: string; html: string; text: string } {
  const name = d.greeting.trim() || "there";
  const overdue = round2(d.overdue.reduce((n, i) => n + i.owing, 0));
  const oldest = d.overdue[0];
  const more = round2(d.totalOwing - overdue);
  const subject = `${d.test ? "[Test] " : ""}${d.centreName} | Payment reminder | ${money(overdue)} overdue`;
  const preheader = `${money(overdue)} of fees is overdue. ${d.payUrl && d.cardPayments ? "Pay by card or bank transfer." : "Bank transfer details inside."}`;
  const hint = d.overdue.length === 1 ? `Was due ${dateNZ(oldest.due)}` : `${d.overdue.length} invoices · the oldest was due ${dateNZ(oldest.due)}`;
  const hintMore = more > 0.005 ? [`Total amount owing ${money(d.totalOwing)}, including ${money(more)} not due yet`] : [];
  const intro = "This is a friendly reminder that some fees on your account are now overdue.";
  const card = d.payUrl && d.cardPayments ? `${d.payUrl}${d.payUrl.includes("?") ? "&" : "?"}pay=card` : null;
  const apLine = d.automaticPayment ? "If your automatic payment has changed or stopped, please check it in your banking app." : "";
  const lines = [
    "If you’ve paid in the last few days, thank you, and please ignore this reminder.",
    apLine,
    "If you need a bit more time, just get in touch and we’ll sort out a plan together.",
  ].filter(Boolean);
  const bankNo = formatAccount(d.account);
  const tableRows = d.overdue.map((i) => [i.number, periodOf(i.weekStart), dateNZ(i.due, "short"), money(i.owing)]);

  const text = plainText([
    `Kia ora ${name},`,
    d.test ? "TEST: this reminder was sent to a test address only." : "",
    intro,
    `Overdue   ${money(overdue)} NZD\n${hint}${hintMore.length ? `\n${hintMore[0]}` : ""}`,
    `Overdue invoices\n${d.overdue.map((i) => `${i.number}   ${periodOf(i.weekStart)}   due ${dateNZ(i.due, "short")}   ${money(i.owing)}`).join("\n")}`,
    `Bank transfer (no fee)\nAccount name   ${d.payee}\nAccount number   ${bankNo}\nReference   ${d.reference}${d.payUrl ? `\nCopy bank details\n${d.payUrl}` : ""}`,
    card ? `Pay by credit or debit card\n${card}\nYou’ll see the card fee and total before you pay.` : "",
    ...lines,
    `Need a hand? Just reply or text us on ${d.phone}.`,
    `Ngā mihi nui,\nThe ${d.centreName} team`,
  ]);

  const body = [
    d.test ? `<tr><td style="font-size:1px;line-height:20px;height:20px;">&nbsp;</td></tr>${notice("<strong>Test.</strong> This reminder was sent to a test address only.")}` : "",
    greeting(name, esc(intro)),
    amountPanel({ label: "Overdue", figure: money(overdue), hint, hintMore, assetBase: d.assetBase }),
    row(`${sectionHead("Overdue invoices")}${dataTable(["Invoice", "Week", "Due", "Still owing"], tableRows, { alignRight: [3] })}`, "padding:20px 0 0;"),
    bankDetails({ payee: d.payee, account: bankNo, reference: d.reference, copyUrl: d.payUrl }),
    card ? button(card, "Pay by credit or debit card", "You’ll see the card fee and total before you pay.") : "",
    closing({ linesHtml: lines.map(esc), phone: d.phone, signoff: `The ${d.centreName} team` }),
  ].join("\n");

  const html = renderEmailDocument({ subject, preheader, title: "Payment reminder", meta: [dateNZ(d.today, "short")], body, assetBase: d.assetBase, centreName: d.centreName });
  return { subject, preheader, html, text };
}
