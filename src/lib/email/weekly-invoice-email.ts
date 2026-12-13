// The weekly invoice email, following the Beach Kids invoice design kit:
// a fluid 608px table with inline styles (so it holds up in Gmail, Apple
// Mail and Outlook), the Beach Kids logo, the amount panel with the Waihi
// coast illustration, an optional card button, and bank details as live
// text. One renderer for previews, test sends, single, bulk and scheduled
// sends. It has no side effects: it only turns an invoice snapshot into
// a subject, HTML and plain text.
//
// What the family sees adapts to where the invoice stands:
//   due · partial · overdue · ap (automatic payment) · pending · credit · paid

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

export const esc = (value: string) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const cents = (n: number) => Math.round(n * 100);
export const money = (n: number) => `$${(cents(n) / 100).toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
  const dueText = d.due ? dateNZ(d.due, "short") : "within 7 days";
  const label =
    mode === "paid" ? "Balance remaining" : mode === "pending" ? "Payment pending" : mode === "ap" ? "Automatic payment" : mode === "credit" ? (settled ? "Covered by your credit" : "Left to pay") : mode === "overdue" ? "Overdue" : mode === "partial" ? "Left to pay" : "Amount due";
  const hint = settled ? "No payment needed" : mode === "pending" ? "Please wait for confirmation" : mode === "overdue" ? `Was due ${dueText}` : `Due ${dueText}`;
  return { mode, period: periodOf(d.weekStart), amount: money(left / 100), leftToPay: left / 100, label, hint, canPay: !settled && mode !== "ap" && mode !== "pending" };
}

const font = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;";
const serif = "font-family:Georgia,'Times New Roman',serif;";
const navy = "#153849";
const teal = "#006964";
const ink = "#274553";
const muted = "#486170";
const line = "#dce7e6";
const tb = (style = "", more = "") => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-spacing:0;${style}" ${more}>`;
const row = (inner: string, css = "", cl = "") => `<tr><td class="${cl}" style="${css}">${inner}</td></tr>`;
const para = (text: string, sty = "") => `<p style="margin:0;${font}font-size:16px;line-height:24px;color:${ink};${sty}">${text}</p>`;
const accent = `color:${teal};text-decoration:underline;text-underline-offset:3px;font-weight:600;`;
function pair(k: string, v: string, mono = false): string {
  return `<tr><td class="key" style="${font}font-size:15px;line-height:21px;color:${muted};padding:10px 8px 10px 0;border-top:1px solid ${line};">${esc(k)}</td><td class="val" align="right" style="${mono ? "font-family:Consolas,'Courier New',monospace;" : font}color:${navy};font-weight:bold;font-size:16px;line-height:21px;padding:10px 0;border-top:1px solid ${line};overflow-wrap:anywhere;user-select:all;-webkit-user-select:all;">${esc(v)}</td></tr>`;
}

export type RenderedInvoiceEmail = { subject: string; preheader: string; html: string; text: string; facts: InvoiceEmailFacts };

export function renderWeeklyInvoiceEmail(d: InvoiceEmailInput): RenderedInvoiceEmail {
  const f = invoiceEmailFacts(d);
  const { mode, period, amount, label, hint, canPay } = f;
  const settled = f.leftToPay === 0;
  const base = (d.assetBase ?? "https://www.earlydesk.nz/email").replace(/\/$/, "");
  const name = d.greeting.trim() || "there";
  const dueLong = d.due ? dateNZ(d.due) : "";
  const issued = dateNZ(d.issued, "short");
  const payUrl = canPay && d.payUrl ? d.payUrl : null;
  const card = payUrl && d.cardPayments ? `${payUrl}${payUrl.includes("?") ? "&" : "?"}pay=card` : null;
  const cardNote = card && d.cardFee && d.cardFee > 0 ? `Paying by card adds a ${money(d.cardFee)} card payment fee, shown before you pay. Bank transfer has no fee.` : "";
  const payee = d.payee.trim();
  const bankNo = formatAccount(d.account);
  const phone = d.phone.trim();
  const tel = `+64${phone.replace(/\D/g, "").replace(/^0/, "")}`;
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
      : applied > 0 && !settled
      ? `This week’s fees are ${money(d.net)}. We’ve applied ${money(applied)} in payments or credits.`
      : "";
  const note = settled
    ? "Thanks, you’re all sorted for this invoice."
    : mode === "pending"
    ? "We’re confirming your payment. Please don’t pay again while we check it."
    : mode === "ap"
    ? "If your automatic payment covers this amount, you’re all sorted. If it needs adjusting, please check it in your banking app or get in touch."
    : mode === "overdue"
    ? "If you’ve already paid, thank you, and there’s no need to pay again. If you need a bit more time, just get in touch and we’ll sort out a plan."
    : "If you’ve paid in full or your automatic payment covers this amount, there’s no need to pay again.";
  const supportIntro = settled || mode === "pending" ? "If you have any questions, just reply or text us on " : "If something looks off or you need a bit more time to pay, just reply or text us on ";
  const intro = `Here are your fees for ${period}. Your full invoice is attached as a PDF.`;
  const family = d.note?.trim() ? d.note.trim() : "";

  const text = [
    `Kia ora ${name},`,
    intro,
    `Invoice ${d.number}\nIssued ${issued}`,
    detail,
    `${label}   ${amount} NZD\n${hint}`,
    family ? `Note: ${family}` : "",
    card ? `Pay by credit or debit card\n${card}${cardNote ? `\n${cardNote}` : ""}` : "",
    note,
    canPay ? `Bank transfer\nAccount name   ${payee}\nAccount number   ${bankNo}\nYour reference   ${d.reference}${payUrl ? `\nOpen bank details to copy\n${payUrl}` : ""}` : "",
    `${supportIntro}${phone}. We’re happy to help.`,
    "Ngā mihi nui,\nThe Beach Kids Waihi team",
  ]
    .filter(Boolean)
    .join("\n\n");

  const html = `<!doctype html>
<html lang="en-NZ" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="format-detection" content="telephone=no,date=no,address=no"><meta name="x-apple-disable-message-reformatting">
<title>${esc(subject)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
body,table,td,a{-ms-text-size-adjust:100%;-webkit-text-size-adjust:100%}table,td{mso-table-lspace:0;mso-table-rspace:0}img{border:0;outline:none;display:block;height:auto}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
@media only screen and (max-width:540px){
.outer{padding:0!important}.pad{padding-left:21px!important;padding-right:21px!important}.brand{width:108px!important;height:108px!important}.head{font-size:24px!important;line-height:29px!important}.meta{font-size:13px!important}.issued{display:block!important}.dot{display:none!important}.greet{font-size:19px!important}.sum{padding:16px 0 16px 16px!important}.art{width:46%!important}.big{font-size:36px!important;line-height:44px!important}.long{font-size:25px!important;line-height:34px!important}.label{font-size:11px!important;letter-spacing:1px!important}.due{font-size:14px!important;line-height:20px!important}.key,.val{font-size:14px!important}.val{width:59%!important}.bkname{font-size:21px!important}.bankLink{font-size:14px!important}.wrap{border-radius:0!important}.cta{font-size:16px!important}
}
@media only screen and (max-width:385px){.key,.val{display:block!important;text-align:left!important;width:auto!important}.key{padding:9px 0 0!important}.val{padding:2px 0 9px!important;border:0!important;font-size:16px!important}.art{width:42%!important}.sum{padding-left:14px!important}.bkname{font-size:19px!important}.bankLink{font-size:13px!important}.pad{padding-left:16px!important;padding-right:16px!important}.head{font-size:22px!important}}
</style></head>
<body style="margin:0;padding:0;background:#eef4f3;${font}color:${ink};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(preheader)}${"&#847;&zwnj;&nbsp;".repeat(45)}</div>
${tb("background:#eef4f3;")}<tr><td align="center" class="outer" style="padding:24px 10px;">
<!--[if mso]><table role="presentation" width="608" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${tb("max-width:608px;background-color:#ffffff;table-layout:fixed;border-radius:18px;overflow:hidden;", 'class="wrap" bgcolor="#ffffff"')}
${row(`${tb("table-layout:fixed;")}<tr>${["#E57357", "#F4B746", "#6BA889", "#258D93"].map((color) => `<td bgcolor="${color}" width="25%" height="5" style="font-size:1px;line-height:5px;background:${color};">&nbsp;</td>`).join("")}</tr></table>`)}
<tr><td class="pad" style="padding:0 36px 28px;">
${tb()}<tr><td valign="middle" align="left"><img width="132" height="132" class="brand" alt="Beach Kids Waihi" src="${esc(base)}/beach-kids.png" style="width:132px;height:132px;display:block;font-size:14px;color:${navy};"></td>
<td align="right" valign="middle"><h1 class="head" style="margin:0 0 5px;${serif}font-size:31px;line-height:36px;font-weight:normal;color:${navy};">Weekly invoice</h1><p class="meta" style="margin:0;${font}font-size:14px;line-height:20px;color:${muted};">${esc(d.number)}<span class="dot"> &nbsp;·&nbsp; </span><span class="issued">Issued ${esc(issued)}</span></p></td></tr></table>
${tb()}
${row(`<p class="greet" style="margin:0 0 5px;${font}overflow-wrap:anywhere;font-size:20px;line-height:26px;font-weight:bold;color:${navy};">Kia ora ${esc(name)},</p>${para(`Here are your fees for <strong>${esc(period)}</strong>. Your full invoice is attached as a PDF.`)}`, "padding:0 0 19px;")}
<tr><td>
${tb("border-radius:12px;background:#fff5df;overflow:hidden;table-layout:fixed;", 'bgcolor="#fff5df"')}<tr>
<td class="sum" valign="middle" style="padding:20px 0 20px 24px;">
<p class="label" style="margin:0;${font}font-weight:bold;font-size:12px;line-height:18px;letter-spacing:1.55px;text-transform:uppercase;color:#795337;">${esc(label)}</p>
<p class="big ${amount.length > 8 ? "long" : ""}" style="margin:3px 0 4px;${font}font-size:${amount.length > 8 ? 35 : 47}px;line-height:52px;letter-spacing:-1.6px;font-weight:bold;color:${navy};">${amount}</p>
<p class="due" style="margin:0;${font}font-size:16px;line-height:22px;color:${navy};">${esc(hint)}</p></td>
<td width="51%" class="art" align="right" valign="bottom" style="width:51%;padding:0;"><img src="${esc(base)}/waihi.png" width="274" alt="" style="width:100%;max-width:280px;height:auto;display:block;border:0;"></td>
</tr></table></td></tr>
${detail ? row(para(esc(detail), "font-size:15px;line-height:22px;"), "padding:14px 0 0;") : ""}
${family ? row(para(`<strong>Note:</strong> ${esc(family).replace(/\n/g, "<br>")}`, "font-size:15px;line-height:22px;"), "padding:14px 0 0;") : ""}
${card ? row(`${tb(`border-radius:9px;background:${teal};`, `bgcolor="${teal}"`)}<tr><td align="center" height="52" style="height:52px;line-height:52px;"><a href="${esc(card)}" class="cta" style="display:block;${font}font-size:17px;line-height:52px;color:#ffffff;font-weight:bold;text-decoration:none;border-radius:9px;">Pay by credit or debit card</a></td></tr></table>${cardNote ? para(esc(cardNote), `margin:8px 0 0;font-size:13px;line-height:19px;color:${muted};`) : ""}`, "padding:14px 0 0;") : ""}
${row(para(esc(note), `font-size:15px;line-height:22px;color:${muted};`), "padding:13px 0 0;")}
${
  canPay
    ? row(
        `${tb()}<tr><td valign="middle"><h2 class="bkname" style="margin:0;${serif}font-size:24px;font-weight:normal;line-height:30px;color:${navy};">Bank transfer</h2></td>${payUrl ? `<td align="right" valign="middle"><a class="bankLink" href="${esc(payUrl)}" style="${font}${accent}font-size:15px;line-height:42px;display:inline-block;">Copy details online&nbsp;↗</a></td>` : ""}</tr></table>${tb()}${pair("Account name", payee)}${pair("Account number", bankNo, true)}${pair("Your reference", d.reference, true)}</table>`,
        "padding:15px 0 8px;"
      )
    : ""
}
${row(`${para(`${supportIntro}<a href="tel:${esc(tel)}" style="${accent}white-space:nowrap;">${esc(phone)}</a>. We’re happy to help.`, "font-size:15px;line-height:22px;")}${para("Ngā mihi nui,<br><strong>The Beach Kids Waihi team</strong>", "margin:14px 0 0;font-size:15px;line-height:22px;")}`, `padding:18px 0 0;border-top:1px solid ${line};`)}
</table>
</td></tr></table>
${tb("max-width:608px;")}<tr><td align="center" style="padding:18px 0 4px;${font}font-size:13px;color:#506971;">Sent with&nbsp; <img alt="Earlydesk" width="80" src="${esc(base)}/earlydesk.png" style="width:80px;height:auto;display:inline-block;vertical-align:middle;"></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return { subject, preheader, html, text, facts: f };
}
