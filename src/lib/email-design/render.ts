// Turns a design into the email families receive. The same function makes
// the on-screen Preview, the test email and the real email, so all three
// match. Pure and client-safe.
//
// Email clients are fussy, so the layout is a 600px table with inline
// styles. Two photos side by side are inline blocks that stack by
// themselves on a narrow screen (and the phone rule below makes each one
// full width where the app supports it).

import { FONTS, handbookHref, isEarlydesk, isFirstVisit, photosIn, type Block, type Design, type Photo, type TextStyle } from "@/lib/email-design/model";
import { FIRST_VISIT_SAMPLE, firstVisitProblems, firstVisitValues, resolveFirstVisit } from "@/lib/email-design/first-visit";
import { escapeHtml, richToText, safeHref, sanitizeRichHtml } from "@/lib/email-design/sanitize";
import { PAY_PARITY_SAMPLE_VALUES } from "@/lib/pay-parity/email-values";
import { hoursRows, bannerRow, progressRow, renderEarlydeskEmail, resolveSampleWhen, trioRow, welcomeRow, WELCOME_SAMPLE } from "@/lib/email-design/render-earlydesk";

/** Where the email's built-in images and fonts are (…/email), worked out
 * from the logo address the caller already passes. */
export function assetBaseFrom(logoUrl: string): string {
  const m = logoUrl.match(/^(https?:\/\/[^/]+)/i);
  return `${m ? m[1] : "https://www.earlydesk.nz"}/email`;
}

const fontStack = (key: string) => FONTS.find((f) => f.key === key)?.stack ?? FONTS[0].stack;
const LINK = "#0b4f6c";
const PAD_X = 32;

function styleText(html: string): string {
  return html
    .replace(/<p>/g, '<p style="margin:0 0 12px 0;">')
    .replace(/<ul>/g, '<ul style="margin:0 0 12px 0;padding-left:24px;">')
    .replace(/<ol>/g, '<ol style="margin:0 0 12px 0;padding-left:24px;">')
    .replace(/<li>/g, '<li style="margin:0 0 6px 0;">')
    .replace(/<a href="/g, `<a style="color:${LINK};text-decoration:underline;" target="_blank" href="`);
}

function textCss(s: TextStyle, lineHeight: number) {
  return `font-family:${fontStack(s.font)};font-size:${s.size}px;line-height:${lineHeight};color:${s.color};text-align:${s.align};`;
}

function photoCell(p: Photo, width: number): string {
  const caption = p.caption.trim()
    ? `<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.4;color:#6b7280;text-align:center;padding:6px 12px 0 12px;">${escapeHtml(p.caption)}</div>`
    : "";
  if (!p.src) {
    return `<div style="background:#efedf2;color:#8a8796;font-family:Arial,Helvetica,sans-serif;font-size:14px;text-align:center;line-height:${Math.round(width * 0.6)}px;">Photo to come</div>${caption}`;
  }
  const h = p.width && p.height ? ` height="${Math.round((width * p.height) / p.width)}"` : "";
  return `<img src="${escapeHtml(p.src)}" width="${width}"${h} alt="${escapeHtml(p.alt)}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;text-decoration:none;">${caption}`;
}

function blockRow(b: Block, logoUrl: string): string {
  const row = (inner: string, pad: string, extra = "") => `<tr><td class="bk-pad" style="padding:${pad};${extra}">${inner}</td></tr>`;
  const nested = (rows: string) => (rows ? row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`, `0 ${PAD_X}px`) : "");
  switch (b.type) {
    case "banner":
      return nested(bannerRow(b, assetBaseFrom(logoUrl)));
    case "photos3":
      return nested(trioRow(b.main, b.top, b.bottom));
    case "logo":
      return row(
        `<img src="${escapeHtml(logoUrl)}" width="${b.width}" alt="Beach Kids Waihi" style="display:inline-block;width:${b.width}px;max-width:100%;height:auto;border:0;">`,
        `24px ${PAD_X}px 12px ${PAD_X}px`,
        `text-align:${b.align};`
      );
    case "heading": {
      const html = sanitizeRichHtml(b.html, { inlineOnly: true });
      if (!html) return "";
      return row(`<h2 style="margin:0;font-weight:bold;${textCss(b.style, 1.2)}">${styleText(html)}</h2>`, `20px ${PAD_X}px 10px ${PAD_X}px`);
    }
    case "text": {
      let html = sanitizeRichHtml(b.html);
      if (!html) return "";
      if (!/^<(p|ul|ol)>/.test(html)) html = `<p>${html}</p>`;
      return row(`<div style="${textCss(b.style, 1.6)}">${styleText(html)}</div>`, `6px ${PAD_X}px 6px ${PAD_X}px`);
    }
    case "photo":
      return row(photoCell(b.photo, 600), "10px 0 10px 0");
    case "photos2":
      return row(
        [b.left, b.right]
          .map((p) => `<div class="bk-col" style="display:inline-block;width:100%;max-width:300px;vertical-align:top;font-size:14px;">${photoCell(p, 300)}</div>`)
          .join(""),
        "10px 0 10px 0",
        "font-size:0;text-align:center;"
      );
    case "button": {
      const href = safeHref(b.url);
      const label = escapeHtml(b.label);
      const inner = href
        ? `<a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:6px;">${label}</a>`
        : `<span style="display:inline-block;padding:13px 26px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:1.2;color:#ffffff;">${label}</span>`;
      const align = b.align === "left" ? "left" : b.align === "right" ? "right" : "center";
      return row(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="${align}" style="margin:${align === "center" ? "0 auto" : "0"};"><tr><td style="background:${b.color};border-radius:6px;">${inner}</td></tr></table>`,
        `12px ${PAD_X}px 12px ${PAD_X}px`
      );
    }
    case "divider":
      return row(`<div style="border-top:1px solid ${b.color};font-size:0;line-height:0;height:0;">&nbsp;</div>`, `14px ${PAD_X}px 14px ${PAD_X}px`);
    case "spacer":
      return `<tr><td style="height:${b.height}px;font-size:0;line-height:0;">&nbsp;</td></tr>`;
    case "progress":
      return nested(progressRow(b));
    case "welcome":
      return nested(welcomeRow(b));
    case "hours":
      return ""; // Earlydesk look only (a classic design never keeps one).
    case "handbook": {
      const url = handbookHref(b.url);
      if (!url) return blockRow({ id: b.id, type: "text", html: b.fallback, style: TEXT_STYLE_CLASSIC }, logoUrl);
      const head = b.title.trim() ? `<p style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;color:#292735;">${escapeHtml(b.title)}</p>` : "";
      const body = sanitizeRichHtml(b.html);
      const text = body ? `<div style="${textCss(TEXT_STYLE_CLASSIC, 1.6)}">${styleText(/^<(p|ul|ol)>/.test(body) ? body : `<p>${body}</p>`)}</div>` : "";
      const button = `<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:24px;background:#62527E;">${escapeHtml(b.label)}</a>`;
      return row(`<div data-handbook style="background:#f3effa;border-radius:14px;padding:18px 20px;">${head}${text}${button}</div>`, `12px ${PAD_X}px 12px ${PAD_X}px`);
    }
  }
}

const TEXT_STYLE_CLASSIC: TextStyle = { font: "arial", size: 16, color: "#4a5866", align: "left" };

/** The complete HTML email. */
export function renderDesignEmail(design: Design, opts: { subject: string; previewText: string; logoUrl: string }): string {
  if (isEarlydesk(design)) return renderEarlydeskEmail(design, { subject: opts.subject, previewText: opts.previewText, assetBase: assetBaseFrom(opts.logoUrl) });
  const bg = design.background;
  const preheader = opts.previewText.trim()
    ? `<div style="display:none;font-size:1px;color:${bg};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(opts.previewText.trim())}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<title>${escapeHtml(opts.subject)}</title>
<style>
body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
img{border:0;line-height:100%;}
@media screen and (max-width:620px){
  .bk-col{display:block !important;width:100% !important;max-width:100% !important;}
  .bk-col img{width:100% !important;max-width:100% !important;}
  .bk-pad{padding-left:18px !important;padding-right:18px !important;}
  .ed-bn-txt{padding:20px 0 20px 18px !important;width:62% !important;}.ed-bn-sp{width:38% !important;}.ed-bn-cell{height:auto !important;}
  .ed-kick{font-size:16px !important;line-height:21px !important;}.ed-t1{font-size:32px !important;line-height:36px !important;}.ed-t2{font-size:28px !important;line-height:32px !important;}.ed-t3{font-size:24px !important;line-height:28px !important;}.ed-t4{font-size:21px !important;line-height:25px !important;}
}
@media screen and (max-width:480px){
  .ed-col,.ed-p3m,.ed-p3s{display:block !important;width:100% !important;}.ed-col,.ed-p3m{padding:0 0 8px 0 !important;}
  .ed-p3a,.ed-p3b{display:inline-block !important;width:50% !important;box-sizing:border-box;vertical-align:top;}.ed-p3a{padding:0 4px 0 0 !important;}.ed-p3b{padding:0 0 0 4px !important;}
}
</style>
</head>
<body style="margin:0;padding:0;background:${bg};">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${bg};">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${bg};">
${design.blocks.map((b) => blockRow(b, opts.logoUrl)).join("\n")}
<tr><td style="height:24px;font-size:0;line-height:0;">&nbsp;</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** A plain-text version (for email apps that don't show HTML, and for
 * Email history). */
export function designToText(design: Design): string {
  const parts: string[] = [];
  // Headings in capitals, leaving any {{field}} as it is.
  // The Christmas email keeps its words exactly as they were written.
  const asWritten = design.blocks.some((b) => b.type === "hours" || (b.type === "banner" && b.art?.builtin === "christmas"));
  const upper = (t: string) => asWritten ? t : t.split(/(\{\{\w+\}\})/g).map((x) => (/^\{\{\w+\}\}$/.test(x) ? x : x.toUpperCase())).join("");
  const photo = (p: Photo) => (p.src ? `[Photo${p.alt ? `: ${p.alt}` : ""}]${p.caption ? `\n${p.caption}` : ""}` : "");
  for (const b of resolveSampleWhen(design).blocks) {
    if (b.type === "banner") parts.push([b.kicker, b.title].map((h) => richToText(sanitizeRichHtml(h, { inlineOnly: true }))).filter((t) => t.trim()).map(upper).join("\n"));
    else if (b.type === "heading") parts.push(upper(richToText(sanitizeRichHtml(b.html, { inlineOnly: true }))));
    else if (b.type === "text") {
      const text = richToText(sanitizeRichHtml(b.html));
      // A phone number reads on its own; no need to repeat it as an address.
      parts.push(isFirstVisit(design) ? text.replace(/ \(tel:[^)]*\)/g, "") : text);
    }
    else if (b.type === "photo") parts.push(photo(b.photo));
    else if (b.type === "photos2") parts.push([photo(b.left), photo(b.right)].filter(Boolean).join("\n"));
    else if (b.type === "photos3") parts.push([photo(b.main), photo(b.top), photo(b.bottom)].filter(Boolean).join("\n"));
    else if (b.type === "button") parts.push(`${b.label}: ${safeHref(b.url) ?? ""}`.trim());
    else if (b.type === "divider") parts.push("----------");
    else if (b.type === "progress") parts.push([b.title, b.value, ...(b.rows ?? []).map((r) => `${r.label}: ${r.value}`), b.note].map((x) => x.trim()).filter(Boolean).join("\n"));
    else if (b.type === "hours") {
      const rows = hoursRows(b).map((r) => [r.when.trim(), r.hours.trim()].filter(Boolean).join("   •   "));
      parts.push([b.title.trim(), ...rows].filter(Boolean).join("\n"), [b.note.trim(), b.noteBold.trim()].filter(Boolean).join(" "));
    }
    else if (b.type === "welcome") parts.push(welcomeText(b));
    else if (b.type === "handbook") {
      const url = handbookHref(b.url);
      parts.push(url ? [b.title.trim() ? upper(b.title.trim()) : "", richToText(sanitizeRichHtml(b.html)), `${b.label}: ${url}`].filter((x) => x.trim()).join("\n") : richToText(sanitizeRichHtml(b.fallback)));
    }
  }
  return parts.filter((p) => p.trim()).join("\n\n").trim();
}

// ---------------------------------------------------------------------------
// Personalisation ({{tokens}})
// ---------------------------------------------------------------------------

const TOKEN = /\{\{(\w+)\}\}/g;

/** Sample values used for Preview and Send test, never real families. */
export const SAMPLE_VALUES: Record<string, string> = {
  parent_name: "Sample Parent",
  child_name: "Sample Child",
  room_name: "Sample Room",
  birthday_date: "12 March",
  turning_age: "4th",
  start_date: "2 February",
  last_day: "18 December",
  booked_sessions: "Monday to Wednesday, 8am to 3pm",
  event_name: "Sample event",
  event_details: "Sample event details",
  missing_items: "Sample form",
  // Pay parity templates (fictional figures).
  ...PAY_PARITY_SAMPLE_VALUES,
  // Welcome emails (a fictional family; the code is never a real one).
  welcome_names: "Olivia and Archie",
  names_or: "Olivia or Archie",
  greeting_names: "Sam",
  your_child: "your children",
  child_children: "children",
  is_are: "are",
  starts_start: "start",
  first_start_date: "Tuesday 12 January",
  personal_note: "We’ll make sure the diggers are out when you come back!",
  team_room: "Ohinemuri",
  pin_name: "Sam",
  pin_code: "0000",
  payment_reference: "SAMPLE",
  payment_arrangement: "bank transfer each fortnight",
  next_visit_day: "Thursday",
  next_visit_names: "Olivia’s",
  centre_phone: "07 000 0000",
  centre_phone_link: "070000000",
  phone_1: "Sam 021 000 0000",
  phone_1_link: "0210000000",
  phone_2: "Centre 07 000 0000",
  phone_2_link: "070000000",
  centre_email: "hello@example.org",
  centre_address: "1 Sample Street, Waihi",
  // Preview shows the handbook button as it looks once a handbook is published.
  handbook_url: "https://www.earlydesk.nz/handbook/beach-kids",
  // Marks a sample fill: a first visit invitation with nobody chosen shows its made-up family.
  first_visit_sample: "yes",
};

export function designTokens(design: Design, ...texts: string[]): string[] {
  const seen = new Set<string>();
  const scan = (t: string) => {
    for (const m of t.matchAll(TOKEN)) seen.add(m[1]);
  };
  texts.forEach(scan);
  for (const b of design.blocks) {
    if (b.type === "heading" || b.type === "text") scan(b.html);
    if (b.type === "banner") scan(`${b.kicker} ${b.title}`);
    if (b.type === "photos3") scan([b.main, b.top, b.bottom].map((p) => `${p.caption} ${p.alt}`).join(" "));
    if (b.type === "button") scan(b.label);
    if (b.type === "handbook") scan(`${b.title} ${b.html} ${b.label} ${b.fallback}`);
    if (b.type === "photo") scan(`${b.photo.caption} ${b.photo.alt}`);
    if (b.type === "photos2") scan(`${b.left.caption} ${b.left.alt} ${b.right.caption} ${b.right.alt}`);
    if (b.type === "hours") scan([b.title, b.note, b.noteBold, ...b.rows.flatMap((r) => [r.when, r.hours])].join(" "));
    if (b.type === "progress") scan(`${b.title} ${b.value} ${b.percent} ${b.note} ${(b.rows ?? []).map((r) => `${r.label} ${r.value}`).join(" ")}`);
  }
  return Array.from(seen);
}

/** Fields left out (with the space beside them) when they aren't known,
 * rather than holding up the email: "Happy Birthday, Mia!" instead of
 * "Happy 4th Birthday, Mia!" for a child with no date of birth. */
export const OPTIONAL_TOKENS = new Set(["turning_age", "visit_parent"]);
/** A heading or paragraph that uses one of these is left out whole when it
 * isn't known: a pay parity estimate that can't be made reliably. */
export const OPTIONAL_BLOCK_TOKENS = new Set(["estimated_weeks", "personal_note", "staff_note"]);
const GONE = "\u0000";

/** Fills {{tokens}}; a missing value becomes [[token — fill in]] and is listed. */
export function fillText(text: string, values: Record<string, string | null | undefined>, missing: Set<string>, html = false): string {
  let dropped = false;
  const out = text.replace(TOKEN, (_m, token: string) => {
    const v = values[token];
    if (v === null || v === undefined || v === "") {
      if (OPTIONAL_TOKENS.has(token)) {
        dropped = true;
        return GONE;
      }
      missing.add(token);
      return `[[${token} — fill in]]`;
    }
    return html ? escapeHtml(v) : v;
  });
  if (!dropped) return out;
  const sp = "(?: |&nbsp;|\u00a0)";
  return out
    .replace(new RegExp(`${sp}\u0000${sp}`, "g"), " ")
    .replace(new RegExp(`\u0000${sp}|${sp}\u0000`, "g"), "")
    .replace(/\u0000/g, "");
}

export function fillDesign(
  design: Design,
  subject: string,
  previewText: string,
  values: Record<string, string | null | undefined>
): { design: Design; subject: string; previewText: string; missing: string[] } {
  const missing = new Set<string>();
  // First visit invitation: this family's saved choices decide the sections,
  // names and links, whoever is asking. The template itself (no choices) is
  // only ever filled for a sample.
  if (isFirstVisit(design)) {
    const choices = design.firstVisit ?? (values.first_visit_sample ? FIRST_VISIT_SAMPLE : null);
    if (choices) {
      design = resolveFirstVisit(design, choices);
      values = { ...values, ...firstVisitValues(choices) };
    }
  }
  const photo = (p: Photo): Photo => ({ ...p, caption: fillText(p.caption, values, missing), alt: fillText(p.alt, values, missing) });
  const unknown = (t: string) => Array.from(OPTIONAL_BLOCK_TOKENS).some((k) => t.includes(`{{${k}}}`) && (values[k] === null || values[k] === undefined || values[k] === ""));
  const kept = design.blocks.filter((b) => !((b.type === "heading" || b.type === "text") && unknown(b.html)));
  const blocks = kept.map((b): Block => {
    switch (b.type) {
      case "heading":
      case "text":
        return { ...b, html: fillText(b.html, values, missing, true) };
      case "button":
        // The address can be a field too (first aid "Add to calendar").
        return { ...b, label: fillText(b.label, values, missing), url: /\{\{\w+\}\}/.test(b.url) ? fillText(b.url, values, missing) : b.url };
      case "handbook": {
        // The address comes from the published handbook (handbook_url), never from the template.
        const url = handbookHref(values.handbook_url);
        const { url: _old, ...rest } = b;
        return {
          ...rest,
          title: fillText(b.title, values, missing),
          html: fillText(b.html, values, missing, true),
          label: fillText(b.label, values, missing),
          fallback: fillText(b.fallback, values, missing, true),
          ...(url ? { url } : {}),
        };
      }
      case "photo":
        return { ...b, photo: photo(b.photo) };
      case "photos2":
        return { ...b, left: photo(b.left), right: photo(b.right) };
      case "photos3":
        return { ...b, main: photo(b.main), top: photo(b.top), bottom: photo(b.bottom) };
      case "banner":
        return { ...b, kicker: fillText(b.kicker, values, missing, true), title: fillText(b.title, values, missing, true) };
      case "hours":
        return { ...b, title: fillText(b.title, values, missing), note: fillText(b.note, values, missing), noteBold: fillText(b.noteBold, values, missing), rows: b.rows.map((r) => ({ ...r, when: fillText(r.when, values, missing), hours: fillText(r.hours, values, missing) })) };
      case "progress":
        return {
          ...b,
          title: fillText(b.title, values, missing),
          value: fillText(b.value, values, missing),
          percent: fillText(b.percent, values, missing),
          note: fillText(b.note, values, missing),
          ...(b.rows ? { rows: b.rows.map((r) => ({ label: fillText(r.label, values, missing), value: fillText(r.value, values, missing) })) } : {}),
        };
      default:
        return b;
    }
  });
  return {
    design: { ...design, blocks },
    subject: fillText(subject, values, missing),
    previewText: fillText(previewText, values, missing),
    missing: Array.from(missing),
  };
}

/** A welcome section as plain text. */
function welcomeText(b: Extract<Block, { type: "welcome" }>): string {
  const f = b.fill ?? WELCOME_SAMPLE;
  const at = (v: { date: string; times: string }) => `${v.date}${v.times ? `, ${v.times}` : ""}`;
  if (b.part === "cards")
    return (f.cards ?? [])
      .map((c) => {
        const visits = c.visits ?? c.settling.map((s) => ({ date: s, times: "" }));
        const first = c.first === undefined ? (c.start ? { date: c.start, times: "" } : null) : c.first;
        if (c.visitWeeks || c.regular === false) {
          const weeks = (c.visitWeeks ?? []).filter((w) => w.visits.length);
          return [
            `${c.name}${c.room ? ` (${c.room})` : ""}`,
            ...(weeks.length ? ["Your settling visits:", ...weeks.flatMap((w) => [...(w.label ? [w.label] : []), ...w.visits.map((v) => `${at(v)}${v.note ? ` (${v.note})` : ""}`)]), ...(c.visitsNote ? [c.visitsNote] : [])] : []),
            ...(c.regular === false ? [] : ["Your regular days:", ...(first ? [`First day: ${at(first)}`] : []), ...(c.days.length ? ["Usual days:", ...c.days.map((d) => `${d.day}: ${d.times}`)] : [])]),
          ].join("\n");
        }
        return [
          `${c.name}${c.room ? ` (${c.room})` : ""}`,
          ...(visits.length ? [`${visits.length === 1 ? "Next settling visit" : "Settling visits"}: ${visits.map(at).join("; ")}`] : []),
          ...(first ? [`First day: ${at(first)}`] : []),
          ...(c.days.length ? ["Usual days:", ...c.days.map((d) => `${d.day}: ${d.times}`)] : []),
        ].join("\n");
      })
      .join("\n\n");
  if (b.part === "teachers") {
    const groups = (f.groups ?? []).filter((g) => g.teachers.length);
    return groups.map((g) => (groups.length > 1 ? `${g.room}${g.children ? ` (${g.children})` : ""}: ` : "") + g.teachers.map((t) => t.name).join(", ")).join("\n");
  }
  const fees = f.fees;
  if (!fees) return "";
  return [
    ...fees.children.map((c) => (c.amount ? [`${c.name}: ${c.amount}`, ...(c.detail ?? [])] : [c.name, ...c.rows.map((r) => `${r.label}: ${r.value}`)]).join("\n")),
    fees.totals.map((r) => `${r.label}: ${r.value}`).join("\n"),
    fees.note,
  ].filter((x) => x.trim()).join("\n\n");
}

/** Things that stop a real send (Preview and tests still work). */
export function designProblems(design: Design): string[] {
  const problems: string[] = [];
  if (isFirstVisit(design)) {
    if (!design.firstVisit) return ["This invitation isn't set up for a family. Start a new one from Email → Templates → First visit invitation."];
    problems.push(...firstVisitProblems(design.firstVisit));
    // The rest is checked on the finished sections, with the real link in the button.
    design = fillDesign(design, "", "", {}).design;
    if (problems.length) design = { ...design, blocks: design.blocks.filter((b) => b.type !== "button" || safeHref(b.url)) };
  }
  if (design.blocks.some((b) => (b.type === "welcome" && !b.fill) || ("when" in b && b.when))) problems.push("The welcome details (enrolment cards, teachers, fees) are filled in for each family when you prepare the email.");
  // Opening hours: a row with dates and no hours (or hours and no dates) would mislead families.
  if (design.blocks.some((b) => b.type === "hours" && b.rows.some((r) => Boolean(r.when.trim()) !== Boolean(r.hours.trim())))) problems.push("A row in the opening hours is missing its dates or its hours. Finish it, or remove the row.");
  // Empty spots in "Three photos" are simply left out of the email.
  const trio = new Set(design.blocks.filter((b) => b.type === "photos3").map((b) => b.id));
  const empty = photosIn(design).filter((p) => !p.photo.src && !trio.has(p.blockId)).length;
  if (empty) problems.push(`${empty === 1 ? "1 photo still needs" : `${empty} photos still need`} adding. Add ${empty === 1 ? "it" : "them"}, or delete the empty section.`);
  const badButtons = design.blocks.filter((b) => b.type === "button" && !safeHref(b.url));
  if (badButtons.length) problems.push(`${badButtons.length === 1 ? "A button needs" : `${badButtons.length} buttons need`} a web address starting with https://.`);
  if (!design.blocks.some((b) => b.type !== "logo" && b.type !== "spacer" && b.type !== "divider" && !(b.type === "photos3" && !b.main.src && !b.top.src && !b.bottom.src))) problems.push("The email has no content yet.");
  return problems;
}
