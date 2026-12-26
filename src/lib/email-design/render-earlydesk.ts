// The Earlydesk look for design emails: the same frame as invoices and
// statements (DM Sans, charcoal and lilac, a rounded white card on warm
// white, "Sent with Earlydesk" underneath), filled with the sections
// someone built in the editor. Pure and client-safe: the on-screen Preview,
// the test email and the real email all come from here.
//
// Email-app notes:
//   • Banner artwork is a background image with live text on top, so the
//     words stay sharp, editable and readable when images are blocked (the
//     lilac background colour shows instead). Outlook for Windows gets the
//     artwork through VML.
//   • Media queries only make things smaller or stack them. Apps that
//     ignore them (some Gmail accounts) get the desktop layout, scaled.

import { BUILTIN_ART, FONTS, SAMPLE_WHEN, handbookHref, type Block, type Design, type Photo, type TextPanel, type TextStyle, type WelcomeFill } from "@/lib/email-design/model";
import { FIRST_VISIT_KIND } from "@/lib/email-design/first-visit";
import { escapeHtml, sanitizeRichHtml } from "@/lib/email-design/sanitize";

const C = { charcoal: "#292735", lilacInk: "#62527E", canvas: "#FAF9F6", muted: "#625F6D", line: "#E8E5EB" };
const FONT = "'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
const F = `font-family:${FONT};`;
/** Inside the card: 624 − 2 (border) − 76 (padding). */
export const CONTENT_WIDTH = 546;
const GAP = 8;

const fontStack = (key: string) => (key === "dm_sans" ? FONT : FONTS.find((f) => f.key === key)?.stack ?? FONT);

/** Welcome emails: deep green ink for the banner, headings' links and panels. */
export const WELCOME_INK = "#1d4a44";
const W = { ink: WELCOME_INK, mint: "#e3f1e8", mintDeep: "#cfe5d7", mintText: "#2c6152", label: "#5a756c", cream: "#faf6ee", apricot: "#fdf0dc", apricotInk: "#8a4a10", allergy: "#fdeee3", allergyEdge: "#e8825a", allergyInk: "#8a3312", soft: "#f5f3ee", tick: "#2f7d5b", cardLine: "#dfe6e1" };

function styleText(html: string, link: string = C.lilacInk): string {
  return html
    .replace(/<p>/g, '<p style="margin:0 0 12px 0;">')
    .replace(/<ul>/g, '<ul style="margin:0 0 12px 0;padding-left:24px;">')
    .replace(/<ol>/g, '<ol style="margin:0 0 12px 0;padding-left:24px;">')
    .replace(/<li>/g, '<li style="margin:0 0 6px 0;">')
    .replace(/<a href="/g, `<a style="color:${link};text-decoration:underline;font-weight:bold;" target="_blank" href="`);
}

/** Bullet points as green ticks: table rows, so they line up in every email app. */
function tickList(html: string, css: string): string {
  return html.replace(/<ul>([\s\S]*?)<\/ul>/g, (_m, items: string) => {
    const rows = Array.from(items.matchAll(/<li>([\s\S]*?)<\/li>/g))
      .map((m) => `<tr><td width="26" valign="top" style="width:26px;${css}color:${W.tick};font-weight:bold;padding:0 0 8px;">&#10003;</td><td valign="top" style="${css}padding:0 0 8px;">${m[1]}</td></tr>`)
      .join("");
    return rows ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-spacing:0;margin:0 0 6px;" data-ticks>${rows}</table>` : "";
  });
}

const textCss = (s: TextStyle, lh: number) => `font-family:${fontStack(s.font)};font-size:${s.size}px;line-height:${lh}px;color:${s.color};text-align:${s.align};`;
const row = (inner: string, css: string, cls = "") => `<tr><td${cls ? ` class="${cls}"` : ""} style="${css}">${inner}</td></tr>`;
const tb = (style = "", attrs = "") => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-spacing:0;${style}"${attrs ? ` ${attrs}` : ""}>`;

/** Visible characters in a bit of filled-in HTML (for sizing the title). */
export function visibleLength(html: string): number {
  return Array.from(
    html
      .replace(/<[^>]*>/g, "")
      .replace(/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/gi, "x")
      .trim()
  ).length;
}

/** The banner title steps down for long names so it stays on one or two
 * lines beside the artwork. Sizes for [desktop, phone]. */
export function bannerTitleSize(length: number): { step: 1 | 2 | 3 | 4; desktop: number; phone: number } {
  if (length <= 9) return { step: 1, desktop: 46, phone: 32 };
  if (length <= 13) return { step: 2, desktop: 40, phone: 28 };
  if (length <= 18) return { step: 3, desktop: 34, phone: 24 };
  return { step: 4, desktop: 28, phone: 21 };
}

export function artUrl(art: NonNullable<Extract<Block, { type: "banner" }>["art"]>, assetBase: string): string {
  return art.builtin ? `${assetBase}/${BUILTIN_ART[art.builtin].file}` : art.src;
}

/** The welcome banner's title: one line beside the birds for two short
 * names, wrapping (never over the artwork) for three or long ones. */
export function welcomeTitleSize(length: number): { step: 1 | 2 | 3 | 4; desktop: number } {
  if (length <= 10) return { step: 1, desktop: 38 };
  if (length <= 14) return { step: 2, desktop: 32 };
  if (length <= 19) return { step: 3, desktop: 27 };
  return { step: 4, desktop: 23 };
}

/** Welcome banner: two live lines over the pale left of the artwork. On
 * phones the words sit on the cream background with the birds underneath,
 * so long names can't cover them. Images blocked: cream and dark text. */
function welcomeBannerRow(b: Extract<Block, { type: "banner" }>, kicker: string, title: string, assetBase: string): string {
  const art = escapeHtml(`${assetBase}/${BUILTIN_ART.welcome.file}`);
  const phone = BUILTIN_ART.welcome.phone;
  const size = welcomeTitleSize(visibleLength(title));
  const text = `${kicker ? `<p class="ed-wb-k" style="margin:0 0 4px;${F}font-size:19px;line-height:25px;letter-spacing:-.2px;font-weight:bold;color:${W.ink};">${kicker}</p>` : ""}${
    title ? `<h1 class="ed-title ed-t${size.step}" style="margin:0;${F}font-size:${size.desktop}px;line-height:${Math.round(size.desktop * 1.15)}px;letter-spacing:-.8px;font-weight:bold;color:${W.ink};overflow-wrap:break-word;">${title}</h1>` : ""
  }`;
  const inner = `${tb()}<tr><td class="ed-bn-txt" width="54%" valign="middle" style="width:54%;padding:22px 0 34px 28px;">${text}</td><td class="ed-bn-sp" width="46%" style="width:46%;font-size:1px;line-height:1px;">&nbsp;</td></tr></table>`;
  const vmlOpen = `<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:${CONTENT_WIDTH}px;height:160px;"><v:fill type="frame" src="${art}" color="${b.tint}" /><v:textbox inset="0,0,0,0"><![endif]-->`;
  const vmlClose = `<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->`;
  return row(
    `${tb(`background-color:${b.tint};background-image:url('${art}');background-repeat:no-repeat;background-position:right center;background-size:cover;border-radius:16px;`, `bgcolor="${b.tint}" background="${art}" class="ed-bn ed-wb" data-banner data-welcome-banner`)}<tr><td valign="middle" height="160" class="ed-bn-cell" style="height:160px;">${vmlOpen}${inner}${vmlClose}</td></tr>` +
      // Phones only (shown by the media query); Outlook for Windows never sees it.
      `<!--[if !mso]><!--><tr><td class="ed-wb-art" style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:0;line-height:0;"><img src="${escapeHtml(`${assetBase}/${phone.file}`)}" width="${Math.round(phone.width / 2)}" alt="" style="display:block;width:100%;height:auto;border:0;border-radius:0 0 16px 16px;mso-hide:all;"></td></tr><!--<![endif]--></table>`,
    "padding:12px 0 10px;"
  );
}

/** First visit invitation: the title as two live lines over the clear left
 * of the sandpit picture. The banner keeps the picture's shape on phones, so
 * the words never reach the artwork. Images blocked: cream and dark words. */
const VISIT_BANNER = 182;
function visitBannerRow(b: Extract<Block, { type: "banner" }>, kicker: string, title: string, assetBase: string): string {
  const art = escapeHtml(`${assetBase}/${BUILTIN_ART.firstVisit.file}`);
  // Two short lines by design; a longer title steps down so it still stays off the picture.
  const longest = Math.max(...title.split(/<br>/).map(visibleLength));
  const long = longest > 13;
  const size = long ? 26 : 35;
  const text = `${kicker ? `<p class="ed-fv-k" style="margin:0 0 4px;${F}font-size:17px;line-height:22px;font-weight:bold;color:${W.ink};">${kicker}</p>` : ""}${
    title ? `<h1 class="ed-fv-t${long ? " ed-fv-tl" : ""}" style="margin:0;${F}font-size:${size}px;line-height:${size + 3}px;letter-spacing:-1px;font-weight:bold;color:${W.ink};overflow-wrap:break-word;">${title}</h1>` : ""
  }`;
  const inner = `${tb()}<tr><td class="ed-fv-txt" width="48%" valign="middle" align="left" style="width:48%;text-align:left;padding:0 0 0 26px;">${text}</td><td width="52%" style="width:52%;font-size:1px;line-height:1px;">&nbsp;</td></tr></table>`;
  const vmlOpen = `<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:${CONTENT_WIDTH}px;height:${VISIT_BANNER}px;v-text-anchor:middle;"><v:fill type="frame" src="${art}" color="${b.tint}" /><v:textbox inset="0,0,0,0"><![endif]-->`;
  const vmlClose = `<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->`;
  return row(
    `${tb(`background-color:${b.tint};background-image:url('${art}');background-repeat:no-repeat;background-position:50% 54%;background-size:cover;border-radius:15px;`, `bgcolor="${b.tint}" background="${art}" data-banner data-visit-banner`)}<tr><td valign="middle" height="${VISIT_BANNER}" class="ed-fv-hero" style="height:${VISIT_BANNER}px;">${vmlOpen}${inner}${vmlClose}</td></tr></table>`,
    "padding:12px 0 6px;"
  );
}

/** Christmas & New Year: "Merry Christmas" large, and what follows the line
 * break smaller and green, over the clear left of the picture. The banner
 * keeps the picture's shape on phones. Images blocked: cream and dark words. */
function christmasBannerRow(b: Extract<Block, { type: "banner" }>, kicker: string, title: string, assetBase: string): string {
  const art = escapeHtml(`${assetBase}/${BUILTIN_ART.christmas.file}`);
  const at = title.search(/<br>/);
  const first = at < 0 ? title : title.slice(0, at);
  const rest = at < 0 ? "" : title.slice(at + 4);
  // Other words can be longer than these: they step down so they stay off the birds.
  const long = visibleLength(first) > 17 || Math.max(0, ...rest.split(/<br>/).map(visibleLength)) > 24;
  const cls = long ? " ed-xm-l" : "";
  const text = `${kicker ? `<p class="ed-xm-s${cls}" style="margin:0 0 3px;${F}font-size:${long ? 17 : 20}px;line-height:${long ? 22 : 26}px;letter-spacing:-.5px;font-weight:bold;color:${W.ink};">${kicker}</p>` : ""}${
    title
      ? `<h1 class="ed-xm-t${cls}" style="margin:0;${F}font-size:${long ? 24 : 31}px;line-height:${long ? 28 : 36}px;letter-spacing:-1.1px;font-weight:bold;color:${C.charcoal};overflow-wrap:break-word;">${first}${rest ? `<br><span class="ed-xm-s${cls}" style="font-size:${long ? 17 : 22}px;line-height:${long ? 23 : 29}px;letter-spacing:-.6px;color:${W.ink};">${rest}</span>` : ""}</h1>`
      : ""
  }`;
  const inner = `${tb()}<tr><td class="ed-xm-txt" width="53%" valign="middle" align="left" style="width:53%;text-align:left;padding:0 0 0 25px;">${text}</td><td width="47%" style="width:47%;font-size:1px;line-height:1px;">&nbsp;</td></tr></table>`;
  const vmlOpen = `<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:${CONTENT_WIDTH}px;height:182px;v-text-anchor:middle;"><v:fill type="frame" src="${art}" color="${b.tint}" /><v:textbox inset="0,0,0,0"><![endif]-->`;
  const vmlClose = `<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->`;
  return row(
    `${tb(`background-color:${b.tint};background-image:url('${art}');background-repeat:no-repeat;background-position:100% 50%;background-size:cover;border-radius:16px;`, `bgcolor="${b.tint}" background="${art}" class="ed-xm" data-banner data-christmas-banner`)}<tr><td valign="middle" height="182" class="ed-xm-hero" style="height:182px;">${vmlOpen}${inner}${vmlClose}</td></tr></table>`,
    "padding:0 0 4px;"
  );
}

export function bannerRow(b: Extract<Block, { type: "banner" }>, assetBase: string): string {
  const kicker = sanitizeRichHtml(b.kicker, { inlineOnly: true });
  const title = sanitizeRichHtml(b.title, { inlineOnly: true });
  if (!kicker && !title && !b.art) return "";
  if (b.art?.builtin === "welcome") return welcomeBannerRow(b, kicker, title, assetBase);
  if (b.art?.builtin === "firstVisit") return visitBannerRow(b, kicker, title, assetBase);
  if (b.art?.builtin === "christmas") return christmasBannerRow(b, kicker, title, assetBase);
  const art = b.art ? escapeHtml(artUrl(b.art, assetBase)) : null;
  const size = bannerTitleSize(visibleLength(title));
  const kickSmall = visibleLength(kicker) > 26;
  const sunrise = b.art?.builtin === "sunrise";
  const kickStyle = sunrise
    ? "font-size:12px;line-height:17px;letter-spacing:1px;text-transform:uppercase;font-weight:bold;color:#163f49;"
    : `font-size:${kickSmall ? 18 : 21}px;line-height:${kickSmall ? 24 : 28}px;letter-spacing:-.3px;font-weight:bold;color:${C.lilacInk};`;
  const text = `${kicker ? `<p class="${sunrise ? "ed-sunrise" : kickSmall ? "ed-kick ed-kick-s" : "ed-kick"}" style="margin:0 0 4px;${F}${kickStyle}">${kicker}</p>` : ""}${
    title
      ? `<h1 class="ed-title ed-t${size.step}" style="margin:0;${F}font-size:${size.desktop}px;line-height:${Math.round(size.desktop * 1.12)}px;letter-spacing:-1.2px;font-weight:bold;color:${C.charcoal};overflow-wrap:anywhere;word-break:break-word;">${title}</h1>`
      : ""
  }`;
  const inner = art
    ? `${tb()}<tr><td class="ed-bn-txt" width="58%" valign="middle" style="width:58%;padding:26px 0 26px 28px;">${text}</td><td class="ed-bn-sp" width="42%" style="width:42%;font-size:1px;line-height:1px;">&nbsp;</td></tr></table>`
    : `${tb()}<tr><td class="ed-bn-txt ed-bn-full" valign="middle" style="padding:26px 28px;">${text}</td></tr></table>`;
  const bg = art
    ? `background-color:${b.tint};background-image:url('${art}');background-repeat:no-repeat;background-position:right center;background-size:cover;`
    : `background-color:${b.tint};`;
  const vml = (open: boolean) =>
    art
      ? open
        ? `<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:${CONTENT_WIDTH}px;height:160px;"><v:fill type="frame" src="${art}" color="${b.tint}" /><v:textbox inset="0,0,0,0"><![endif]-->`
        : `<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->`
      : "";
  return row(
    `${tb(`${bg}border-radius:16px;`, `bgcolor="${b.tint}"${art ? ` background="${art}"` : ""} class="ed-bn" data-banner`)}<tr><td valign="middle" height="160" class="ed-bn-cell" style="height:160px;">${vml(true)}${inner}${vml(false)}</td></tr></table>`,
    "padding:12px 0 10px;"
  );
}

/** A number from 0 to 100 in a filled-in percent field (else no bar). */
export function percentOf(v: string): number | null {
  const n = Number(String(v).trim().replace(/%$/, ""));
  return String(v).trim() !== "" && Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
}

/** The pay parity summary: lilac panel, title left and figure right (stacked
 * on phones), a progress bar made of table cells (so it shows with images
 * blocked), and a note. All live text. */
export function progressRow(b: Extract<Block, { type: "progress" }>): string {
  const t = escapeHtml(b.title.trim());
  const v = escapeHtml(b.value.trim());
  const n = escapeHtml(b.note.trim());
  const rows = (b.rows ?? []).filter((r) => r.label.trim() || r.value.trim());
  if (rows.length) {
    // Label on the left, value on the right: previous step, new step, date.
    const lines = rows
      .map(
        (r, i) =>
          `<tr><td class="ed-pp-l" valign="top" style="${F}font-size:16px;line-height:22px;color:${C.muted};padding:${i ? 12 : 0}px 12px 0 0;">${escapeHtml(r.label.trim())}</td><td class="ed-pp-r" valign="top" align="right" style="${F}font-size:16px;line-height:22px;font-weight:bold;color:${C.charcoal};text-align:right;padding:${i ? 12 : 0}px 0 0;">${escapeHtml(r.value.trim())}</td></tr>`
      )
      .join("");
    return row(`${tb("background:#F3F0F8;border-radius:16px;", 'bgcolor="#F3F0F8" class="ed-pp" data-progress')}<tr><td style="padding:20px 24px;">${tb()}${lines}</table>${n ? `<p style="margin:12px 0 0;${F}font-size:14px;line-height:20px;color:${C.muted};">${n}</p>` : ""}</td></tr></table>`, "padding:14px 0 10px;");
  }
  if (!t && !v && !n) return "";
  const pct = percentOf(b.percent);
  const done = pct === null ? 0 : Math.round(pct);
  const bar =
    pct === null
      ? ""
      : `${tb("margin:14px 0 0;border-radius:6px;background:#E3DDEC;", 'bgcolor="#E3DDEC" data-progress-bar')}<tr>${
          done > 0 ? `<td width="${done}%" height="8" bgcolor="#8B78B5" style="width:${done}%;height:8px;font-size:1px;line-height:8px;background:#8B78B5;border-radius:6px;">&nbsp;</td>` : ""
        }${done < 100 ? `<td width="${100 - done}%" height="8" style="width:${100 - done}%;height:8px;font-size:1px;line-height:8px;">&nbsp;</td>` : ""}</tr></table>`;
  const head = `${tb()}<tr><td class="ed-pp-l" valign="top" style="${F}font-size:18px;line-height:24px;font-weight:bold;color:${C.charcoal};padding:0 12px 0 0;">${t}</td>${
    v ? `<td class="ed-pp-r" valign="top" align="right" style="${F}font-size:17px;line-height:24px;font-weight:bold;color:${C.lilacInk};text-align:right;white-space:nowrap;">${v}</td>` : ""
  }</tr></table>`;
  const note = n ? `<p style="margin:${pct === null ? 8 : 12}px 0 0;${F}font-size:14px;line-height:20px;color:${C.muted};">${n}</p>` : "";
  return row(`${tb("background:#F3F0F8;border-radius:16px;", 'bgcolor="#F3F0F8" class="ed-pp" data-progress')}<tr><td style="padding:20px 24px;">${head}${bar}${note}</td></tr></table>`, "padding:14px 0 10px;");
}

/** Rows with something in them (an empty one is left out). */
export const hoursRows = (b: Extract<Block, { type: "hours" }>) => b.rows.filter((r) => r.when.trim() || r.hours.trim());

/** Opening hours: dates on the left, hours on the right, a fine line between
 * rows, and when the usual hours are back. A real table of live text, so it
 * reads the same with pictures blocked; on a very narrow phone the hours sit
 * under their dates. */
export function hoursRow(b: Extract<Block, { type: "hours" }>): string {
  const rows = hoursRows(b);
  const title = b.title.trim();
  const note = b.note.trim();
  const bold = b.noteBold.trim();
  if (!title && !rows.length && !note && !bold) return "";
  const edge = "border-top:1px solid #ded8e8;";
  const cell = `${F}font-size:15.5px;line-height:22px;`;
  const lines = rows
    .map(
      (r, i) =>
        `<tr><th scope="row" class="ed-hr-w" align="left" valign="top" style="${cell}color:${C.charcoal};text-align:left;font-weight:normal;padding:10px 7px 10px 0;${i ? edge : ""}">${escapeHtml(r.when.trim())}</th><td class="ed-hr-h" align="right" valign="top" style="${cell}color:${r.closed ? C.lilacInk : C.charcoal};text-align:right;font-weight:bold;padding:10px 0;${i ? edge : ""}">${escapeHtml(r.hours.trim())}</td></tr>`
    )
    .join("");
  // "8am on Monday 11 January 2027.": the date stays in one piece where it can.
  const cut = bold.lastIndexOf(" on ");
  const boldHtml = cut < 0 ? escapeHtml(bold) : `${escapeHtml(bold.slice(0, cut + 4))}<span style="display:inline-block;">${escapeHtml(bold.slice(cut + 4))}</span>`;
  const after = note || bold ? `<p class="ed-hr-n" style="margin:0;padding:13px 0 0;${rows.length ? edge : ""}${cell}color:${C.charcoal};">${escapeHtml(note)}${note && bold ? " " : ""}${bold ? `<strong>${boldHtml}</strong>` : ""}</p>` : "";
  const table = rows.length ? `<table class="ed-hr" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-spacing:0;"${title ? ` aria-label="${escapeHtml(title)}"` : ""}>${lines}</table>` : "";
  const head = title ? `<h2 class="ed-hr-t" style="margin:0 0 4px;${F}font-size:20px;line-height:26px;letter-spacing:-.5px;font-weight:bold;color:${C.charcoal};overflow-wrap:anywhere;">${escapeHtml(title)}</h2>` : "";
  return row(`${tb("background:#f3f0f8;border-radius:16px;", 'bgcolor="#f3f0f8" data-hours')}<tr><td class="ed-hr-p" style="padding:19px 22px 18px;">${head}${table}${after}</td></tr></table>`, "padding:8px 0 16px;");
}

/** A fictional family shown in the welcome template until it's prepared for a real one. */
export const WELCOME_SAMPLE: Required<WelcomeFill> = {
  cards: [
    { name: "Olivia", photo: null, room: "Ohinemuri", color: "#3f8f5c", tint: "#e3f1e8", start: "Tuesday 12 January 2027", days: [{ day: "Tuesday", times: "9am to 3pm" }, { day: "Thursday", times: "9am to 3pm" }], settling: [], visits: [{ date: "Thu 7 January 2027", times: "9:30am to 11am" }], first: { date: "Tue 12 January 2027", times: "9am to 3pm" } },
    { name: "Archie", photo: null, room: "Ohinemuri", color: "#3f8f5c", tint: "#e3f1e8", start: "Tuesday 19 January 2027", days: [{ day: "Tuesday", times: "9am to 1pm" }, { day: "Thursday", times: "9am to 1pm" }], settling: [], visits: [{ date: "Thu 14 January 2027", times: "9:30am to 11am" }], first: { date: "Tue 19 January 2027", times: "9am to 1pm" } },
  ],
  groups: [
    { room: "Ohinemuri", color: "#3f8f5c", tint: "#e3f1e8", children: "Olivia and Archie", teachers: [{ name: "Aroha", role: "", photo: null }, { name: "Mere", role: "", photo: null }, { name: "Tama", role: "", photo: null }] },
  ],
  fees: {
    children: [
      { name: "Olivia", rows: [], amount: "$45.00", detail: ["12 hours booked · 6 covered by 20 Hours ECE · 6 charged"] },
      { name: "Archie", rows: [], amount: "$54.00", detail: ["8 hours booked and charged · $6.00 sibling discount included"] },
    ],
    totals: [{ label: "From 12 January", value: "$45.00 a week" }, { label: "From 19 January", value: "$99.00 a week" }],
    note: "",
  },
};

const initials = (name: string) => escapeHtml(name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase());
const circle = (photo: string | null, name: string, size: number, color: string) =>
  photo
    ? `<img src="${escapeHtml(photo)}" width="${size}" height="${size}" alt="${escapeHtml(name)}" style="display:block;width:${size}px;height:${size}px;border-radius:50%;border:0;object-fit:cover;">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-spacing:0;"><tr><td width="${size}" height="${size}" align="center" valign="middle" bgcolor="${color}" style="width:${size}px;height:${size}px;border-radius:50%;background:${color};${F}font-size:${Math.round(size / 2.8)}px;font-weight:bold;color:#ffffff;">${initials(name)}</td></tr></table>`;

const smallCaps = (t: string, top: number) => `<p style="margin:${top}px 0 2px;${F}font-size:11px;line-height:16px;letter-spacing:1.1px;text-transform:uppercase;font-weight:bold;color:${W.label};">${escapeHtml(t)}</p>`;

/** One child's card: name and room, settling visits, first day, usual days. */
function childCard(c: NonNullable<WelcomeFill["cards"]>[number]): string {
  const visits = c.visits ?? c.settling.map((s) => ({ date: s, times: "" }));
  const first = c.first === undefined ? (c.start ? { date: c.start, times: "" } : null) : c.first;
  const when = (v: { date: string; times: string }) =>
    `<p style="margin:0;${F}font-size:16px;line-height:22px;font-weight:bold;color:${C.charcoal};">${escapeHtml(v.date)}</p>${v.times ? `<p style="margin:0;${F}font-size:15px;line-height:21px;color:${C.charcoal};">${escapeHtml(v.times)}</p>` : ""}`;
  const days = c.days
    .map((d) => `<tr><td valign="top" style="${F}font-size:15px;line-height:21px;color:${C.charcoal};padding:2px 8px 0 0;">${escapeHtml(d.day)}</td><td valign="top" align="right" style="${F}font-size:15px;line-height:21px;color:${C.charcoal};text-align:right;padding:2px 0 0;white-space:nowrap;">${escapeHtml(d.times)}</td></tr>`)
    .join("");
  const head = `${tb()}<tr>${c.photo ? `<td width="44" valign="middle" style="width:44px;padding:0 10px 0 0;">${circle(c.photo, c.name, 44, W.mintText)}</td>` : ""}<td valign="middle" style="${F}font-size:20px;line-height:26px;font-weight:bold;color:${W.ink};overflow-wrap:anywhere;">${escapeHtml(c.name)}</td>${
    c.room ? `<td valign="middle" align="right" style="text-align:right;padding:0 0 0 8px;"><span style="display:inline-block;padding:3px 11px;border-radius:12px;background:${W.mintDeep};${F}font-size:12px;line-height:18px;font-weight:bold;color:${W.mintText};white-space:nowrap;">${escapeHtml(c.room)}</span></td>` : ""
  }</tr></table>`;
  // A Settling-in Plan (0146): "Your settling visits", week by week, then "Your regular days".
  if (c.visitWeeks || c.regular === false) {
    const visitRow = (v: { date: string; times: string; note?: string }) =>
      `<tr><td valign="top" style="${F}font-size:15px;line-height:21px;font-weight:bold;color:${C.charcoal};padding:3px 8px 0 0;white-space:nowrap;">${escapeHtml(v.date)}</td><td valign="top" align="right" style="${F}font-size:15px;line-height:21px;color:${C.charcoal};text-align:right;padding:3px 0 0;">${escapeHtml(v.times)}</td></tr>${
        v.note ? `<tr><td colspan="2" style="${F}font-size:13px;line-height:18px;color:${W.label};padding:0 0 2px;">${escapeHtml(v.note)}</td></tr>` : ""
      }`;
    const weeks = (c.visitWeeks ?? []).filter((w) => w.visits.length);
    const visitsHtml = weeks.length
      ? `${smallCaps("Your settling visits", 12)}${weeks
          .map((w) => `${w.label ? `<p style="margin:10px 0 0;${F}font-size:13px;line-height:18px;font-weight:bold;color:${W.ink};">${escapeHtml(w.label)}</p>` : ""}${tb()}${w.visits.map(visitRow).join("")}</table>`)
          .join("")}${c.visitsNote ? `<p style="margin:8px 0 0;${F}font-size:13px;line-height:18px;color:${W.label};">${escapeHtml(c.visitsNote)}</p>` : ""}`
      : "";
    const regular = c.regular === false ? "" : [first ? `${smallCaps("First day", 10)}${when(first)}` : "", days ? `${smallCaps("Usual days", 10)}${tb()}${days}</table>` : ""].join("");
    const regularHtml = regular ? `${visitsHtml ? tb(`margin:14px 0 0;border-top:1px solid ${W.mintDeep};`) : tb()}<tr><td style="padding:0;">${smallCaps("Your regular days", 12)}${regular}</td></tr></table>` : "";
    return `${tb(`background:${W.mint};border-radius:16px;`, `bgcolor="${W.mint}" data-welcome-card`)}<tr><td style="padding:16px 18px 18px;">${head}${visitsHtml}${regularHtml}</td></tr></table>`;
  }
  const body = [
    visits.length ? `${smallCaps(visits.length === 1 ? "Next settling visit" : "Settling visits", 12)}${visits.map(when).join('<div style="height:6px;line-height:6px;font-size:6px;">&nbsp;</div>')}` : "",
    first ? `${smallCaps("First day", 12)}${when(first)}` : "",
    days ? `${tb(`margin:14px 0 0;border-top:1px solid ${W.mintDeep};`)}<tr><td style="padding:0;">${smallCaps("Usual days", 12)}${tb()}${days}</table></td></tr></table>` : "",
  ].join("");
  return `${tb(`background:${W.mint};border-radius:16px;`, `bgcolor="${W.mint}" data-welcome-card`)}<tr><td style="padding:16px 18px 18px;">${head}${body}</td></tr></table>`;
}

/** Welcome emails: each child's card, the room teachers, or the fee summary. Live text throughout. */
export function welcomeRow(b: Extract<Block, { type: "welcome" }>): string {
  const fill = b.fill ?? WELCOME_SAMPLE;
  if (b.part === "cards") {
    const cards = fill.cards ?? [];
    if (!cards.length) return "";
    // Two across where there's room, one per row on phones; a single card (or the odd one out) takes the full width.
    const rows: string[] = [];
    for (let i = 0; i < cards.length; i += 2) {
      const pair = cards.slice(i, i + 2);
      rows.push(
        pair.length === 2
          ? row(`${tb()}<tr><td class="ed-col ed-col-l" width="50%" valign="top" style="width:50%;padding:0 ${GAP - 2}px 0 0;">${childCard(pair[0])}</td><td class="ed-col ed-col-r" width="50%" valign="top" style="width:50%;padding:0 0 0 ${GAP - 2}px;">${childCard(pair[1])}</td></tr></table>`, "padding:6px 0;")
          : row(childCard(pair[0]), "padding:6px 0;")
      );
    }
    return rows.join("\n");
  }
  if (b.part === "teachers") {
    const groups = (fill.groups ?? []).filter((g) => g.teachers.length);
    if (!groups.length) return "";
    const many = groups.length > 1;
    const inner = groups
      .map((g, gi) => {
        const cells = g.teachers.map(
          (t) =>
            `<td class="ed-tch" align="center" valign="top" style="padding:6px 4px 8px;">${circle(t.photo, t.name, 68, W.mintText).replace("<table", '<table align="center"').replace("display:block;", "display:block;margin:0 auto;")}<p style="margin:8px 0 0;${F}font-size:15px;line-height:20px;font-weight:bold;color:${C.charcoal};text-align:center;">${escapeHtml(t.name)}</p></td>`
        );
        const rows: string[] = [];
        for (let i = 0; i < cells.length; i += 3) {
          const r = cells.slice(i, i + 3);
          const width = Math.floor(100 / r.length);
          rows.push(`${tb()}<tr>${r.map((cell) => cell.replace("<td ", `<td width="${width}%" `).replace('style="', `style="width:${width}%;`)).join("")}</tr></table>`);
        }
        const sub = many ? `<p style="margin:${gi ? 14 : 0}px 0 6px;${F}font-size:15px;line-height:21px;font-weight:bold;color:${W.ink};text-align:center;">${escapeHtml(g.room)}${g.children ? ` &middot; ${escapeHtml(g.children)}` : ""}</p>` : "";
        return `<div data-welcome-team="${escapeHtml(g.room)}">${sub}${rows.join("")}</div>`;
      })
      .join("");
    return row(`${tb(`background:${W.cream};border-radius:16px;`, `bgcolor="${W.cream}" data-welcome-teachers`)}<tr><td style="padding:16px 12px 10px;">${inner}</td></tr></table>`, "padding:8px 0;");
  }
  const fees = fill.fees;
  if (!fees || (!fees.children.length && !fees.totals.length)) return "";
  const modern = fees.children.some((c) => c.amount);
  const note = fees.note.trim() ? `<p style="margin:10px 2px 0;${F}font-size:13px;line-height:19px;color:${C.muted};">${escapeHtml(fees.note)}</p>` : "";
  if (modern) {
    const kids = fees.children
      .map(
        (c, i) =>
          `<tr><td style="padding:14px 18px;${i ? `border-top:1px solid ${W.cardLine};` : ""}">${tb()}<tr><td valign="top" style="${F}font-size:16px;line-height:22px;font-weight:bold;color:${C.charcoal};">${escapeHtml(c.name)}</td><td valign="top" align="right" style="${F}font-size:16px;line-height:22px;font-weight:bold;color:${C.charcoal};text-align:right;white-space:nowrap;padding:0 0 0 10px;">${escapeHtml(c.amount ?? "")}</td></tr></table>${(c.detail ?? [])
            .map((d) => `<p style="margin:3px 0 0;${F}font-size:14px;line-height:20px;color:${C.muted};">${escapeHtml(d)}</p>`)
            .join("")}</td></tr>`
      )
      .join("");
    const totals = fees.totals.length
      ? `<tr><td bgcolor="${W.mint}" style="background:${W.mint};padding:12px 18px;border-top:1px solid ${W.cardLine};border-radius:0 0 13px 13px;">${tb()}${fees.totals
          .map((r, i) => `<tr><td valign="top" style="${F}font-size:15px;line-height:21px;color:${W.mintText};padding:${i ? 8 : 0}px 10px 0 0;">${escapeHtml(r.label)}</td><td valign="top" align="right" style="${F}font-size:15px;line-height:21px;font-weight:bold;color:${W.ink};text-align:right;white-space:nowrap;padding:${i ? 8 : 0}px 0 0;">${escapeHtml(r.value)}</td></tr>`)
          .join("")}</table></td></tr>`
      : "";
    return row(`${tb(`border:1px solid ${W.cardLine};border-radius:14px;border-collapse:separate;`, "data-welcome-fees")}${kids}${totals}</table>${note}`, "padding:10px 0 12px;");
  }
  const pairs = (rows: Array<{ label: string; value: string }>, bold = false) =>
    rows
      .map((r, i) => `<tr><td class="ed-pp-l" valign="top" style="${F}font-size:15px;line-height:21px;color:${C.muted};padding:${i ? 8 : 0}px 12px 0 0;">${escapeHtml(r.label)}</td><td class="ed-pp-r" valign="top" align="right" style="${F}font-size:15px;line-height:21px;${bold || /weekly fee/i.test(r.label) ? "font-weight:bold;" : ""}color:${C.charcoal};text-align:right;padding:${i ? 8 : 0}px 0 0;">${escapeHtml(r.value)}</td></tr>`)
      .join("");
  const kids = fees.children
    .map((c, i) => `<p style="margin:${i ? 18 : 0}px 0 8px;${F}font-size:16px;line-height:22px;font-weight:bold;color:${C.charcoal};">${escapeHtml(c.name)}</p>${tb()}${pairs(c.rows)}</table>`)
    .join("");
  const totals = fees.totals.length ? `${tb(`margin:${kids ? 16 : 0}px 0 0;border-top:1px solid #E3DDEC;`)}<tr><td style="padding:14px 0 0;">${tb()}${pairs(fees.totals, true)}</table></td></tr></table>` : "";
  return row(`${tb("background:#F3F0F8;border-radius:16px;", 'bgcolor="#F3F0F8" class="ed-pp" data-welcome-fees')}<tr><td style="padding:20px 24px;">${kids}${totals}${note}</td></tr></table>`, "padding:14px 0 10px;");
}

const img = (p: Photo, width: number, height: number | null, cls = "ed-img") =>
  `<img class="${cls}" src="${escapeHtml(p.src ?? "")}" width="${width}"${height ? ` height="${height}"` : ""} alt="${escapeHtml(p.alt)}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;text-decoration:none;border-radius:12px;">`;
const caption = (p: Photo) =>
  p.caption.trim() ? `<p style="margin:6px 0 0;${F}font-size:13px;line-height:18px;color:${C.muted};text-align:center;">${escapeHtml(p.caption)}</p>` : "";
const heightFor = (p: Photo, width: number) => (p.width && p.height ? Math.round((width * p.height) / p.width) : null);

const placeholder = (height: number) => `<div style="background:#efedf2;color:#8a8796;${F}font-size:14px;text-align:center;line-height:${height}px;border-radius:12px;">Photo to come</div>`;
const photoOrPlaceholder = (p: Photo, w: number) => (p.src ? `${img(p, w, heightFor(p, w))}${caption(p)}` : placeholder(Math.round(w * 0.75)));

/** Two photos side by side (stacked on phones). */
function pair(a: Photo, b: Photo): string {
  const w = (CONTENT_WIDTH - GAP) / 2;
  return row(
    `${tb()}<tr><td class="ed-col ed-col-l" width="50%" valign="top" style="width:50%;padding:0 ${GAP / 2}px 0 0;">${photoOrPlaceholder(a, w)}</td><td class="ed-col ed-col-r" width="50%" valign="top" style="width:50%;padding:0 0 0 ${GAP / 2}px;">${photoOrPlaceholder(b, w)}</td></tr></table>`,
    "padding:12px 0 8px;"
  );
}

/** One large photo with two stacked beside it; on phones the large one
 * goes first and the other two sit side by side under it. Photos are
 * cropped to 3:4 when added, so the columns line up. */
export function trioRow(main: Photo, top: Photo, bottom: Photo): string {
  const filled = [main, top, bottom].filter((p) => p.src);
  if (filled.length === 0) return "";
  if (filled.length === 1) return row(`${img(filled[0], CONTENT_WIDTH, heightFor(filled[0], CONTENT_WIDTH))}${caption(filled[0])}`, "padding:12px 0 8px;");
  if (filled.length === 2) return pair(filled[0], filled[1]);
  const small = Math.floor((CONTENT_WIDTH - GAP - GAP * 0.75) / 3); // 177
  const large = CONTENT_WIDTH - GAP - small; // 361
  const h = (w: number) => Math.round((w * 4) / 3);
  return row(
    `${tb()}<tr><td class="ed-p3m" width="${large + GAP}" valign="top" style="width:${(((large + GAP) / CONTENT_WIDTH) * 100).toFixed(1)}%;padding:0 ${GAP}px 0 0;">${img(main, large, h(large))}</td><td class="ed-p3s" width="${small}" valign="top" style="width:${((small / CONTENT_WIDTH) * 100).toFixed(1)}%;font-size:0;line-height:0;"><div class="ed-p3a" style="padding:0 0 ${GAP}px 0;">${img(top, small, h(small))}</div><div class="ed-p3b">${img(bottom, small, h(small))}</div></td></tr></table>`,
    "padding:12px 0 14px;"
  );
}

type Ctx = { base: string; link: string; welcome: boolean; /** The first visit invitation's second look (p207). */ second?: boolean; /** Christmas & New Year (p208). */ festive?: boolean };

const PANEL: Record<TextPanel, { bg: string; pad: string; outer: string; extra?: string; strong?: string }> = {
  sea: { bg: "#eaf5f3", pad: "14px 18px 2px", outer: "padding:2px 0 16px;" },
  apricot: { bg: W.apricot, pad: "14px 18px 2px", outer: "padding:8px 0 10px;", strong: W.apricotInk },
  allergy: { bg: W.allergy, pad: "14px 18px 2px 16px", outer: "padding:8px 0 10px;", extra: `border-left:4px solid ${W.allergyEdge};`, strong: W.allergyInk },
  soft: { bg: W.soft, pad: "18px 20px 8px", outer: "padding:14px 0 12px;" },
  pin: { bg: W.mint, pad: "16px 18px 6px", outer: "padding:6px 0 12px;" },
  visit: { bg: "#ebf5f0", pad: "18px 20px 8px", outer: "padding:8px 0 6px;" },
};

/** First visit invitation, second look: the visit panel. A calendar beside the
 * line above the times and the times themselves, then the rest underneath.
 * On a very narrow phone the picture goes, so the times keep their line. */
function visitPanelRow(b: Extract<Block, { type: "text" }>, ctx: Ctx): string {
  let html = sanitizeRichHtml(b.html);
  if (!html) return "";
  if (!/^<(p|ul|ol)>/.test(html)) html = `<p>${html}</p>`;
  const at = html.match(/^((?:(?!<strong>)[\s\S])*?)<p>\s*<strong>((?:(?!<\/p>|<\/strong>)[\s\S])*)<\/strong>\s*<\/p>/);
  const css = textCss(b.style, 26);
  const strong = (s: string) => styleText(s, ctx.link).replace(/<strong>/g, `<strong style="color:${W.ink};">`);
  const rest = strong(at ? html.slice(at[0].length) : html).replace(/<p style="margin:0 0 12px 0;">/g, '<p style="margin:0 0 8px 0;">');
  let top = "";
  if (at) {
    const lead = styleText(at[1], ctx.link).replace(/<p style="margin:0 0 12px 0;">/g, `<p class="ed-fv2-lead" style="margin:0;font-size:15.5px;line-height:21px;color:${W.ink};">`);
    // Ordinary times stay on one line; something longer is allowed to wrap.
    const short = visibleLength(at[2]) <= 20;
    const times = `<p class="ed-fv2-time" data-visit-times style="margin:2px 0 0;font-size:${short ? 26 : 21}px;line-height:${short ? 33 : 28}px;letter-spacing:${short ? "-.7px" : "-.4px"};font-weight:bold;color:${W.ink};${short ? "white-space:nowrap;" : ""}">${at[2]}</p>`;
    const icon = `<td class="ed-fv2-ic" width="52" valign="middle" style="width:52px;padding:0;"><img src="${escapeHtml(ctx.base)}/icon-visit-calendar.png" width="38" height="38" alt="" style="display:block;width:38px;height:38px;border:0;"></td>`;
    top = row(`${tb()}<tr>${icon}<td valign="middle" style="padding:0;${css}">${lead}${times}</td></tr></table>`, `padding:0 0 ${rest ? 13 : 8}px;`);
  }
  const p = PANEL.visit;
  const inner = `${tb()}${top}${rest ? row(`<div style="${css}overflow-wrap:anywhere;">${rest}</div>`, "padding:0;") : ""}</table>`;
  return row(`${tb(`background:${p.bg};border-radius:16px;`, `bgcolor="${p.bg}" data-panel="visit"`)}${row(inner, "padding:21px 23px 14px;", "ed-fv2-panel")}</table>`, "padding:12px 0 0;");
}

/** Second look: the handbook's front page beside a line about it and the link. */
export const HANDBOOK_COVER = { file: "handbook-cover.jpg", width: 76, height: 108 } as const;
function handbookCoverRow(b: Extract<Block, { type: "handbook" }>, url: string, ctx: Ctx): string {
  const style = { font: "dm_sans", size: 16, color: C.charcoal, align: "left" } as const;
  const heading = b.title.trim() ? row(textInner({ id: b.id, type: "heading", html: escapeHtml(b.title.trim()), style: { ...style, size: 21, color: W.ink } }, ctx, null), "padding:24px 0 5px;") : "";
  const words = textInner({ id: b.id, type: "text", html: b.html, style }, ctx, null).replace(/margin:0 0 12px 0;/g, "margin:0;");
  const href = escapeHtml(url);
  const { file, width, height } = HANDBOOK_COVER;
  const cover = `<a href="${href}" target="_blank" data-handbook-cover style="display:block;text-decoration:none;color:#ffffff;"><img class="ed-fv2-cv" src="${escapeHtml(ctx.base)}/${file}" width="${width}" height="${height}" alt="Our whānau handbook" style="display:block;width:${width}px;height:${height}px;border:1px solid #eceaef;border-radius:3px 6px 6px 3px;background:${W.ink};${F}font-size:11px;line-height:14px;font-weight:bold;color:#ffffff;box-shadow:0 3px 10px rgba(41,39,53,.14);"></a>`;
  const link = `<a href="${href}" target="_blank" data-handbook-link style="display:inline-block;padding:7px 0;${F}font-size:16px;line-height:23px;font-weight:bold;color:#59468a;text-decoration:underline;text-underline-offset:3px;">${escapeHtml(b.label.trim() || "Read our whānau handbook")}&nbsp;&rarr;</a>`;
  return `${heading}${row(`${tb()}<tr><td class="ed-fv2-cc" width="98" valign="middle" style="width:98px;padding:0;">${cover}</td><td valign="middle" style="padding:0;">${words}${link}</td></tr></table>`, "padding:8px 0 6px;")}`;
}

/** The inside of a heading or paragraph (no row around it). */
function textInner(b: Extract<Block, { type: "heading" | "text" }>, ctx: Ctx, inPanel: TextPanel | null): string {
  if (b.type === "heading") {
    const html = sanitizeRichHtml(b.html, { inlineOnly: true });
    if (!html) return "";
    if (ctx.second && b.style.size === 18) b = { ...b, style: { ...b.style, size: 20 } };
    return `<h2 style="margin:0${inPanel ? " 0 6px" : ""};font-weight:bold;letter-spacing:-.3px;${textCss(b.style, Math.round(b.style.size * 1.35))}overflow-wrap:anywhere;">${styleText(html, ctx.link)}</h2>`;
  }
  let html = sanitizeRichHtml(b.html);
  if (!html) return "";
  if (!/^<(p|ul|ol)>/.test(html)) html = `<p>${html}</p>`;
  // Second look: ordinary text is a touch larger.
  const css = ctx.second && b.style.size === 16 ? textCss({ ...b.style, size: 17 }, 26) : textCss(b.style, Math.round(b.style.size * 1.5));
  if (b.list === "ticks") html = tickList(html, css);
  let styled = styleText(html, ctx.link);
  const panel = inPanel ? PANEL[inPanel] : null;
  if (panel?.strong) styled = styled.replace(/<strong>/g, `<strong style="color:${panel.strong};">`);
  if (inPanel === "pin") {
    // The code itself: a line holding only four digits (or dots while it's hidden).
    styled = styled.replace(/<p style="[^"]*">\s*((?:[0-9\u2022]\s?){4})\s*<\/p>/, (_m, code: string) => `<p data-pin-code style="margin:2px 0 8px;${F}font-size:32px;line-height:40px;font-weight:bold;letter-spacing:9px;color:${W.ink};">${code.replace(/\s/g, "")}</p>`);
    styled = styled.replace('<p style="margin:0 0 12px 0;">', '<p style="margin:0 0 2px 0;">');
    // The note under it is quieter.
    styled = styled.replace(/(data-pin-code[\s\S]*?<\/p>)<p style="margin:0 0 12px 0;">/, `$1<p style="margin:0 0 12px 0;font-size:14px;line-height:20px;color:${W.label};">`);
  }
  if (inPanel === "visit") {
    // The visit times: the line above in green, and a line that's all bold shown large.
    const P = '<p style="margin:0 0 12px 0;">';
    styled = styled.replace(new RegExp(`^${P}`), `<p style="margin:0 0 2px 0;color:${W.ink};">`);
    styled = styled.replace(new RegExp(`${P}\\s*<strong>((?:(?!</p>|</strong>)[\\s\\S])*)</strong>\\s*</p>`), (_m, t: string) => `<p data-visit-times style="margin:0 0 8px 0;font-size:24px;line-height:31px;letter-spacing:-.5px;font-weight:bold;color:${W.ink};">${t}</p>`);
  }
  return `<div style="${css}overflow-wrap:anywhere;">${styled}</div>`;
}

const panelOf = (b: Block): TextPanel | null => (b.type === "text" && b.panel ? b.panel : null);

function block(b: Block, ctx: Ctx): string {
  const assetBase = ctx.base;
  switch (b.type) {
    case "logo":
      if (ctx.festive) {
        const w = b.width === 120 ? 110 : b.width;
        return row(`<img class="ed-logo" src="${escapeHtml(assetBase)}/beach-kids.png" width="${w}" height="${w}" alt="Beach Kids Waihi" style="display:inline-block;width:${w}px;height:${w}px;border:0;vertical-align:top;${F}font-size:14px;color:${C.charcoal};">`, `padding:0 0 3px;text-align:${b.align};`);
      }
      return row(
        `<img class="ed-logo" src="${escapeHtml(assetBase)}/beach-kids.png" width="${b.width}" height="${b.width}" alt="Beach Kids Waihi" style="display:inline-block;width:${b.width}px;height:${b.width}px;border:0;${F}font-size:14px;color:${C.charcoal};">`,
        `padding:16px 0 4px;text-align:${b.align};`
      );
    case "banner":
      return bannerRow(b, assetBase);
    case "heading": {
      const inner = textInner(b, ctx, null);
      return inner ? row(inner, ctx.second ? "padding:24px 0 7px;" : "padding:20px 0 6px;") : "";
    }
    case "text": {
      if (ctx.second && b.panel === "visit") return visitPanelRow(b, ctx);
      const inner = textInner(b, ctx, b.panel ?? null);
      if (!inner) return "";
      if (b.panel) {
        const p = PANEL[b.panel];
        return row(`${tb(`background:${p.bg};border-radius:${b.panel === "allergy" ? "4px 14px 14px 4px" : "14px"};${p.extra ?? ""}`, `bgcolor="${p.bg}" data-panel="${b.panel}"`)}${row(inner, `padding:${p.pad};`)}</table>`, p.outer);
      }
      return row(inner, "padding:4px 0 0;");
    }
    case "photo":
      return row(b.photo.src ? `${img(b.photo, CONTENT_WIDTH, heightFor(b.photo, CONTENT_WIDTH))}${caption(b.photo)}` : placeholder(Math.round(CONTENT_WIDTH * 0.6)), "padding:12px 0 8px;");
    case "photos2":
      return pair(b.left, b.right);
    case "photos3":
      return trioRow(b.main, b.top, b.bottom);
    case "button": {
      if (b.wide) return wideButtonRow(b, ctx.second);
      const href = /^(https?:\/\/|mailto:|tel:)[^\s"'<>]+$/i.test(b.url.trim()) ? b.url.trim() : null;
      const label = escapeHtml(b.label);
      const align = b.align === "left" ? "left" : b.align === "right" ? "right" : "center";
      // First aid "Add to calendar": a small calendar icon before the words; full width on a phone.
      const icon = b.icon === "calendar" ? `<img src="${escapeHtml(assetBase)}/icon-calendar-white.png" width="18" height="18" alt="" style="display:inline-block;width:18px;height:18px;border:0;vertical-align:-3px;margin:0 10px 0 0;">` : "";
      const pad = b.icon ? "14px 24px" : "15px 28px";
      const radius = b.icon ? "12px" : "28px";
      const inner = href
        ? `<a href="${escapeHtml(href)}" target="_blank" class="cta" style="display:inline-block;padding:${pad};${F}font-size:${b.icon ? 16 : 17}px;line-height:22px;letter-spacing:-.28px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:${radius};">${icon}${label}</a>`
        : `<span style="display:inline-block;padding:${pad};${F}font-size:17px;line-height:22px;font-weight:bold;color:#ffffff;">${icon}${label}</span>`;
      return row(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${b.icon && align === "left" ? "" : ` align="${align}"`}${b.icon ? ' class="ed-btn-ic"' : ""} style="margin:${align === "center" ? "0 auto" : "0"};"><tr><td${b.icon ? ' align="center"' : ""} style="background:${b.color};border-radius:${radius};" bgcolor="${b.color}">${inner}</td></tr></table>`,
        b.icon ? "padding:8px 0 22px;" : "padding:16px 0 6px;"
      );
    }
    case "divider":
      return row("&nbsp;", `font-size:1px;line-height:1px;height:1px;padding-top:14px;border-bottom:1px solid ${b.color};`) + row("&nbsp;", "font-size:1px;line-height:14px;height:14px;");
    case "spacer":
      return row("&nbsp;", `font-size:1px;line-height:${b.height}px;height:${b.height}px;`);
    case "progress":
      return progressRow(b);
    case "welcome":
      return welcomeRow(b);
    case "handbook":
      return handbookRow(b, ctx);
    case "hours":
      return hoursRow(b);
  }
}

/** The one full-width button in the first visit invitation. */
function wideButtonRow(b: Extract<Block, { type: "button" }>, outlined = false): string {
  const href = /^https:\/\/[^\s"'<>]+$/i.test(b.url.trim()) ? b.url.trim() : null;
  const label = escapeHtml(b.label);
  if (outlined) {
    // Second look: an optional next step, so a fine green outline rather than a solid block.
    const line = `display:block;padding:12px 8px;${F}font-size:16px;line-height:24px;font-weight:bold;color:${b.color};text-align:center;text-decoration:none;border-radius:12px;`;
    return row(
      `${tb("border-collapse:separate;")}<tr><td align="center" bgcolor="#ffffff" style="background:#ffffff;border:1.5px solid #88aaa2;border-radius:12px;">${href ? `<a href="${escapeHtml(href)}" target="_blank" class="cta" style="${line}"><span style="color:${b.color};">${label}</span></a>` : `<span style="${line}">${label}</span>`}</td></tr></table>`,
      "padding:5px 0 14px;"
    );
  }
  const css = `display:block;padding:15px 8px;${F}font-size:17px;line-height:23px;font-weight:bold;color:#ffffff;text-align:center;text-decoration:none;border-radius:13px;`;
  return row(
    `${tb()}<tr><td align="center" bgcolor="${b.color}" style="background:${b.color};border-radius:13px;">${href ? `<a href="${escapeHtml(href)}" target="_blank" class="cta" style="${css}"><span style="color:#ffffff;">${label}</span></a>` : `<span style="${css}">${label}</span>`}</td></tr></table>`,
    "padding:6px 0 16px;"
  );
}

/** The whānau handbook: a soft lilac panel with a title, a line or two and
 * a button, while a handbook is published. Otherwise the fallback paragraph
 * (or nothing). The button is a real link with live text, so it reads the
 * same with pictures blocked, and goes full width on a phone. */
export const HANDBOOK_PANEL = { bg: "#f3effa", edge: "#e4dcf1", button: C.lilacInk } as const;
function handbookRow(b: Extract<Block, { type: "handbook" }>, ctx: Ctx): string {
  const url = handbookHref(b.url);
  if (b.look === "link") {
    // First visit invitation: heading, paragraph and a quiet underlined link, all or nothing.
    if (!url) return "";
    if (ctx.second) return handbookCoverRow(b, url, ctx);
    const heading = b.title.trim() ? row(`<h2 style="margin:0;${F}font-size:21px;line-height:28px;letter-spacing:-.3px;font-weight:bold;color:${W.ink};overflow-wrap:anywhere;">${escapeHtml(b.title.trim())}</h2>`, "padding:20px 0 6px;") : "";
    const words = textInner({ id: b.id, type: "text", html: b.html, style: { font: "dm_sans", size: 16, color: C.charcoal, align: "left" } }, ctx, null);
    const link = `<a href="${escapeHtml(url)}" target="_blank" data-handbook-link style="display:inline-block;padding:8px 0;${F}font-size:16px;line-height:24px;font-weight:bold;color:#59468a;text-decoration:underline;text-underline-offset:3px;">${escapeHtml(b.label.trim() || "Read our whānau handbook")}&nbsp;&rarr;</a>`;
    return `${heading}${words ? row(words, "padding:4px 0 0;") : ""}${row(link, "padding:0 0 12px;")}`;
  }
  if (!url) {
    const inner = textInner({ id: b.id, type: "text", html: b.fallback, style: { font: "dm_sans", size: 16, color: C.charcoal, align: "left" } }, ctx, null);
    return inner ? row(inner, "padding:4px 0 0;") : "";
  }
  const title = b.title.trim() ? `<p style="margin:0 0 6px;${F}font-size:18px;line-height:24px;letter-spacing:-.3px;font-weight:bold;color:${C.charcoal};overflow-wrap:anywhere;">${escapeHtml(b.title.trim())}</p>` : "";
  let body = sanitizeRichHtml(b.html);
  if (body && !/^<(p|ul|ol)>/.test(body)) body = `<p>${body}</p>`;
  const text = body ? `<div style="${F}font-size:15.5px;line-height:23px;color:${C.charcoal};overflow-wrap:anywhere;">${styleText(body, C.lilacInk)}</div>` : "";
  const button =
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="ed-hb-btn" style="border-spacing:0;margin:4px 0 2px;"><tr><td align="center" style="background:${HANDBOOK_PANEL.button};border-radius:28px;" bgcolor="${HANDBOOK_PANEL.button}">` +
    `<a href="${escapeHtml(url)}" target="_blank" data-handbook-link style="display:block;padding:14px 26px;${F}font-size:16px;line-height:21px;letter-spacing:-.2px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:28px;">${escapeHtml(b.label.trim() || "Read our whānau handbook")}&nbsp;&rarr;</a>` +
    `</td></tr></table>`;
  return row(
    `${tb(`background:${HANDBOOK_PANEL.bg};border:1px solid ${HANDBOOK_PANEL.edge};border-radius:16px;`, `bgcolor="${HANDBOOK_PANEL.bg}" data-handbook`)}${row(`${title}${text}${button}`, "padding:18px 20px 18px;", "ed-hb-in")}</table>`,
    "padding:10px 0 12px;"
  );
}

/** A template being previewed still holds every wording of its conditional
 * sections: show the ones a sample family would get. A family's own copy
 * has had them chosen already (no conditions left). */
export function resolveSampleWhen(design: Design): Design {
  if (!design.blocks.some((b) => "when" in b && b.when)) return design;
  return { ...design, blocks: design.blocks.filter((b) => !("when" in b && b.when) || SAMPLE_WHEN.includes(b.when)) };
}

/** Every section's rows. A heading straight before a soft panel sits inside it (one panel). */
function rows(design: Design, ctx: Ctx): string {
  const blocks = resolveSampleWhen(design).blocks;
  const out: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const next = blocks[i + 1];
    if (ctx.welcome && b.type === "heading" && next && panelOf(next) === "soft") {
      const p = PANEL.soft;
      const head = textInner(b, ctx, "soft");
      const body = textInner(next as Extract<Block, { type: "text" }>, ctx, "soft");
      if (head || body) out.push(row(`${tb(`background:${p.bg};border-radius:16px;`, `bgcolor="${p.bg}" data-panel="soft"`)}${row(`${head}${body}`, `padding:${p.pad};`)}</table>`, p.outer));
      i++;
      continue;
    }
    // Second look: a heading straight after a line sits closer to it.
    const html = block(b, ctx);
    out.push(ctx.second && b.type === "heading" && blocks[i - 1]?.type === "divider" ? html.replace("padding:24px 0 7px;", "padding:9px 0 7px;") : html);
  }
  return out.join("\n");
}

const MEDIA = `
@media only screen and (max-width:565px){
.ed-outer{padding:0!important}.ed-pad{padding:0 21px 25px!important}.ed-wrap{border:0!important;border-radius:0!important}
.ed-bn-txt{padding:20px 0 20px 18px!important;width:62%!important}.ed-bn-full{padding:20px 18px!important;width:auto!important}.ed-bn-sp{width:38%!important}.ed-bn-cell{height:auto!important}
.ed-kick{font-size:16px!important;line-height:21px!important}.ed-kick-s{font-size:14px!important;line-height:19px!important}
.ed-t1{font-size:32px!important;line-height:36px!important}.ed-t2{font-size:28px!important;line-height:32px!important}.ed-t3{font-size:24px!important;line-height:28px!important}.ed-t4{font-size:21px!important;line-height:25px!important}
.ed-logo{width:96px!important;height:96px!important}
.ed-hb-btn{width:100%!important}.ed-btn-ic{width:100%!important}.ed-btn-ic a{display:block!important}.ed-hb-in{padding:16px 16px 16px!important}
.ed-pp-l,.ed-pp-r{display:block!important;width:100%!important;text-align:left!important;padding:0!important;white-space:normal!important}.ed-pp-r{padding:4px 0 0!important}
}
@media only screen and (max-width:480px){
.ed-col{display:block!important;width:100%!important;padding:0 0 ${GAP}px 0!important}
.ed-p3m{display:block!important;width:100%!important;padding:0 0 ${GAP}px 0!important}.ed-p3s{display:block!important;width:100%!important}
.ed-p3a,.ed-p3b{display:inline-block!important;width:50%!important;box-sizing:border-box;vertical-align:top}.ed-p3a{padding:0 ${GAP / 2}px 0 0!important}.ed-p3b{padding:0 0 0 ${GAP / 2}px!important}
.ed-img{max-width:100%!important}
}
@media only screen and (max-width:565px){
.ed-wb{background-image:none!important}
.ed-wb .ed-bn-txt{display:block!important;width:auto!important;padding:20px 20px 2px!important}
.ed-wb .ed-bn-sp{display:none!important}
.ed-wb .ed-bn-cell{height:auto!important}
.ed-wb-k{font-size:17px!important;line-height:22px!important}
.ed-wb-art{display:block!important;max-height:none!important;overflow:visible!important}
}
@media only screen and (max-width:374px){
.ed-sunrise{font-size:10px!important;letter-spacing:.4px!important;line-height:14px!important}
.ed-sunrise+.ed-title{font-size:21px!important;line-height:24px!important}
}`;

/** First visit invitation only (no other email gets these rules). */
const VISIT_MEDIA = `
@media only screen and (max-width:600px){
.ed-fv-hero{height:134px!important}.ed-fv-txt{padding:0 0 0 20px!important}
.ed-fv-t{font-size:26px!important;line-height:29px!important}.ed-fv-tl{font-size:20px!important;line-height:23px!important}
}
@media only screen and (max-width:424px){
.ed-fv-hero{height:110px!important}.ed-fv-txt{padding:0 0 0 14px!important}
.ed-fv-t{font-size:22px!important;line-height:26px!important;letter-spacing:-.7px!important}.ed-fv-tl{font-size:16px!important;line-height:19px!important}.ed-fv-k{font-size:13px!important;line-height:17px!important}
}
@media only screen and (max-width:365px){
.ed-fv-hero{height:95px!important}.ed-fv-txt{padding:0 0 0 11px!important}
.ed-fv-t{font-size:19px!important;line-height:23px!important}.ed-fv-tl{font-size:14px!important;line-height:17px!important}
}`;

/** The second look's own phone rules (p207). */
const VISIT_MEDIA_2 = `
@media only screen and (max-width:600px){
.ed-fv2-panel{padding:18px 18px 11px!important}.ed-fv2-ic{width:45px!important}.ed-fv2-ic img{width:31px!important;height:31px!important}
.ed-fv2-lead{font-size:14.5px!important;line-height:20px!important}.ed-fv2-time{font-size:23px!important;line-height:29px!important}
.ed-fv2-cc{width:87px!important}.ed-fv2-cv{width:72px!important;height:102px!important}
}
@media only screen and (max-width:375px){
.ed-fv2-panel{padding:16px 16px 9px!important}.ed-fv2-ic{display:none!important}.ed-fv2-time{font-size:22px!important}
.ed-fv2-cc{width:75px!important}.ed-fv2-cv{width:62px!important;height:88px!important}
}
@media only screen and (max-width:330px){
.ed-fv2-cc{display:none!important}
}`;
/** Christmas & New Year's own rules, and the opening hours panel's (p208). Only added when they're used. */
const FESTIVE_MEDIA = `
@media only screen and (max-width:645px){
.ed-outer{padding:12px 8px 18px!important}.ed-pad{padding:4px 20px 20px!important}.ed-wrap{border:1px solid ${C.line}!important;border-radius:22px!important}
.ed-logo{width:94px!important;height:94px!important}
.ed-xm-hero{height:150px!important;height:29vw!important}.ed-xm-txt{padding:0 0 0 16px!important;padding:0 0 0 4.2vw!important}
.ed-xm-t{font-size:22px!important;font-size:4.94vw!important;line-height:1.17!important;letter-spacing:-.03em!important}.ed-xm-s{font-size:16px!important;font-size:3.54vw!important;line-height:1.28!important;letter-spacing:-.02em!important}
.ed-xm-t.ed-xm-l{font-size:18px!important;font-size:3.9vw!important}.ed-xm-s.ed-xm-l{font-size:13px!important;font-size:2.95vw!important}
}
@media only screen and (max-width:450px){
.ed-outer{padding:8px 6px 14px!important}.ed-pad{padding:2px 16px 15px!important}
.ed-xm{border-radius:12px!important}.ed-xm-hero{height:113px!important;height:29vw!important}.ed-xm-txt{padding:0 0 0 14px!important;padding:0 0 0 3.6vw!important}
.ed-xm-t{font-size:19px!important;font-size:4.94vw!important}.ed-xm-s{font-size:13px!important;font-size:3.54vw!important}
}`;
const HOURS_MEDIA = `
@media only screen and (max-width:645px){.ed-hr-p{padding:17px 16px 15px!important}.ed-hr-w,.ed-hr-h{font-size:15px!important;line-height:21px!important}}
@media only screen and (max-width:450px){.ed-hr-p{padding:15px 13px 14px!important}.ed-hr-t{font-size:19px!important}.ed-hr-w,.ed-hr-h{font-size:14px!important;line-height:20px!important}.ed-hr-w{padding-right:5px!important}.ed-hr-n{font-size:15px!important;line-height:21px!important}}
@media only screen and (max-width:379px){.ed-hr-w,.ed-hr-h{display:block!important;width:auto!important;text-align:left!important}.ed-hr-w{padding:10px 0 0!important}.ed-hr-h{padding:2px 0 10px!important;border-top:0!important}}`;
const isFestive = (d: Design) => d.blocks.some((b) => b.type === "banner" && b.art?.builtin === "christmas");
const isSecond = (d: Design) => d.kind === FIRST_VISIT_KIND && d.edition === 2;

/** One section exactly as the email shows it (the editor uses this for the first visit invitation). */
export function sectionHtml(design: Design, b: Block, assetBase: string): string {
  const visit = design.kind === FIRST_VISIT_KIND;
  return block(b, { base: assetBase, link: visit ? WELCOME_INK : C.lilacInk, welcome: false, second: isSecond(design), festive: isFestive(design) });
}

/** The complete HTML email in the Earlydesk look. */
export function renderEarlydeskEmail(design: Design, opts: { subject: string; previewText: string; assetBase: string }): string {
  const base = opts.assetBase.replace(/\/$/, "");
  // Welcome emails (the beach-walk banner) use deep green for links, to match the artwork.
  const welcome = design.blocks.some((b) => b.type === "banner" && b.art?.builtin === "welcome");
  const visit = design.kind === FIRST_VISIT_KIND;
  const ctx: Ctx = { base, link: welcome || visit ? WELCOME_INK : C.lilacInk, welcome, second: isSecond(design), festive: isFestive(design) };
  const pre = opts.previewText.trim();
  return `<!DOCTYPE html>
<html lang="en-NZ" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(opts.subject)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><style>p,h1,h2,td,a,span,div,li{font-family:Arial,sans-serif!important}</style><![endif]-->
<!--[if !mso]><!--><style>@font-face{font-family:'DM Sans';font-style:normal;font-weight:400;src:url(${base}/dm-sans-400.woff) format('woff')}@font-face{font-family:'DM Sans';font-style:normal;font-weight:700;src:url(${base}/dm-sans-700.woff) format('woff')}</style><!--<![endif]-->
<style>
body,table,td,a{-ms-text-size-adjust:100%;-webkit-text-size-adjust:100%}table,td{mso-table-lspace:0;mso-table-rspace:0}img{border:0;outline:none;height:auto}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}${MEDIA}${visit ? VISIT_MEDIA : ""}${isSecond(design) ? VISIT_MEDIA_2 : ""}${isFestive(design) ? FESTIVE_MEDIA : ""}${design.blocks.some((b) => b.type === "hours") ? HOURS_MEDIA : ""}
</style>
</head>
<body style="margin:0;padding:0;background:${C.canvas};${F}color:${C.charcoal};">
${pre ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(pre)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>` : ""}
${tb(`background:${C.canvas};`, `bgcolor="${C.canvas}"`)}<tr><td align="center" class="ed-outer" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="624" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${tb(`max-width:624px;background:#ffffff;table-layout:fixed;border:1px solid ${C.line};border-radius:22px;`, 'class="ed-wrap" bgcolor="#ffffff"')}
<tr><td class="ed-pad" style="padding:${ctx.festive ? "4px 38px 18px" : "8px 38px 30px"};">
${tb()}
${rows(design, ctx)}
</table>
</td></tr></table>
${tb("max-width:624px;")}<tr><td align="center" style="padding:18px 0 4px;${F}font-size:13px;color:${C.muted};">Sent with&nbsp; <img alt="Earlydesk" width="89" src="${escapeHtml(base)}/earlydesk.png" style="width:89px;height:auto;display:inline-block;vertical-align:middle;"></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}
