// The monthly staff update as an email: one person's copy in, HTML and plain
// text out. Previews, tests and real sends all come through here. Pure.
//
// Email-safe: tables and inline styles, live text, no forms, scripts,
// tracking or private links. With pictures blocked, the header is still a
// lilac panel with its title.
import { BRAND, FONT_STACK, assetBaseOf, esc, tb } from "@/lib/email/brand";
import { addMonth, dayMonth, monthName, monthYear, range, weekday, weekdayLong, SECTION_LABEL } from "./words";
import type { CopyItem, CopyRound, Section, StaffCopy } from "./types";

export type Rendered = { subject: string; preheader: string; html: string; text: string };
export const APP_URL = "https://www.earlydesk.nz";

const C = { ink: "#2A2338", plum: "#35244E", purple: "#54407F", body: "#3A3645", muted: "#625F6D", panel: "#F2EFFB", head: "#E6DFFA", line: "#E3DFEA" };
const SANS = `font-family:${FONT_STACK};`;
const SERIF = "font-family:Fraunces,Georgia,'Times New Roman',serif;";

const p = (html: string, css = "") => `<p style="margin:0;${SANS}font-size:16px;line-height:25px;color:${C.body};overflow-wrap:anywhere;${css}">${html}</p>`;
const lines = (t: string) => t.trim().split(/\n{2,}/).map((x) => esc(x.trim()).replace(/\n/g, "<br>")).filter(Boolean);
const paras = (t: string, css = "") => lines(t).map((l, i) => p(l, `${i ? "margin-top:12px;" : ""}${css}`)).join("");
const h2 = (t: string) => `<h2 style="margin:0 0 10px;${SANS}font-size:20px;line-height:28px;font-weight:bold;letter-spacing:-.3px;color:${C.ink};">${esc(t)}</h2>`;
const block = (inner: string, rule: boolean) => `<tr><td class="sec" style="padding:26px 0 0;">${rule ? tb(`border-top:1px solid ${C.line};`) + `<tr><td style="padding:24px 0 0;">${inner}</td></tr></table>` : inner}</td></tr>`;
const button = (href: string, label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn" bgcolor="${C.purple}" style="background:${C.purple};border-radius:12px;border-spacing:0;"><tr><td align="center" style="border-radius:12px;"><a href="${esc(href)}" style="display:block;padding:14px 30px;${SANS}font-size:16px;line-height:22px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:12px;">${esc(label)}&nbsp; &rarr;</a></td></tr></table>`;

/** Each person's own private page. A preview or a test only ever opens the sample notice. */
export const SAMPLE_LINK = "sample";
export const linkHref = (token: string, assignmentId?: string | null, base = APP_URL) => `${base}/update/${token}${assignmentId && token !== SAMPLE_LINK ? `/review/${assignmentId}` : ""}`;

function purposeLine(r: CopyRound): string {
  const what = r.purpose === "draft_review" ? "draft" : "approved policy";
  return `${r.minutes ? `About ${r.minutes} minutes to read. ` : ""}Opens on ${dayMonth(r.opensOn)}. Please read${r.purpose === "draft_review" ? " the draft" : ` the ${what}`} and sign by ${dayMonth(r.dueOn)}.`;
}

function rounds(copy: StaffCopy, base: string, token: string): { html: string; text: string } {
  const rs = copy.rounds;
  if (!rs.length) return { html: "", text: "" };
  const many = rs.length > 1;
  const card = (r: CopyRound) => {
    const href = linkHref(token, r.assignmentId, base);
    const kicker = `${tb()}<tr><td class="stack" style="${SANS}font-size:12px;line-height:18px;font-weight:bold;letter-spacing:1.3px;text-transform:uppercase;color:${C.purple};">${esc(r.heading ? r.policyTitle : r.purpose === "draft_review" ? "A draft for feedback" : "Policy to read")}</td><td class="stack" align="right" style="${SANS}font-size:14px;line-height:20px;font-weight:bold;color:${C.purple};white-space:nowrap;">${esc(range(r.opensOn, r.dueOn))}</td></tr></table>`;
    return `<tr><td style="padding:${many ? "14px" : "24px"} 0 0;">${tb(`background:${C.panel};border-radius:16px;`, `bgcolor="${C.panel}"`)}<tr><td class="card" style="padding:22px 24px 24px;">${kicker}
<h2 style="margin:8px 0 6px;${SERIF}font-size:25px;line-height:32px;font-weight:bold;color:${C.plum};">${esc(r.heading || r.policyTitle)}</h2>
${r.scenario ? paras(r.scenario) : r.question ? p(esc(r.question)) : ""}
${r.scenario && r.question ? p(esc(r.question), "margin-top:10px;font-weight:bold;") : ""}
${r.changeSummary ? p(`<strong>What changed:</strong> ${lines(r.changeSummary).join("<br>")}`, "margin-top:10px;font-size:15px;line-height:23px;") : ""}
${many ? p(esc(purposeLine(r)), `margin-top:12px;font-size:14px;line-height:21px;color:${C.muted};`) : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-spacing:0;margin-top:18px;width:100%;"><tr><td class="stack" valign="middle" style="padding:0 18px 0 0;width:1%;white-space:nowrap;">${button(href, "Read and sign")}</td><td class="stack side" valign="middle" style="${SANS}font-size:14px;line-height:21px;color:${C.muted};">${esc(purposeLine(r))}</td></tr></table>`}
</td></tr></table></td></tr>`;
  };
  const html = rs.map(card).join("") + (many ? `<tr><td style="padding:18px 0 0;">${button(linkHref(token, null, base), `Read and sign (${rs.length})`)}</td></tr>` : "");
  const text = rs
    .map((r) => [`${r.policyTitle.toUpperCase()} · ${range(r.opensOn, r.dueOn)}`, r.heading, r.scenario, r.question, r.changeSummary && `What changed: ${r.changeSummary}`, purposeLine(r), many ? "" : `Read and sign: ${linkHref(token, r.assignmentId, base)}`].filter(Boolean).join("\n"))
    .concat(many ? [`Read and sign (${rs.length}): ${linkHref(token, null, base)}`] : [])
    .join("\n\n");
  return { html, text };
}

const dateTitle = (i: CopyItem) => `${i.title}${i.observedOn && i.observedOn !== i.startsOn ? ` · Observed on ${weekdayLong(i.observedOn)}` : ""}`;
const dateNotes = (i: CopyItem) => [i.body, i.prep && `Prepare: ${i.prep}`, [i.lead && `Lead: ${i.lead}`, i.deadline && `ready by ${weekday(i.deadline)}`].filter(Boolean).join(", ").replace(/^ready/, "Ready")].filter(Boolean) as string[];
const when = (i: CopyItem) => (i.startsOn ? (i.endsOn && i.endsOn !== i.startsOn ? range(i.startsOn, i.endsOn, true) : weekday(i.startsOn)) : "");

export function dateHeading(items: CopyItem[], month: string): string {
  const next = addMonth(month);
  return items.length && items.every((i) => (i.startsOn ?? "") >= next) ? `Looking ahead to ${monthName(next)}` : SECTION_LABEL.date;
}

/** Sections in the order the editor put them. Empty ones never show. */
export function sectionOrder(items: Pick<CopyItem, "section">[]): Section[] {
  return Array.from(new Set(items.map((i) => i.section)));
}

export function renderStaffUpdate(copy: StaffCopy, o: { base?: string; assetBase?: string; preview?: boolean; test?: boolean; token?: string } = {}): Rendered {
  const base = (o.base ?? APP_URL).replace(/\/$/, ""), assets = assetBaseOf(o.assetBase), e = copy.edition;
  const reviews = rounds(copy, base, o.token ?? SAMPLE_LINK);
  const html: string[] = [], text: string[] = [];
  for (const [n, s] of sectionOrder(copy.items).entries()) {
    const items = copy.items.filter((i) => i.section === s);
    if (s === "date") {
      const title = dateHeading(items, e.month), sorted = [...items].sort((a, b) => (a.startsOn ?? "9").localeCompare(b.startsOn ?? "9"));
      html.push(block(`${h2(title)}${tb()}${sorted.map((i, k) => `<tr><td class="stack when" valign="top" width="120" style="width:120px;padding:${k ? 18 : 2}px 10px 0 0;${SANS}font-size:15px;line-height:24px;font-weight:bold;color:${C.purple};">${esc(when(i))}</td><td class="stack what" valign="top" style="padding:${k ? 18 : 2}px 0 0;">${p(esc(dateTitle(i)), `font-weight:bold;color:${C.ink};`)}${dateNotes(i).map((t) => paras(t, `font-size:15px;line-height:23px;color:${C.muted};`)).join("")}</td></tr>`).join("")}</table>`, n > 0));
      text.push([title.toUpperCase(), ...sorted.map((i) => [`${when(i)}  ${dateTitle(i)}`, ...dateNotes(i)].join("\n"))].join("\n\n"));
    } else {
      html.push(block(`${s === "extra" && items.length === 1 && items[0].title ? "" : h2(SECTION_LABEL[s])}${items.map((i, k) => `<div${k ? ' style="margin-top:14px;"' : ""}>${i.title ? (s === "extra" && items.length === 1 ? h2(i.title) : p(esc(i.title), `font-weight:bold;color:${C.ink};margin-bottom:2px;`)) : ""}${paras(i.body)}${i.startsOn && s === "need" ? p(`From ${esc(weekdayLong(i.startsOn))}`, `font-size:14px;color:${C.muted};margin-top:2px;`) : ""}</div>`).join("")}`, n > 0));
      text.push([SECTION_LABEL[s].toUpperCase(), ...items.map((i) => [i.title, i.body, i.startsOn && s === "need" ? `From ${weekdayLong(i.startsOn)}` : ""].filter(Boolean).join("\n"))].join("\n\n"));
    }
  }
  const page = linkHref(o.token ?? SAMPLE_LINK, null, base), lead = e.replyLead?.name.split(" ")[0];
  const reply = lead ? `Want to tell us something? Reply privately to ${lead}` : "";
  const subject = `${o.test ? "[Test] " : ""}${e.subject}`;
  const label = e.kind === "correction" ? "Correction" : "Team update";
  const body = `<!doctype html>
<html lang="en-NZ"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="format-detection" content="telephone=no,date=no,address=no"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
<!--[if mso]><style>p,h1,h2,td,a,span{font-family:Arial,sans-serif!important}</style><![endif]-->
<!--[if !mso]><!--><style>@font-face{font-family:'DM Sans';font-weight:400;src:url(${assets}/dm-sans-400.woff) format('woff')}@font-face{font-family:'DM Sans';font-weight:700;src:url(${assets}/dm-sans-700.woff) format('woff')}</style><!--<![endif]-->
<style>body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}table,td{mso-table-lspace:0;mso-table-rspace:0}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
@media only screen and (max-width:540px){.outer{padding:0!important}.wrap{border-radius:0!important;border-left:0!important;border-right:0!important}.pad{padding:24px 20px 28px!important}.hero{padding:26px 20px 74px!important;background-position:62% 100%!important}.t1{font-size:28px!important;line-height:34px!important}.t2{font-size:36px!important;line-height:42px!important}.card{padding:20px 18px 22px!important}.stack{display:block!important;width:auto!important;text-align:left!important;white-space:normal!important}.btn{width:100%!important}.side{padding-top:12px!important}.when{padding-bottom:0!important}.what{padding-top:0!important}}</style></head>
<body style="margin:0;padding:0;background:${BRAND.canvas};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(e.preheader || e.intro.slice(0, 110))}${"&#847;&zwnj;&nbsp;".repeat(30)}</div>
${tb(`background:${BRAND.canvas};`, `bgcolor="${BRAND.canvas}"`)}<tr><td align="center" class="outer" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${tb(`max-width:600px;background:#ffffff;border:1px solid ${C.line};border-radius:18px;overflow:hidden;table-layout:fixed;`, 'class="wrap" bgcolor="#ffffff"')}
<tr><td class="hero" bgcolor="${C.head}" background="${assets}/coast-staff.png" style="background:${C.head} url(${assets}/coast-staff.png) no-repeat right bottom;background-size:cover;padding:28px 32px 60px;">
<p style="margin:0 0 8px;${SANS}font-size:12px;line-height:18px;font-weight:bold;letter-spacing:1.3px;text-transform:uppercase;color:${C.purple};">${esc(monthYear(e.month))} &nbsp;/&nbsp; ${label}</p>
<h1 style="margin:0;color:${C.plum};"><span class="t1" style="display:block;${SERIF}font-size:31px;line-height:38px;font-weight:normal;">This month at</span><span class="t2" style="display:block;${SERIF}font-size:41px;line-height:48px;font-weight:bold;">Beach Kids</span></h1></td></tr>
<tr><td class="pad" style="padding:28px 32px 30px;">
${tb()}
${o.test ? `<tr><td style="padding:0 0 18px;">${p("This is a test with sample details. It hasn't gone to staff, and its links only open a sample page.", `background:#FFF0CD;border-radius:10px;padding:10px 14px;font-size:14px;line-height:21px;`)}</td></tr>` : ""}
<tr><td>${p(esc(e.greeting), `font-size:18px;line-height:26px;font-weight:bold;color:${C.ink};margin-bottom:6px;`)}${paras(e.intro)}</td></tr>
${reviews.html}${html.join("")}
<tr><td style="padding:26px 0 0;">${tb(`border-top:1px solid ${C.line};`)}<tr><td style="padding:22px 0 0;">${reply ? p(`${esc(reply)} <a href="${esc(`${page}#say`)}" style="color:${C.purple};font-weight:bold;">on your own page</a>.`, `font-size:15px;line-height:23px;color:${C.muted};margin-bottom:14px;`) : ""}${p(esc(e.signoff))}${p(esc(e.signoffNames), `font-weight:bold;color:${C.ink};`)}</td></tr></table></td></tr>
</table></td></tr></table>
${tb("max-width:600px;")}<tr><td align="center" style="padding:16px 20px 4px;${SANS}font-size:13px;line-height:20px;color:${BRAND.muted};">Sent privately to you by Beach Kids Waihī with Earlydesk.${reviews.html || reply ? "<br>The links in this email are just for you, so please don't forward it." : ""}</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  const plain = [`${monthYear(e.month)} / ${label}\nThis month at Beach Kids`, o.test && "This is a test with sample details. It hasn't gone to staff.", e.greeting, e.intro, reviews.text, ...text, reply && `${reply}: ${page}#say`, `${e.signoff}\n${e.signoffNames}`.trim(), (reviews.text || reply) && "The links in this email are just for you, so please don't forward it."].filter(Boolean).join("\n\n");
  return { subject, preheader: e.preheader, html: body, text: plain };
}

export type NoticeCopy = { person: { name: string }; reviews?: Array<{ assignmentId: string; policyTitle: string; version: number; purpose: string; opensOn?: string; dueOn: string; minutes: number | null }> };

/** A short private email: a reminder, a newer version to read, or a reply waiting. The subject never says what it's about, and a reply's words never leave Earlydesk. */
export function renderNotice(kind: "reminder" | "review" | "reply", c: NoticeCopy, token: string, o: { base?: string } = {}): Rendered {
  const base = o.base ?? APP_URL, r = c.reviews?.[0], first = c.person.name.split(" ")[0];
  const what = r ? `${r.policyTitle} (${r.purpose === "draft_review" ? "draft, " : ""}version ${r.version})` : "", mins = r?.minutes ? ` It takes about ${r.minutes} minutes.` : "";
  const subject = kind === "reply" ? "You have a private reply from Beach Kids" : kind === "review" ? "Something new to read from Beach Kids" : "A reminder from Beach Kids";
  const main = kind === "reply" ? "There's a private reply waiting for you. Only you and the person who wrote it, and anyone they've told you about, can read it." : kind === "review" ? `There's a newer version of a policy you've been asked about: ${what}. Could you read and sign it by ${weekdayLong(r!.dueOn)}?${mins}` : `When you get a quiet moment on shift, could you read ${what} and sign by ${weekdayLong(r!.dueOn)}?${mins}`;
  const more = kind === "reply" ? "The link lasts 30 days and is just for you, so please don't forward this email." : "You can also ask a question or ask for a private kōrero there. The link is just for you, so please don't forward this email.";
  const label = kind === "reply" ? "Read the reply" : "Read and sign", href = linkHref(token, r?.assignmentId, base);
  const html = `<!doctype html><html lang="en-NZ"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;padding:0;background:${BRAND.canvas};">${tb("", `bgcolor="${BRAND.canvas}"`)}<tr><td align="center" style="padding:24px 12px;">${tb(`max-width:560px;background:#ffffff;border:1px solid ${C.line};border-radius:18px;`, 'bgcolor="#ffffff"')}<tr><td style="padding:28px 24px;">${p(`Kia ora ${esc(first)},`, `font-size:18px;font-weight:bold;color:${C.ink};margin-bottom:8px;`)}${p(esc(main))}<div style="padding:18px 0;">${button(href, label)}</div>${p(esc(more), `font-size:15px;line-height:23px;color:${C.muted};`)}${p("Ngā mihi,<br><strong>Beach Kids Waihī</strong>", "margin-top:16px;")}</td></tr></table></td></tr></table></body></html>`;
  return { subject, preheader: "", html, text: [`Kia ora ${first},`, main, `${label}: ${href}`, more, "Ngā mihi,\nBeach Kids Waihī"].join("\n\n") };
}

/** About how long the update takes to read (200 words a minute), not counting the policies. */
export function readingMinutes(text: string): number {
  return Math.max(1, Math.round(text.replace(/https?:\S+/g, "").split(/\s+/).filter(Boolean).length / 200));
}
