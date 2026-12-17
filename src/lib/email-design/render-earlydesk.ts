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

import { BUILTIN_ART, FONTS, type Block, type Design, type Photo, type TextStyle, type WelcomeFill } from "@/lib/email-design/model";
import { escapeHtml, sanitizeRichHtml } from "@/lib/email-design/sanitize";

const C = { charcoal: "#292735", lilacInk: "#62527E", canvas: "#FAF9F6", muted: "#625F6D", line: "#E8E5EB" };
const FONT = "'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
const F = `font-family:${FONT};`;
/** Inside the card: 624 − 2 (border) − 76 (padding). */
export const CONTENT_WIDTH = 546;
const GAP = 8;

const fontStack = (key: string) => (key === "dm_sans" ? FONT : FONTS.find((f) => f.key === key)?.stack ?? FONT);

function styleText(html: string): string {
  return html
    .replace(/<p>/g, '<p style="margin:0 0 12px 0;">')
    .replace(/<ul>/g, '<ul style="margin:0 0 12px 0;padding-left:24px;">')
    .replace(/<ol>/g, '<ol style="margin:0 0 12px 0;padding-left:24px;">')
    .replace(/<li>/g, '<li style="margin:0 0 6px 0;">')
    .replace(/<a href="/g, `<a style="color:${C.lilacInk};text-decoration:underline;font-weight:bold;" target="_blank" href="`);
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

export function bannerRow(b: Extract<Block, { type: "banner" }>, assetBase: string): string {
  const kicker = sanitizeRichHtml(b.kicker, { inlineOnly: true });
  const title = sanitizeRichHtml(b.title, { inlineOnly: true });
  if (!kicker && !title && !b.art) return "";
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

/** Fictional children shown in the welcome template until it's prepared for a family. */
export const WELCOME_SAMPLE: Required<WelcomeFill> = {
  cards: [
    { name: "Olivia", photo: null, room: "Tainui", color: "#3f8f5c", tint: "#dfeee3", start: "Monday 2 February 2026", days: [{ day: "Monday", times: "8:30am to 3:00pm" }, { day: "Wednesday", times: "8:00am to 5:30pm" }], settling: ["Tuesday 27 January, 9:30am to 11:00am"] },
    { name: "Archie", photo: null, room: "Pukewa", color: "#3e7bc4", tint: "#d2e3f6", start: "Monday 9 February 2026", days: [{ day: "Monday", times: "8:30am to 3:00pm" }], settling: [] },
  ],
  groups: [
    { room: "Tainui", color: "#3f8f5c", tint: "#dfeee3", children: "Olivia", teachers: [{ name: "Sample Teacher", role: "Head teacher", photo: null }, { name: "Sample Kaiako", role: "Kaiako", photo: null }] },
    { room: "Pukewa", color: "#3e7bc4", tint: "#d2e3f6", children: "Archie", teachers: [{ name: "Sample Teacher", role: "Kaiako", photo: null }] },
  ],
  fees: {
    children: [
      { name: "Olivia", rows: [{ label: "Booked hours a week", value: "16 hours" }, { label: "20 Hours ECE", value: "12 hours" }, { label: "Chargeable hours", value: "4 hours" }, { label: "Weekly fee", value: "$28.00" }] },
      { name: "Archie", rows: [{ label: "Booked hours a week", value: "6.5 hours" }, { label: "Chargeable hours", value: "6.5 hours" }, { label: "Sibling discount", value: "−$4.55" }, { label: "Weekly fee", value: "$40.95" }] },
    ],
    totals: [{ label: "From 2 February", value: "$28.00 a week" }, { label: "From 9 February", value: "$68.95 a week" }, { label: "Payment reference", value: "BK1234" }],
    note: "Sample figures. Each family's own fees are filled in from their fee agreement when the email is prepared.",
  },
};

const initials = (name: string) => escapeHtml(name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase());
const circle = (photo: string | null, name: string, size: number, color: string) =>
  photo
    ? `<img src="${escapeHtml(photo)}" width="${size}" height="${size}" alt="${escapeHtml(name)}" style="display:block;width:${size}px;height:${size}px;border-radius:50%;border:0;object-fit:cover;">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-spacing:0;"><tr><td width="${size}" height="${size}" align="center" valign="middle" bgcolor="${color}" style="width:${size}px;height:${size}px;border-radius:50%;background:${color};${F}font-size:${Math.round(size / 2.8)}px;font-weight:bold;color:#ffffff;">${initials(name)}</td></tr></table>`;

/** Welcome emails: each child's card, the room teachers, or the fee summary. Live text throughout. */
export function welcomeRow(b: Extract<Block, { type: "welcome" }>): string {
  const fill = b.fill ?? WELCOME_SAMPLE;
  if (b.part === "cards") {
    const cards = fill.cards ?? [];
    if (!cards.length) return "";
    return cards
      .map((c) => {
        const days = c.days.length
          ? c.days.map((d) => `<tr><td width="110" valign="top" style="width:110px;${F}font-size:15px;line-height:21px;color:${C.muted};padding:3px 12px 0 0;white-space:nowrap;">${escapeHtml(d.day)}</td><td valign="top" style="${F}font-size:15px;line-height:21px;color:${C.charcoal};padding:3px 0 0;">${escapeHtml(d.times)}</td></tr>`).join("")
          : "";
        const settling = c.settling.length
          ? `<p style="margin:12px 0 0;${F}font-size:14px;line-height:20px;color:${C.muted};"><strong style="color:${C.charcoal};">Settling visits</strong><br>${c.settling.map(escapeHtml).join("<br>")}</p>`
          : "";
        return row(
          `${tb(`background:${c.tint};border-radius:18px;`, `bgcolor="${c.tint}" data-welcome-card`)}<tr><td style="padding:18px 20px;">${tb()}<tr>
<td width="64" valign="top" style="width:64px;padding:0 16px 0 0;">${circle(c.photo, c.name, 64, c.color)}</td>
<td valign="top"><p style="margin:0;${F}font-size:20px;line-height:26px;font-weight:bold;color:${C.charcoal};">${escapeHtml(c.name)}</p>
${c.room ? `<p style="margin:4px 0 0;"><span style="display:inline-block;padding:3px 10px;border-radius:12px;background:${c.color};${F}font-size:13px;line-height:18px;font-weight:bold;color:#ffffff;">${escapeHtml(c.room)}</span></p>` : ""}
<p style="margin:10px 0 0;${F}font-size:15px;line-height:21px;color:${C.charcoal};"><strong>Starts</strong> ${escapeHtml(c.start)}</p>
${days ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-spacing:0;margin:8px 0 0;">${days}</table>` : ""}${settling}</td></tr></table></td></tr></table>`,
          "padding:8px 0;"
        );
      })
      .join("\n");
  }
  if (b.part === "teachers") {
    const groups = (fill.groups ?? []).filter((g) => g.teachers.length);
    if (!groups.length) return "";
    return groups
      .map((g) => {
        const cells = g.teachers
          .map((t) => `<td class="ed-tch" width="33%" align="center" valign="top" style="width:33%;padding:8px 4px;">${circle(t.photo, t.name, 72, g.color).replace("<table", '<table align="center"')}<p style="margin:8px 0 0;${F}font-size:15px;line-height:20px;font-weight:bold;color:${C.charcoal};">${escapeHtml(t.name)}</p>${t.role ? `<p style="margin:2px 0 0;${F}font-size:13px;line-height:18px;color:${C.muted};">${escapeHtml(t.role)}</p>` : ""}</td>`);
        const rows: string[] = [];
        for (let i = 0; i < cells.length; i += 3) rows.push(`<tr>${cells.slice(i, i + 3).join("")}${"<td></td>".repeat(Math.max(0, 3 - cells.slice(i, i + 3).length))}</tr>`);
        return row(
          `${tb(`border:1px solid ${C.line};border-radius:18px;`, "data-welcome-teachers")}<tr><td style="padding:16px 16px 8px;"><p style="margin:0 0 4px;${F}font-size:16px;line-height:22px;font-weight:bold;color:${C.charcoal};"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${g.color};margin-right:6px;"></span>${escapeHtml(g.room)}${g.children ? `<span style="font-weight:normal;color:${C.muted};"> · ${escapeHtml(g.children)}</span>` : ""}</p>${tb()}${rows.join("")}</table></td></tr></table>`,
          "padding:8px 0;"
        );
      })
      .join("\n");
  }
  const fees = fill.fees;
  if (!fees || (!fees.children.length && !fees.totals.length)) return "";
  const pairs = (rows: Array<{ label: string; value: string }>, bold = false) =>
    rows
      .map((r, i) => `<tr><td class="ed-pp-l" valign="top" style="${F}font-size:15px;line-height:21px;color:${C.muted};padding:${i ? 8 : 0}px 12px 0 0;">${escapeHtml(r.label)}</td><td class="ed-pp-r" valign="top" align="right" style="${F}font-size:15px;line-height:21px;${bold || /weekly fee/i.test(r.label) ? "font-weight:bold;" : ""}color:${C.charcoal};text-align:right;padding:${i ? 8 : 0}px 0 0;">${escapeHtml(r.value)}</td></tr>`)
      .join("");
  const kids = fees.children
    .map((c, i) => `<p style="margin:${i ? 18 : 0}px 0 8px;${F}font-size:16px;line-height:22px;font-weight:bold;color:${C.charcoal};">${escapeHtml(c.name)}</p>${tb()}${pairs(c.rows)}</table>`)
    .join("");
  const totals = fees.totals.length ? `${tb(`margin:${kids ? 16 : 0}px 0 0;border-top:1px solid #E3DDEC;`)}<tr><td style="padding:14px 0 0;">${tb()}${pairs(fees.totals, true)}</table></td></tr></table>` : "";
  const note = fees.note.trim() ? `<p style="margin:12px 0 0;${F}font-size:13px;line-height:19px;color:${C.muted};">${escapeHtml(fees.note)}</p>` : "";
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

function block(b: Block, assetBase: string): string {
  switch (b.type) {
    case "logo":
      return row(
        `<img class="ed-logo" src="${escapeHtml(assetBase)}/beach-kids.png" width="${b.width}" height="${b.width}" alt="Beach Kids Waihi" style="display:inline-block;width:${b.width}px;height:${b.width}px;border:0;${F}font-size:14px;color:${C.charcoal};">`,
        `padding:16px 0 4px;text-align:${b.align};`
      );
    case "banner":
      return bannerRow(b, assetBase);
    case "heading": {
      const html = sanitizeRichHtml(b.html, { inlineOnly: true });
      if (!html) return "";
      return row(`<h2 style="margin:0;font-weight:bold;letter-spacing:-.3px;${textCss(b.style, Math.round(b.style.size * 1.35))}overflow-wrap:anywhere;">${styleText(html)}</h2>`, "padding:20px 0 6px;");
    }
    case "text": {
      let html = sanitizeRichHtml(b.html);
      if (!html) return "";
      if (!/^<(p|ul|ol)>/.test(html)) html = `<p>${html}</p>`;
      const content = `<div style="${textCss(b.style, Math.round(b.style.size * 1.5))}overflow-wrap:anywhere;">${styleText(html)}</div>`;
      if (b.panel === "sea") return row(`${tb("background:#eaf5f3;border-radius:12px;", 'bgcolor="#eaf5f3"')}${row(content, "padding:14px 18px 2px;")}</table>`, "padding:2px 0 16px;");
      return row(content, "padding:4px 0 0;");
    }
    case "photo":
      return row(b.photo.src ? `${img(b.photo, CONTENT_WIDTH, heightFor(b.photo, CONTENT_WIDTH))}${caption(b.photo)}` : placeholder(Math.round(CONTENT_WIDTH * 0.6)), "padding:12px 0 8px;");
    case "photos2":
      return pair(b.left, b.right);
    case "photos3":
      return trioRow(b.main, b.top, b.bottom);
    case "button": {
      const href = /^(https?:\/\/|mailto:|tel:)[^\s"'<>]+$/i.test(b.url.trim()) ? b.url.trim() : null;
      const label = escapeHtml(b.label);
      const align = b.align === "left" ? "left" : b.align === "right" ? "right" : "center";
      const inner = href
        ? `<a href="${escapeHtml(href)}" target="_blank" class="cta" style="display:inline-block;padding:15px 28px;${F}font-size:17px;line-height:22px;letter-spacing:-.28px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:28px;">${label}</a>`
        : `<span style="display:inline-block;padding:15px 28px;${F}font-size:17px;line-height:22px;font-weight:bold;color:#ffffff;">${label}</span>`;
      return row(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="${align}" style="margin:${align === "center" ? "0 auto" : "0"};"><tr><td style="background:${b.color};border-radius:28px;" bgcolor="${b.color}">${inner}</td></tr></table>`,
        "padding:16px 0 6px;"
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
  }
}

const MEDIA = `
@media only screen and (max-width:565px){
.ed-outer{padding:0!important}.ed-pad{padding:0 21px 25px!important}.ed-wrap{border:0!important;border-radius:0!important}
.ed-bn-txt{padding:20px 0 20px 18px!important;width:62%!important}.ed-bn-full{padding:20px 18px!important;width:auto!important}.ed-bn-sp{width:38%!important}.ed-bn-cell{height:auto!important}
.ed-kick{font-size:16px!important;line-height:21px!important}.ed-kick-s{font-size:14px!important;line-height:19px!important}
.ed-t1{font-size:32px!important;line-height:36px!important}.ed-t2{font-size:28px!important;line-height:32px!important}.ed-t3{font-size:24px!important;line-height:28px!important}.ed-t4{font-size:21px!important;line-height:25px!important}
.ed-logo{width:96px!important;height:96px!important}
.ed-pp-l,.ed-pp-r{display:block!important;width:100%!important;text-align:left!important;padding:0!important;white-space:normal!important}.ed-pp-r{padding:4px 0 0!important}
}
@media only screen and (max-width:480px){
.ed-col{display:block!important;width:100%!important;padding:0 0 ${GAP}px 0!important}
.ed-p3m{display:block!important;width:100%!important;padding:0 0 ${GAP}px 0!important}.ed-p3s{display:block!important;width:100%!important}
.ed-p3a,.ed-p3b{display:inline-block!important;width:50%!important;box-sizing:border-box;vertical-align:top}.ed-p3a{padding:0 ${GAP / 2}px 0 0!important}.ed-p3b{padding:0 0 0 ${GAP / 2}px!important}
.ed-img{max-width:100%!important}
.ed-tch{display:inline-block!important;width:50%!important;box-sizing:border-box}
}
@media only screen and (max-width:374px){
.ed-sunrise{font-size:10px!important;letter-spacing:.4px!important;line-height:14px!important}
.ed-sunrise+.ed-title{font-size:21px!important;line-height:24px!important}
}`;

/** The complete HTML email in the Earlydesk look. */
export function renderEarlydeskEmail(design: Design, opts: { subject: string; previewText: string; assetBase: string }): string {
  const base = opts.assetBase.replace(/\/$/, "");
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
body,table,td,a{-ms-text-size-adjust:100%;-webkit-text-size-adjust:100%}table,td{mso-table-lspace:0;mso-table-rspace:0}img{border:0;outline:none;height:auto}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}${MEDIA}
</style>
</head>
<body style="margin:0;padding:0;background:${C.canvas};${F}color:${C.charcoal};">
${pre ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(pre)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>` : ""}
${tb(`background:${C.canvas};`, `bgcolor="${C.canvas}"`)}<tr><td align="center" class="ed-outer" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="624" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${tb(`max-width:624px;background:#ffffff;table-layout:fixed;border:1px solid ${C.line};border-radius:22px;`, 'class="ed-wrap" bgcolor="#ffffff"')}
<tr><td class="ed-pad" style="padding:8px 38px 30px;">
${tb()}
${design.blocks.map((b) => block(b, base)).join("\n")}
</table>
</td></tr></table>
${tb("max-width:624px;")}<tr><td align="center" style="padding:18px 0 4px;${F}font-size:13px;color:${C.muted};">Sent with&nbsp; <img alt="Earlydesk" width="89" src="${escapeHtml(base)}/earlydesk.png" style="width:89px;height:auto;display:inline-block;vertical-align:middle;"></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}
