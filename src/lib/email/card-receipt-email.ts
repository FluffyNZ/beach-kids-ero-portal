// The "we've received your card payment" email. Same look as the weekly
// invoice email. Sent once, after Stripe has confirmed the payment: to the
// family for a real payment, and only to the admin who ran it for a test.
import { esc, money } from "@/lib/email/weekly-invoice-email";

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
  phone: string;
  test: boolean;
  assetBase?: string;
};

const font = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;";
const serif = "font-family:Georgia,'Times New Roman',serif;";
const navy = "#153849";
const teal = "#006964";
const ink = "#274553";
const muted = "#486170";
const line = "#dce7e6";
const tb = (style = "", more = "") => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-spacing:0;${style}" ${more}>`;
const para = (text: string, sty = "") => `<p style="margin:0;${font}font-size:16px;line-height:24px;color:${ink};${sty}">${text}</p>`;
const pair = (k: string, v: string, strong = false) =>
  `<tr><td style="${font}font-size:15px;line-height:21px;color:${muted};padding:10px 8px 10px 0;border-top:1px solid ${line};">${esc(k)}</td><td align="right" style="${font}color:${navy};font-weight:${strong ? "bold" : "normal"};font-size:15px;line-height:21px;padding:10px 0;border-top:1px solid ${line};">${esc(v)}</td></tr>`;

function nzDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", day: "numeric", month: "long", year: "numeric" }).format(d);
}

export function renderCardReceiptEmail(d: CardReceiptInput): { subject: string; preheader: string; html: string; text: string } {
  const base = (d.assetBase ?? "https://www.earlydesk.nz/email").replace(/\/$/, "");
  const name = d.greeting.trim() || "there";
  const paidOn = nzDateTime(d.paidAt);
  const subject = `${d.test ? "[Test] " : ""}${d.centreName} | Payment received | ${d.period}`;
  const preheader = `Thank you. We’ve received ${money(d.total)} by card for invoice ${d.invoiceNumber}.`;
  const after =
    d.test
      ? "This was a test payment made with Stripe’s test keys. No money moved, and nothing was recorded against this invoice or the family’s account."
      : d.toCredit > 0
      ? `This invoice had already been paid, so ${money(d.toCredit)} has been kept as credit on your account. We’ll be in touch about it.`
      : d.leftOnInvoice && d.leftOnInvoice > 0
      ? `${money(d.leftOnInvoice)} is still to pay on this invoice.`
      : "This invoice is now paid in full. There’s nothing more to pay.";
  const tel = `+64${d.phone.replace(/\D/g, "").replace(/^0/, "")}`;
  const rows = [
    pair("Invoice", `${d.invoiceNumber} · ${d.period}`),
    pair("Paid towards your invoice", money(d.amount)),
    ...(d.fee > 0 ? [pair("Card payment fee", money(d.fee))] : []),
    pair("Charged to your card", money(d.total), true),
    ...(d.card ? [pair("Card", d.card)] : []),
    ...(paidOn ? [pair("Date", paidOn)] : []),
  ].join("");

  const text = [
    `Kia ora ${name},`,
    d.test ? "TEST PAYMENT: no money moved." : "",
    `Thank you. We’ve received your card payment for invoice ${d.invoiceNumber} (${d.period}).`,
    [`Paid towards your invoice   ${money(d.amount)}`, d.fee > 0 ? `Card payment fee   ${money(d.fee)}` : "", `Charged to your card   ${money(d.total)}`, d.card ? `Card   ${d.card}` : "", paidOn ? `Date   ${paidOn}` : ""].filter(Boolean).join("\n"),
    after,
    d.fee > 0 ? "The card payment fee is charged by the card payment provider and isn’t a childcare fee." : "",
    `Questions? Reply to this email or text us on ${d.phone}.`,
    `Ngā mihi nui,\nThe ${d.centreName} team`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const html = `<!doctype html>
<html lang="en-NZ"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="format-detection" content="telephone=no,date=no,address=no"><meta name="x-apple-disable-message-reformatting">
<title>${esc(subject)}</title>
<style>
body,table,td,a{-ms-text-size-adjust:100%;-webkit-text-size-adjust:100%}table,td{mso-table-lspace:0;mso-table-rspace:0}img{border:0;outline:none;display:block;height:auto}
@media only screen and (max-width:540px){.outer{padding:0!important}.pad{padding-left:21px!important;padding-right:21px!important}.brand{width:108px!important;height:108px!important}.head{font-size:24px!important;line-height:29px!important}.wrap{border-radius:0!important}}
</style></head>
<body style="margin:0;padding:0;background:#eef4f3;${font}color:${ink};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(preheader)}</div>
${tb("background:#eef4f3;")}<tr><td align="center" class="outer" style="padding:24px 10px;">
${tb("max-width:608px;background-color:#ffffff;table-layout:fixed;border-radius:18px;overflow:hidden;", 'class="wrap" bgcolor="#ffffff"')}
<tr><td>${tb("table-layout:fixed;")}<tr>${["#E57357", "#F4B746", "#6BA889", "#258D93"].map((c) => `<td bgcolor="${c}" width="25%" height="5" style="font-size:1px;line-height:5px;background:${c};">&nbsp;</td>`).join("")}</tr></table></td></tr>
<tr><td class="pad" style="padding:0 36px 28px;">
${tb()}<tr><td valign="middle" align="left"><img width="132" height="132" class="brand" alt="${esc(d.centreName)}" src="${esc(base)}/beach-kids.png" style="width:132px;height:132px;display:block;font-size:14px;color:${navy};"></td>
<td align="right" valign="middle"><h1 class="head" style="margin:0 0 5px;${serif}font-size:31px;line-height:36px;font-weight:normal;color:${navy};">Payment received</h1><p style="margin:0;${font}font-size:14px;line-height:20px;color:${muted};">${esc(d.invoiceNumber)}</p></td></tr></table>
${d.test ? `<p style="margin:0 0 14px;padding:10px 14px;border-radius:9px;background:#fff5df;${font}font-size:15px;line-height:21px;color:${navy};"><strong>Test payment.</strong> No money moved.</p>` : ""}
<p style="margin:0 0 5px;${font}font-size:20px;line-height:26px;font-weight:bold;color:${navy};">Kia ora ${esc(name)},</p>
${para(`Thank you. We’ve received your card payment for <strong>${esc(d.period)}</strong>.`)}
<div style="height:16px;line-height:16px;font-size:1px;">&nbsp;</div>
${tb()}${rows}<tr><td colspan="2" style="border-top:1px solid ${line};font-size:1px;line-height:1px;">&nbsp;</td></tr></table>
${para(esc(after), "margin:14px 0 0;font-size:15px;line-height:22px;")}
${d.fee > 0 ? para("The card payment fee is charged by the card payment provider and isn’t a childcare fee.", `margin:10px 0 0;font-size:14px;line-height:20px;color:${muted};`) : ""}
${para(`Questions? Reply to this email or text us on <a href="tel:${esc(tel)}" style="color:${teal};text-decoration:underline;font-weight:600;white-space:nowrap;">${esc(d.phone)}</a>.`, `margin:18px 0 0;padding-top:16px;border-top:1px solid ${line};font-size:15px;line-height:22px;`)}
${para(`Ngā mihi nui,<br><strong>The ${esc(d.centreName)} team</strong>`, "margin:14px 0 0;font-size:15px;line-height:22px;")}
</td></tr></table>
${tb("max-width:608px;")}<tr><td align="center" style="padding:18px 0 4px;${font}font-size:13px;color:#506971;">Sent with&nbsp; <img alt="Earlydesk" width="80" src="${esc(base)}/earlydesk.png" style="width:80px;height:auto;display:inline-block;vertical-align:middle;"></td></tr></table>
</td></tr></table></body></html>`;
  return { subject, preheader, html, text };
}
