// Building the emails Earlydesk sends from the Business Inbox, and working
// out who a reply goes to. Pure functions — no network — so they can be
// tested on their own.

import { addressesIn, parseFrom } from "@/lib/inbox/view";
import { BRAND, FONT_STACK, esc } from "@/lib/email/brand";

/** Header values can't contain line breaks (that would let text in a
 * subject add extra headers). */
function oneLine(v: string): string {
  return v.replace(/[\r\n]+/g, " ").trim();
}

function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** RFC 2047 encoded word for headers with non-ASCII text (e.g. "Kōhanga"). */
export function encodeHeaderText(v: string): string {
  const t = oneLine(v);
  return /^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${utf8ToBase64(t)}?=`;
}

/** `Name <email>` with the name quoted/encoded as needed. */
export function formatAddress(email: string, name?: string | null): string {
  const e = oneLine(email);
  const n = oneLine(name ?? "");
  if (!n || n.toLowerCase() === e.toLowerCase()) return e;
  if (!/^[\x20-\x7e]*$/.test(n)) return `${encodeHeaderText(n)} <${e}>`;
  return `"${n.replace(/["\\]/g, "\\$&")}" <${e}>`;
}

function wrap76(b64: string): string {
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

export type MimeAttachment = { filename: string; mimeType: string; base64: string };

export type MimeInput = {
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  /** The HTML version. When given, the email carries both (multipart/alternative), so every app shows the best one it can. */
  html?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  attachments?: MimeAttachment[];
  boundary?: string;
};

/** A complete RFC 5322 message, plain text (UTF-8), with optional
 * attachments. */
export function buildMime(m: MimeInput): string {
  const headers = [
    `From: ${oneLine(m.from)}`,
    `To: ${m.to.map(oneLine).join(", ")}`,
    ...(m.cc.length ? [`Cc: ${m.cc.map(oneLine).join(", ")}`] : []),
    ...(m.bcc.length ? [`Bcc: ${m.bcc.map(oneLine).join(", ")}`] : []),
    `Subject: ${encodeHeaderText(m.subject)}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${oneLine(m.inReplyTo)}`] : []),
    ...(m.references ? [`References: ${oneLine(m.references)}`] : []),
    "MIME-Version: 1.0",
  ];
  const plainPart = ['Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", wrap76(utf8ToBase64(m.text.replace(/\r?\n/g, "\r\n")))].join("\r\n");
  const b = m.boundary ?? `earlydesk-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  // Text and HTML together: plain text first, HTML last (the one apps prefer).
  const textPart = m.html
    ? [
        `Content-Type: multipart/alternative; boundary="alt-${b}"`,
        "",
        `--alt-${b}`,
        plainPart,
        `--alt-${b}`,
        ['Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", wrap76(utf8ToBase64(m.html.replace(/\r?\n/g, "\r\n")))].join("\r\n"),
        `--alt-${b}--`,
      ].join("\r\n")
    : plainPart;
  const atts = m.attachments ?? [];
  if (!atts.length) return [...headers, textPart].join("\r\n");
  const parts = [
    `--${b}\r\n${textPart}`,
    ...atts.map((a) => {
      const name = encodeHeaderText(a.filename.replace(/["\\]/g, "_"));
      return [
        `--${b}`,
        `Content-Type: ${oneLine(a.mimeType) || "application/octet-stream"}; name="${name}"`,
        `Content-Disposition: attachment; filename="${name}"`,
        "Content-Transfer-Encoding: base64",
        "",
        wrap76(a.base64),
      ].join("\r\n");
    }),
    `--${b}--`,
  ];
  return [...headers, `Content-Type: multipart/mixed; boundary="${b}"`, "", parts.join("\r\n")].join("\r\n");
}

/** Gmail's API wants the message base64url-encoded. */
export function toBase64Url(raw: string): string {
  return utf8ToBase64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Splits "a@x.nz, Bo <b@y.nz>; c@z.nz" into addresses. Returns the bad
 * entries too, so the form can say which one is wrong. */
export function parseRecipients(input: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [];
  const bad: string[] = [];
  const pieces = (input ?? "").split(/[,;\n]+(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((s) => s.trim()).filter(Boolean);
  for (const p of pieces) {
    const { name, email } = parseFrom(p);
    if (/^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[^\s@<>(),;:"\[\]]+$/.test(email)) ok.push(formatAddress(email, name === email ? null : name));
    else bad.push(p);
  }
  return { ok, bad };
}

export function replySubject(subject: string): string {
  const s = subject.trim();
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

export function forwardSubject(subject: string): string {
  const s = subject.trim();
  return /^(fwd?|fw):/i.test(s) ? s : `Fwd: ${s}`;
}

/** Who a reply / reply all goes to, given the message being answered and
 * the mailbox's own addresses (which are never copied back in). */
export function replyRecipients(
  original: { from: string; to: string; cc: string; replyTo: string; sentByUs: boolean },
  own: string[],
  all: boolean
): { to: string[]; cc: string[] } {
  const mine = new Set(own.map((a) => a.toLowerCase()));
  const uniq = (list: string[]) => Array.from(new Set(list.map((a) => a.toLowerCase()))).filter((a) => !mine.has(a));
  // Replying to something we sent goes back to the same people.
  const primary = original.sentByUs ? addressesIn(original.to) : addressesIn(original.replyTo || original.from);
  const to = uniq(primary);
  if (!all) return { to, cc: [] };
  const others = uniq([...(original.sentByUs ? [] : addressesIn(original.to)), ...addressesIn(original.cc)]).filter((a) => !to.includes(a));
  return { to, cc: others };
}

/** "On Wed, 9 Dec 2026, 1:00 pm, Parent One wrote:" + the text, quoted. */
export function quoteText(text: string, who: string, when: string): string {
  const quoted = text
    .replace(/\r\n/g, "\n")
    .trimEnd()
    .split("\n")
    .map((l) => (l.startsWith(">") ? `>${l}` : `> ${l}`))
    .join("\n");
  return `On ${when}, ${who} wrote:\n${quoted}`;
}

export function forwardBlock(o: { from: string; to: string; cc: string; when: string; subject: string; text: string }): string {
  return [
    "---------- Forwarded message ---------",
    `From: ${o.from}`,
    `Date: ${o.when}`,
    `Subject: ${o.subject}`,
    `To: ${o.to}`,
    ...(o.cc ? [`Cc: ${o.cc}`] : []),
    "",
    o.text.trimEnd(),
  ].join("\n");
}

/** Plain text from an HTML email, for quoting in a reply or forward. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// HTML emails from the Business Inbox (signatures stage 2)
// ---------------------------------------------------------------------------

const LINKABLE = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])|([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/** A line of typed text as HTML: escaped, with web and email addresses made into links. */
function lineToHtml(line: string): string {
  let out = "";
  let last = 0;
  for (const m of Array.from(line.matchAll(LINKABLE))) {
    const at = m.index ?? 0;
    out += esc(line.slice(last, at));
    const t = m[0];
    const href = m[1] ? t : `mailto:${t}`;
    out += `<a href="${esc(href)}" style="color:${BRAND.lilacInk};">${esc(t)}</a>`;
    last = at + t.length;
  }
  return out + esc(line.slice(last));
}

/** Typed text as email HTML: a paragraph per blank-line break, line breaks kept, links made clickable. */
export function textToHtml(text: string, css = ""): string {
  const paras = (text ?? "").replace(/\r\n/g, "\n").replace(/\s+$/, "").split(/\n{2,}/).filter((p) => p.trim() !== "");
  return paras.map((p) => `<p style="margin:0 0 14px;${css}">${p.split("\n").map(lineToHtml).join("<br>")}</p>`).join("");
}

const QUOTE_BOX = "margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex;";
const ATTR = `font-size:13px;line-height:19px;color:${BRAND.muted};`;
const QUOTE_FONT = `font-family:${FONT_STACK};font-size:14px;line-height:21px;color:${BRAND.charcoal};`;

/**
 * The quoted email (reply) or forwarded message, in the shape Gmail and
 * Outlook recognise (class "gmail_quote"), so they can fold it away.
 * `quote` is the plain text Earlydesk drafted: "On …, … wrote:" then "> "
 * lines, or the "Forwarded message" block.
 */
export function quoteToHtml(quote: string, kind: "reply" | "reply_all" | "forward" | "send"): string {
  const q = (quote ?? "").replace(/\r\n/g, "\n").trim();
  if (!q || kind === "send") return "";
  const lines = q.split("\n");
  if (kind === "forward") {
    const blank = lines.findIndex((l) => l.trim() === "");
    const head = blank === -1 ? lines : lines.slice(0, blank);
    const body = blank === -1 ? "" : lines.slice(blank + 1).join("\n");
    return `<div class="gmail_quote" style="margin:20px 0 0;${QUOTE_FONT}"><div class="gmail_attr" style="${ATTR}">${head.map((l) => esc(l)).join("<br>")}</div><div style="padding-top:12px;">${textToHtml(body)}</div></div>`;
  }
  const header = /wrote:\s*$/.test(lines[0] ?? "") ? lines.shift()! : null;
  const body = lines.map((l) => l.replace(/^> ?/, "")).join("\n");
  return `<div class="gmail_quote" style="margin:20px 0 0;${QUOTE_FONT}">${header ? `<div class="gmail_attr" style="${ATTR}margin:0 0 6px;">${esc(header)}</div>` : ""}<blockquote class="gmail_quote" style="${QUOTE_BOX}">${quotedToHtml(body)}</blockquote></div>`;
}

/** Earlier replies quoted inside the quote ("> " lines) become nested quote boxes. */
function quotedToHtml(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let buf: string[] = [];
  let inner: string[] = [];
  const flush = () => {
    if (buf.length) out.push(textToHtml(buf.join("\n")));
    buf = [];
  };
  const flushInner = () => {
    if (inner.length) out.push(`<blockquote style="${QUOTE_BOX}">${quotedToHtml(inner.join("\n"))}</blockquote>`);
    inner = [];
  };
  for (const l of lines) {
    if (/^>/.test(l)) {
      flush();
      inner.push(l.replace(/^> ?/, ""));
    } else {
      flushInner();
      buf.push(l);
    }
  }
  flush();
  flushInner();
  return out.join("");
}

export type EmailParts = { text: string; html: string };

/**
 * The email as sent: the message, then the signature, then the quoted email
 * or forwarded message, as plain text and as HTML. Branded family emails
 * (invoices, statements, newsletters…) are built elsewhere and never pass
 * through here, so they can't gain a signature.
 */
export function composeEmailParts(o: { body: string; signature: { html: string; text: string } | null; quote: string; kind: "send" | "reply" | "reply_all" | "forward" }): EmailParts {
  const body = (o.body ?? "").replace(/\r\n/g, "\n").replace(/\s+$/, "");
  const quote = o.kind === "send" ? "" : (o.quote ?? "").replace(/\r\n/g, "\n").trim();
  const sigText = o.signature?.text?.trim() ? o.signature.text.trim() : "";
  const text = [body, sigText, quote].filter(Boolean).join("\n\n");
  const html = [
    `<div dir="ltr" style="font-family:${FONT_STACK};font-size:15px;line-height:22px;color:${BRAND.charcoal};">`,
    textToHtml(body),
    o.signature?.html ?? "",
    "</div>",
    quoteToHtml(quote, o.kind),
  ].join("");
  return { text, html };
}
