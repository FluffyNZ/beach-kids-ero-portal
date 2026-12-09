// Building the emails Earlydesk sends from the Business Inbox, and working
// out who a reply goes to. Pure functions — no network — so they can be
// tested on their own.

import { addressesIn, parseFrom } from "@/lib/inbox/view";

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
  const textPart = ['Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", wrap76(utf8ToBase64(m.text.replace(/\r?\n/g, "\r\n")))].join("\r\n");
  const atts = m.attachments ?? [];
  if (!atts.length) return [...headers, textPart].join("\r\n");
  const b = m.boundary ?? `earlydesk-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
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
