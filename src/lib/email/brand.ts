// Earlydesk's email design system: the building blocks every family email is
// made from (weekly invoices, payment receipts, statements, and later
// overdue reminders, FamilyBoost quarterly statements and credit notes), so
// they all share one look: DM Sans, charcoal and lilac, rounded panels,
// generous spacing and subtle dividers.
//
// Built for email clients, not browsers: tables and inline styles only, a
// fluid 624px card, and media queries that only make things smaller.
//   • Apple Mail and iOS Mail load DM Sans from earlydesk.nz.
//   • Gmail ignores web fonts and falls back to the system sans-serif
//     (San Francisco, Segoe UI, Roboto or Arial): the layout is unchanged.
//   • Outlook for Windows is told to use Arial, and never sees the
//     rounded-corner or web font rules it can't handle.
// Everything here is pure: text in, HTML out. Nothing is sent or stored.

export const BRAND = {
  charcoal: "#292735",
  lilac: "#A393CB",
  lilacSoft: "#EEE9F5",
  /** Lilac dark enough for text on white and on lilacSoft (WCAG AA). */
  lilacInk: "#62527E",
  canvas: "#FAF9F6",
  muted: "#625F6D",
  line: "#E8E5EB",
  tableHead: "#F6F4F9",
  greenSoft: "#E9F3EC",
  greenInk: "#365A45",
  white: "#FFFFFF",
} as const;

export const FONT_STACK = "'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
const F = `font-family:${FONT_STACK};`;

export const DEFAULT_ASSET_BASE = "https://www.earlydesk.nz/email";
export const assetBaseOf = (base?: string | null) => (base ?? DEFAULT_ASSET_BASE).replace(/\/$/, "");

export const esc = (value: string) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const cents = (n: number) => Math.round(n * 100);
export const money = (n: number) => `${n < 0 ? "-" : ""}$${(Math.abs(cents(n)) / 100).toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const telHref = (phone: string) => `tel:+64${phone.replace(/\D/g, "").replace(/^0/, "")}`;

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

/** A layout table. */
export const tb = (style = "", attrs = "") => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-spacing:0;${style}" ${attrs}>`;
/** One full-width row. */
export const row = (inner: string, css = "", cls = "") => `<tr><td${cls ? ` class="${cls}"` : ""} style="${css}">${inner}</td></tr>`;
/** Body text. `html` is trusted markup: escape anything that came from data. */
export const para = (html: string, css = "") => `<p style="margin:0;${F}font-size:16px;line-height:24px;color:${BRAND.charcoal};${css}">${html}</p>`;
/** Muted small print. */
export const small = (html: string, css = "") => para(html, `font-size:14px;line-height:21px;color:${BRAND.muted};${css}`);
/** A link in lilac. */
export const link = (href: string, text: string, css = "") => `<a href="${esc(href)}" style="color:${BRAND.lilacInk};text-decoration:none;font-weight:bold;${css}">${text}</a>`;
/** The green "No fee" pill. */
export const pill = (text: string, tone: "green" | "lilac" = "green") =>
  `<span class="smallTag" style="background:${tone === "green" ? BRAND.greenSoft : BRAND.lilacSoft};color:${tone === "green" ? BRAND.greenInk : BRAND.lilacInk};padding:4px 10px;font-size:12px;line-height:16px;letter-spacing:0;font-weight:bold;margin-left:6px;border-radius:40px;vertical-align:middle;white-space:nowrap;">${esc(text)}</span>`;
/** Space between sections. */
export const spacer = (h: number) => row("&nbsp;", `font-size:1px;line-height:${h}px;height:${h}px;`);
/** A subtle divider. */
export const divider = (padTop = 0) => row("&nbsp;", `font-size:1px;line-height:1px;height:1px;padding-top:${padTop}px;border-bottom:1px solid ${BRAND.line};`);

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

/** "Kia ora Jamie," and a line under it. With no name it's "Kia ora there,", or just "Kia ora," where `generic` is set. */
export function greeting(name: string, lineHtml: string, o: { generic?: boolean } = {}): string {
  return row(
    `<p class="greet" style="margin:0 0 5px;${F}overflow-wrap:anywhere;font-size:19px;line-height:26px;letter-spacing:-.4px;font-weight:bold;color:${BRAND.charcoal};">Kia ora${name.trim() || !o.generic ? ` ${esc(name.trim() || "there")}` : ""},</p>${para(lineHtml)}`,
    "padding:23px 0 20px;",
    "intro"
  );
}

/** The lilac panel with the coastline: a label, a big figure and a line under it. */
export function amountPanel(o: { label: string; figure: string; currency?: string | null; hint: string; /** Extra lines under the hint, each on its own line. */ hintMore?: string[]; assetBase?: string | null }): string {
  const base = assetBaseOf(o.assetBase);
  const long = o.figure.length > 9;
  return row(
    `${tb(`border-radius:16px;background:${BRAND.lilacSoft};table-layout:fixed;`, `bgcolor="${BRAND.lilacSoft}"`)}<tr>
<td class="sum" valign="middle" style="padding:20px 0 20px 24px;">
<p class="label" style="margin:0;${F}font-weight:bold;font-size:16px;line-height:22px;letter-spacing:-.25px;color:${BRAND.lilacInk};">${esc(o.label)}</p>
<p class="big${long ? " long" : ""}" style="margin:4px 0 6px;${F}font-size:${long ? 36 : 49}px;line-height:56px;letter-spacing:-1.9px;font-weight:bold;color:${BRAND.charcoal};overflow-wrap:anywhere;">${esc(o.figure)}${o.currency === null ? "" : ` <span class="currency" style="font-size:13px;letter-spacing:0;color:${BRAND.lilacInk};line-height:16px;">${esc(o.currency ?? "NZD")}</span>`}</p>
<p class="due" style="margin:0;${F}font-size:16px;letter-spacing:-.2px;line-height:22px;color:${BRAND.charcoal};">${[o.hint, ...(o.hintMore ?? [])].map(esc).join("<br>")}</p></td>
<td width="52%" class="art" align="right" valign="bottom" style="width:52%;padding:0;"><img src="${esc(base)}/coast-lilac.png" width="288" alt="" style="width:100%;max-width:288px;height:auto;display:block;border:0;border-radius:0 16px 16px 0;"></td>
</tr></table>`,
    ""
  );
}

/** Label-on-the-left, value-on-the-right rows with dividers (bank details, receipts). */
export function keyValueRows(rows: Array<{ key: string; value: string; strong?: boolean; copyable?: boolean }>): string {
  return `${tb()}${rows
    .map(
      (r) =>
        `<tr><td class="key" style="${F}font-size:15px;line-height:21px;color:${BRAND.muted};padding:10px 4px 10px 0;border-bottom:1px solid ${BRAND.line};">${esc(r.key)}</td><td class="val" align="right" style="${F}color:${BRAND.charcoal};font-weight:${r.strong === false ? "normal" : "bold"};font-size:16px;letter-spacing:-.2px;line-height:21px;padding:10px 0;border-bottom:1px solid ${BRAND.line};overflow-wrap:anywhere;font-variant-numeric:tabular-nums;${r.copyable ? "user-select:all;-webkit-user-select:all;" : ""}">${esc(r.value)}</td></tr>`
    )
    .join("")}</table>`;
}

/** A section heading, with an optional pill and an optional link on the right. */
export function sectionHead(title: string, o: { pill?: string; linkHref?: string | null; linkText?: string } = {}): string {
  return `${tb()}<tr><td class="banktitle" valign="middle"><h2 class="bkname" style="margin:0;${F}font-size:20px;font-weight:bold;letter-spacing:-.55px;line-height:30px;color:${BRAND.charcoal};">${esc(title)}${o.pill ? ` ${pill(o.pill)}` : ""}</h2></td>${
    o.linkHref ? `<td class="linkcell" align="right" valign="middle"><a class="bankLink" href="${esc(o.linkHref)}" style="${F}color:${BRAND.lilacInk};text-decoration:none;font-weight:bold;font-size:15px;line-height:44px;display:inline-block;">${esc(o.linkText ?? "")}&nbsp; ↗</a></td>` : ""
  }</tr></table>`;
}

/** Bank transfer details: heading with the green "No fee" pill, a link to copy them online, and the rows. */
export function bankDetails(o: { payee: string; account: string; reference: string; copyUrl?: string | null }): string {
  return row(
    `${sectionHead("Bank transfer", { pill: "No fee", linkHref: o.copyUrl ?? null, linkText: "Copy bank details" })}${keyValueRows([
      { key: "Account name", value: o.payee, copyable: true },
      { key: "Account number", value: o.account, copyable: true },
      { key: "Reference", value: o.reference, copyable: true },
    ])}`,
    "padding:18px 0 0;",
    "bankhead"
  );
}

/**
 * The account summary on an invoice: what was owed before, payments since,
 * this invoice, and the total outstanding (in a lilac band, largest). Each
 * row is a label and an amount already formatted ("−$45.00").
 */
export function accountSummaryBlock(rows: Array<{ label: string; amount: string; emphasis?: "subtotal" | "total" }>, caption?: string): string {
  const line = (r: (typeof rows)[number], last: boolean) => {
    if (r.emphasis === "total") {
      return `<tr><td colspan="2" style="padding:10px 0 0;">${tb(`border-radius:12px;background:${BRAND.lilacSoft};`, `bgcolor="${BRAND.lilacSoft}"`)}<tr><td class="sumtotal" style="${F}padding:16px 18px;font-size:17px;line-height:24px;font-weight:bold;color:${BRAND.lilacInk};letter-spacing:-.2px;">${esc(r.label)}</td><td class="sumtotal" align="right" style="${F}padding:16px 18px;font-size:24px;line-height:28px;font-weight:bold;color:${BRAND.charcoal};letter-spacing:-.6px;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums;">${esc(r.amount)}</td></tr></table></td></tr>`;
    }
    const bold = r.emphasis === "subtotal";
    const css = `${F}padding:9px 2px;font-size:15px;line-height:21px;color:${BRAND.charcoal};${bold ? "font-weight:bold;" : ""}${last ? "" : `border-bottom:1px solid ${BRAND.line};`}`;
    return `<tr><td style="${css}">${esc(r.label)}</td><td align="right" style="${css}white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums;">${esc(r.amount)}</td></tr>`;
  };
  const body = rows.map((r, i) => line(r, i === rows.length - 1 || rows[i + 1]?.emphasis === "total")).join("");
  return row(
    `${sectionHead("Account summary")}${tb("margin-top:4px;")}${body}</table>${caption ? para(esc(caption), `font-size:13px;line-height:19px;color:${BRAND.muted};margin:10px 0 0;`) : ""}`,
    "padding:20px 0 0;"
  );
}

/**
 * "This week's fees" when a child on the invoice isn't charged (0160): one row
 * per child with the reason and usual fee under the name, then the week's new fees.
 */
export function weekFeesBlock(rows: Array<{ child: string; label: string; note?: string; amount: string }>, total: { label: string; amount: string }): string {
  const cell = `${F}padding:9px 2px;font-size:15px;line-height:21px;color:${BRAND.charcoal};border-bottom:1px solid ${BRAND.line};`;
  const body = rows
    .map((r) => `<tr><td style="${cell}">${esc(r.child)}<br><span style="font-size:13px;line-height:19px;color:${BRAND.muted};">${esc(r.label)}${r.note ? ` · ${esc(r.note)}` : ""}</span></td><td align="right" valign="top" style="${cell}white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums;">${esc(r.amount)}</td></tr>`)
    .join("");
  const sum = `${F}padding:10px 2px 0;font-size:15px;line-height:21px;font-weight:bold;color:${BRAND.charcoal};`;
  return row(`${sectionHead("This week’s fees")}${tb("margin-top:4px;")}${body}<tr><td style="${sum}">${esc(total.label)}</td><td align="right" style="${sum}white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums;">${esc(total.amount)}</td></tr></table>`, "padding:20px 0 0;");
}

/** The rounded charcoal button, with a short line under it. */
export function button(href: string, label: string, underHtml?: string): string {
  return row(
    `${tb(`border-radius:28px;background:${BRAND.charcoal};`, `bgcolor="${BRAND.charcoal}"`)}<tr><td align="center" height="52" style="height:52px;line-height:52px;border-radius:28px;"><a href="${esc(href)}" class="cta" style="display:block;${F}font-size:17px;line-height:52px;letter-spacing:-.28px;color:#ffffff;font-weight:bold;text-decoration:none;border-radius:28px;">${esc(label)}&nbsp; →</a></td></tr></table>${
      underHtml ? para(underHtml, `text-align:center;font-size:14.5px;line-height:22px;color:${BRAND.muted};margin:10px 0 0;`) : ""
    }`,
    "padding:18px 0 0;"
  );
}

/** A table of figures with a light lilac header row (statements, quarterly statements, credit notes). */
export function dataTable(headers: string[], rows: string[][], o: { alignRight?: number[]; total?: string[] } = {}): string {
  const right = new Set(o.alignRight ?? []);
  const cell = (v: string, i: number, css: string) => `<td${right.has(i) ? ' align="right"' : ""} style="${F}${css}${right.has(i) ? "text-align:right;" : ""}">${esc(v)}</td>`;
  return `${tb(`border-collapse:separate;`)}<tr>${headers
    .map((h, i) => cell(h, i, `background:${BRAND.tableHead};color:${BRAND.lilacInk};font-weight:bold;font-size:13px;line-height:18px;padding:10px 10px;${i === 0 ? "border-radius:8px 0 0 8px;" : i === headers.length - 1 ? "border-radius:0 8px 8px 0;" : ""}`))
    .join("")}</tr>${rows
    .map((r) => `<tr>${r.map((v, i) => cell(v, i, `color:${BRAND.charcoal};font-size:15px;line-height:21px;padding:10px 10px;border-bottom:1px solid ${BRAND.line};font-variant-numeric:tabular-nums;`)).join("")}</tr>`)
    .join("")}${o.total ? `<tr>${o.total.map((v, i) => cell(v, i, `color:${BRAND.charcoal};font-weight:bold;font-size:16px;line-height:22px;padding:12px 10px;`)).join("")}</tr>` : ""}</table>`;
}

/** The friendly close: a line or two, "Need a hand?", and the sign-off. */
export function closing(o: { linesHtml: string[]; phone: string; signoff: string; topDivider?: boolean }): string {
  return `${o.topDivider === false ? "" : spacer(22)}${row(
    [
      ...o.linesHtml.map((l, i) => para(l, `font-size:15.5px;letter-spacing:-.1px;${i ? "margin:13px 0 0;" : ""}`)),
      para(`Need a hand? Just reply or text us on ${link(telHref(o.phone), esc(o.phone), "white-space:nowrap;")}.`, `font-size:15.5px;letter-spacing:-.1px;${o.linesHtml.length ? "margin:13px 0 0;" : ""}`),
      para(`Ngā mihi nui,<br><strong>${esc(o.signoff)}</strong>`, "margin:15px 0 0;font-size:15.5px;line-height:23px;"),
    ].join(""),
    o.topDivider === false ? "padding:22px 0 0;" : `padding:22px 0 0;border-top:1px solid ${BRAND.line};`
  )}`;
}

/** A short highlighted note (a family note on an invoice, or a test notice). */
export function notice(html: string, tone: "lilac" | "canvas" = "lilac"): string {
  return row(para(html, `font-size:15px;line-height:22px;`), `padding:14px 16px;border-radius:12px;background:${tone === "lilac" ? BRAND.lilacSoft : BRAND.canvas};`);
}

// ---------------------------------------------------------------------------
// The whole email
// ---------------------------------------------------------------------------

export type EmailDocument = {
  subject: string;
  /** The inbox preview line. */
  preheader: string;
  /** The heading at the top right, e.g. "Weekly invoice". */
  title: string;
  /** Small text under the heading, e.g. ["BK-INV-0005", "Issued 12 Dec 2026"]. */
  meta: string[];
  /** Rows made with the pieces above (each is a <tr>). */
  body: string;
  assetBase?: string | null;
  /** The logo's alt text. */
  centreName?: string;
  /** Extra rules for this email only. */
  css?: string;
};

const MEDIA = `
@media only screen and (max-width:565px){
.outer{padding:0!important}.pad{padding:0 21px 25px!important}.brand{width:103px!important;height:103px!important}.head{font-size:22px!important;line-height:27px!important}.meta{font-size:13px!important}.issued{display:block!important}.dot{display:none!important}.greet{font-size:18px!important}.sum{padding:16px 0 16px 16px!important}.art{width:37%!important}.big{font-size:38px!important;line-height:46px!important}.long{font-size:27px!important;line-height:36px!important}.label{font-size:14px!important}.due{font-size:14px!important;line-height:20px!important}.key,.val{font-size:14px!important}.bkname{font-size:17px!important}.bankLink{font-size:14px!important}.wrap{border:0!important;border-radius:0!important}.cta{font-size:16px!important}.currency{font-size:11px!important}.intro{padding:20px 0!important}.bankhead{padding-top:16px!important}.smallTag{font-size:11px!important;padding:3px 6px!important;margin-left:4px!important}
}
@media only screen and (max-width:440px){
.key,.val{display:block!important;text-align:left!important;width:auto!important}.key{padding:10px 0 0!important;border:0!important}.val{padding:2px 0 10px!important;font-size:16px!important}.pad{padding-left:17px!important;padding-right:17px!important}.banktitle,.linkcell{display:block!important;width:auto!important;text-align:left!important}.bankLink{line-height:34px!important;text-decoration:underline!important}.bankhead{padding-top:20px!important}.bkname{font-size:19px!important}
}
@media only screen and (max-width:370px){.art{width:30%!important}.big{font-size:33px!important}.long{font-size:24px!important}.head{font-size:20px!important}.currency{display:none!important}}`;

export function renderEmailDocument(d: EmailDocument): string {
  const base = assetBaseOf(d.assetBase);
  const centre = d.centreName ?? "Beach Kids Waihi";
  const meta = d.meta.filter(Boolean);
  return `<!doctype html>
<html lang="en-NZ" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="format-detection" content="telephone=no,date=no,address=no"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(d.subject)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><style>p,h1,h2,td,a,span{font-family:Arial,sans-serif!important}</style><![endif]-->
<!--[if !mso]><!--><style>@font-face{font-family:'DM Sans';font-style:normal;font-weight:400;src:url(${base}/dm-sans-400.woff) format('woff')}@font-face{font-family:'DM Sans';font-style:normal;font-weight:700;src:url(${base}/dm-sans-700.woff) format('woff')}</style><!--<![endif]-->
<style>
body,table,td,a{-ms-text-size-adjust:100%;-webkit-text-size-adjust:100%}table,td{mso-table-lspace:0;mso-table-rspace:0}img{border:0;outline:none;display:block;height:auto}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}${MEDIA}${d.css ?? ""}
</style></head>
<body style="margin:0;padding:0;background:${BRAND.canvas};${F}color:${BRAND.charcoal};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(d.preheader)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>
${tb(`background:${BRAND.canvas};`, `bgcolor="${BRAND.canvas}"`)}<tr><td align="center" class="outer" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="624" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${tb(`max-width:624px;background:#ffffff;table-layout:fixed;border:1px solid ${BRAND.line};border-radius:22px;`, 'class="wrap" bgcolor="#ffffff"')}
<tr><td class="pad" style="padding:0 38px 28px;">
${tb(`border-bottom:1px solid ${BRAND.line};`)}<tr><td valign="middle"><img width="120" height="120" class="brand" alt="${esc(centre)}" src="${esc(base)}/beach-kids.png" style="width:120px;height:120px;display:block;${F}font-size:14px;color:${BRAND.charcoal};"></td>
<td align="right" valign="middle"><h1 class="head" style="margin:0 0 5px;${F}font-size:26px;line-height:32px;letter-spacing:-.9px;font-weight:bold;color:${BRAND.charcoal};">${esc(d.title)}</h1>${
    meta.length ? `<p class="meta" style="margin:0;${F}font-size:14px;line-height:20px;color:${BRAND.muted};">${meta.map((m, i) => (i === 0 ? esc(m) : `<span class="dot"> &nbsp;·&nbsp; </span><span class="issued">${esc(m)}</span>`)).join("")}</p>` : ""
  }</td></tr></table>
${tb()}
${d.body}
</table></td></tr></table>
${tb("max-width:624px;")}<tr><td align="center" style="padding:18px 0 4px;${F}font-size:13px;color:${BRAND.muted};">Sent with&nbsp; <img alt="Earlydesk" width="89" src="${esc(base)}/earlydesk.png" style="width:89px;height:auto;display:inline-block;vertical-align:middle;"></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

/** The plain-text version that goes with every email: paragraphs separated by blank lines. */
export const plainText = (parts: Array<string | null | false | undefined>) => parts.filter(Boolean).join("\n\n");
