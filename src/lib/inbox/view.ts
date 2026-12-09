// Pure helpers for the Business Inbox: which Gmail messages belong in the
// shared view, how to ask Gmail for them, and how to read a message's
// headers and body. No network, no secrets — safe to unit test and to
// import anywhere.

export type InboxView =
  /** The connected mailbox is the centre's own (e.g. a dedicated Google
   * Workspace user): show its whole Inbox. */
  | { mode: "mailbox" }
  /** The centre address is an alias or forwards into someone's own work
   * inbox: only show messages sent to (or from) that address. */
  | { mode: "address"; address: string }
  /** Only messages carrying one Gmail label (e.g. a filter labels
   * everything for the centre "Beach Kids"). */
  | { mode: "label"; labelId: string; labelName: string };

export type InboxFilter = "all" | "unread" | "sent";

export type InboxSummaryItem = {
  threadId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  /** ISO time of the newest message in the shared view. */
  at: string;
  unread: boolean;
  messageCount: number;
  /** For a conversation that only has messages sent from the mailbox (the
   * Sent list): who it went to. */
  toLabel?: string | null;
};

export type InboxState =
  /** Google sign-in isn't set up on the server yet (env vars missing). */
  | "not_configured"
  /** The 0082 database update isn't in place yet. */
  | "not_ready"
  | "not_connected"
  /** Connected, but an admin hasn't confirmed which messages are shared. */
  | "needs_setup"
  /** Google stopped accepting the saved sign-in. */
  | "needs_reconnect"
  | "ok";

export type InboxStatus = {
  state: InboxState;
  /** The connected Google account. */
  email: string | null;
  /** What's in the shared view, in words — "Everything in the Inbox",
   * "Only emails to hello@…", "Only the label Beach Kids". */
  viewLabel: string | null;
  unreadCount: number;
  /** More unread conversations than were counted (shown as "99+"). */
  unreadCapped: boolean;
  recent: InboxSummaryItem[];
  lastSyncedAt: string | null;
  /** The last check failed for a passing reason (network, Google busy):
   * the numbers shown are from lastSyncedAt. */
  problem: string | null;
  /** Admin: may connect, reconnect, choose the view and grant access. */
  canManage: boolean;
  /** The connection allows sending and changes (gmail.modify). False for a
   * mailbox connected read-only before: an admin needs to reconnect. */
  canChange: boolean;
};

export const EMPTY_STATUS: Omit<InboxStatus, "state" | "canManage" | "canChange"> = {
  email: null,
  viewLabel: null,
  unreadCount: 0,
  unreadCapped: false,
  recent: [],
  lastSyncedAt: null,
  problem: null,
};

const EMAIL_RE = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[^\s@<>(),;:"\[\]]+$/;

/** Lower-cased address, or null if it isn't one. */
export function normaliseAddress(value: string | null | undefined): string | null {
  const v = (value ?? "").trim().toLowerCase();
  return EMAIL_RE.test(v) ? v : null;
}

export function viewDescription(view: InboxView): string {
  if (view.mode === "mailbox") return "Everything in the Inbox";
  if (view.mode === "address") return `Only emails to or from ${view.address}`;
  return `Only emails labelled “${view.labelName}”`;
}

/** Gmail threads.list parameters for the shared view. A thread is listed
 * when at least one of its messages matches. "sent" lists conversations
 * the mailbox has sent from (in the view's address/label). Archived and
 * trashed conversations drop out of All/Unread, as they do in Gmail's
 * Inbox. */
export function listParams(view: InboxView, filter: InboxFilter): { labelIds: string[]; q?: string } {
  if (filter === "sent") {
    if (view.mode === "label") return { labelIds: [view.labelId, "SENT"] };
    if (view.mode === "address") return { labelIds: ["SENT"], q: `from:"${view.address.replace(/"/g, "")}"` };
    return { labelIds: ["SENT"] };
  }
  const unread = filter === "unread" ? ["UNREAD"] : [];
  if (view.mode === "label") return { labelIds: [view.labelId, "INBOX", ...unread] };
  if (view.mode === "address") {
    const a = view.address.replace(/"/g, "");
    return { labelIds: ["INBOX", ...unread], q: `{to:"${a}" cc:"${a}" deliveredto:"${a}"}` };
  }
  return { labelIds: ["INBOX", ...unread] };
}

export type GmailHeader = { name: string; value: string };

export function headerMap(headers: GmailHeader[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of headers ?? []) {
    const k = h.name.toLowerCase();
    // Keep every Delivered-To (there can be several when mail is forwarded).
    out[k] = out[k] ? `${out[k]}, ${h.value}` : h.value;
  }
  return out;
}

/** Every address in a header like `"Doe, Jane" <jane@x.nz>, bob@y.nz`. */
export function addressesIn(value: string | undefined): string[] {
  if (!value) return [];
  const found = value.match(/[^\s<>,;:"'()\[\]]+@[^\s<>,;:"'()\[\]]+/g) ?? [];
  return found.map((a) => a.toLowerCase());
}

/** Whether one message belongs in the shared view. For an alias, a message
 * counts when the centre address is among its recipients (To, Cc,
 * Delivered-To, X-Original-To) or it was sent from that address. */
export function messageInView(view: InboxView, headers: Record<string, string>, labelIds: string[] | undefined): boolean {
  if (view.mode === "mailbox") return true;
  if (view.mode === "label") return (labelIds ?? []).includes(view.labelId);
  const want = view.address.toLowerCase();
  const fields = ["to", "cc", "delivered-to", "x-original-to", "from"];
  return fields.some((f) => addressesIn(headers[f]).includes(want));
}

/** `Jane Doe <jane@x.nz>` → { name: "Jane Doe", email: "jane@x.nz" }. */
export function parseFrom(value: string | undefined): { name: string; email: string } {
  const v = (value ?? "").trim();
  const angle = v.match(/^(.*)<([^>]+)>\s*$/);
  if (angle) {
    const email = angle[2].trim();
    const name = angle[1].trim().replace(/^"(.*)"$/, "$1").replace(/\\"/g, '"').trim();
    return { name: name || email, email };
  }
  return { name: v || "Unknown sender", email: v };
}

export function cleanSubject(value: string | undefined): string {
  const s = (value ?? "").replace(/\s+/g, " ").trim();
  return s || "(no subject)";
}

/** Gmail thread ids are hex. Anything else is refused before it reaches
 * Google. */
export function isThreadId(value: string): boolean {
  return /^[0-9a-f]{8,32}$/i.test(value);
}

/** Opens the conversation in Gmail, in the connected account (not
 * whichever Google account the viewer happens to be signed in to first). */
export function gmailThreadUrl(email: string | null, threadId: string): string {
  const who = email ? `?authuser=${encodeURIComponent(email)}` : "";
  return `https://mail.google.com/mail/u/${who}#all/${threadId}`;
}

export function gmailInboxUrl(email: string | null): string {
  const who = email ? `?authuser=${encodeURIComponent(email)}` : "";
  return `https://mail.google.com/mail/u/${who}#inbox`;
}

// ---------------------------------------------------------------------------
// Message bodies
// ---------------------------------------------------------------------------

export type GmailPart = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
};

/** base64url (Gmail's encoding) → text, honouring the part's charset. */
export function decodeBase64Url(data: string, charset = "utf-8"): string {
  const b64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try {
    return new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export function charsetOf(part: GmailPart): string {
  const ct = headerMap(part.headers)["content-type"] ?? "";
  const m = ct.match(/charset\s*=\s*"?([^";\s]+)"?/i);
  return m ? m[1] : "utf-8";
}

function isAttachment(part: GmailPart): boolean {
  if (part.filename) return true;
  const disp = headerMap(part.headers)["content-disposition"] ?? "";
  return /^\s*attachment/i.test(disp);
}

export type PartFile = {
  filename: string;
  mimeType: string;
  size: number;
  /** Gmail's id for this MIME part within the message (e.g. "1.2") — used
   * to fetch it through /api/inbox/attachment. */
  partId: string;
  /** Content-ID, for pictures built into the email (`<img src="cid:…">`). */
  contentId: string | null;
};

export type BodyParts = {
  html: GmailPart | null;
  text: GmailPart | null;
  /** Files attached to the email, plus pictures built into it. */
  files: PartFile[];
};

function contentIdOf(part: GmailPart): string | null {
  const cid = headerMap(part.headers)["content-id"];
  return cid ? cid.trim().replace(/^<|>$/g, "") : null;
}

/** The readable body (HTML preferred, else plain text) and the files, from
 * a message's MIME tree. */
export function collectParts(payload: GmailPart | undefined): BodyParts {
  const out: BodyParts = { html: null, text: null, files: [] };
  const walk = (p: GmailPart | undefined) => {
    if (!p) return;
    const type = (p.mimeType ?? "").toLowerCase();
    const cid = contentIdOf(p);
    // A file: has a name, says it's an attachment, or is a built-in picture.
    if (isAttachment(p) || (cid && type.startsWith("image/"))) {
      if (p.partId !== undefined && (p.body?.attachmentId || p.body?.data)) {
        out.files.push({
          filename: p.filename || (cid ? `${cid.split("@")[0]}.${type.split("/")[1] ?? "img"}` : "attachment"),
          mimeType: type || "application/octet-stream",
          size: p.body?.size ?? 0,
          partId: p.partId,
          contentId: cid,
        });
      }
      return;
    }
    if (type === "text/html" && !out.html) out.html = p;
    else if (type === "text/plain" && !out.text) out.text = p;
    for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  return out;
}

/** Content-IDs a message's HTML refers to (`src="cid:…"`). */
export function referencedCids(html: string): Set<string> {
  const out = new Set<string>();
  for (const m of Array.from(html.matchAll(/cid:([^"'\s)>]+)/gi))) {
    try {
      out.add(decodeURIComponent(m[1]).toLowerCase());
    } catch {
      out.add(m[1].toLowerCase());
    }
  }
  return out;
}

export function attachmentUrl(threadId: string, messageId: string, partId: string, mode: "inline" | "download"): string {
  return `/api/inbox/attachment?t=${encodeURIComponent(threadId)}&m=${encodeURIComponent(messageId)}&p=${encodeURIComponent(partId)}&${mode === "inline" ? "inline=1" : "download=1"}`;
}

/** Points the email's built-in pictures (`cid:…`) at Earlydesk's own
 * attachment address, so they load from the mailbox through Earlydesk. */
export function replaceCids(html: string, map: Map<string, string>): string {
  return html.replace(/cid:([^"'\s)>]+)/gi, (whole, id: string) => {
    let key = id.toLowerCase();
    try {
      key = decodeURIComponent(id).toLowerCase();
    } catch {
      /* use as is */
    }
    return map.get(key) ?? whole;
  });
}

/** Kinds Earlydesk will show in the browser; anything else only downloads. */
export const VIEWABLE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp", "image/bmp", "application/pdf"];

export function hasRemoteImages(html: string): boolean {
  return /<img\b[^>]*\bsrc\s*=\s*["']?\s*https?:/i.test(html) || /url\(\s*["']?\s*https?:/i.test(html);
}

/** Wraps an email's HTML for a sandboxed, script-free iframe:
 *  - scripts, frames, forms, <base> and meta refreshes are removed;
 *  - a Content-Security-Policy blocks everything except inline styles and
 *    embedded (data:) images — remote images (often tracking pixels) only
 *    load when someone chooses "Show images";
 *  - links open in a new tab.
 * The iframe itself has no allow-scripts, so nothing in an email can run. */
export function prepareEmailHtml(html: string, opts: { showImages: boolean; origin?: string }): string {
  let h = html;
  h = h.replace(/<!doctype[^>]*>/gi, "");
  h = h.replace(/<(script|iframe|frame|frameset|object|embed|applet|form|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  h = h.replace(/<(script|iframe|frame|object|embed|applet|form|base|link)\b[^>]*>/gi, "");
  h = h.replace(/<meta\b[^>]*>/gi, "");
  const styles = (h.match(/<style\b[\s\S]*?<\/style\s*>/gi) ?? []).join("\n");
  const bodyMatch = h.match(/<body\b[^>]*>([\s\S]*?)(<\/body\s*>|$)/i);
  let body = bodyMatch ? bodyMatch[1] : h.replace(/<head\b[\s\S]*?<\/head\s*>/i, "").replace(/<\/?html\b[^>]*>/gi, "");
  body = body.replace(/<style\b[\s\S]*?<\/style\s*>/gi, "");
  // Pictures built into the email load from Earlydesk's own attachment
  // address (only that path is allowed, nothing else on the site).
  const own = opts.origin ? ` ${opts.origin}/api/inbox/attachment` : "";
  if (opts.origin) body = body.replace(/(["'(])\/api\/inbox\/attachment\?/g, `$1${opts.origin}/api/inbox/attachment?`);
  const img = (opts.showImages ? "data: https:" : "data:") + own;
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src ${img}; font-src data:; form-action 'none'`;
  return [
    "<!doctype html><html><head>",
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    '<meta charset="utf-8"><base target="_blank">',
    "<style>html,body{margin:0;padding:0}body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.5;color:#2b2b2b;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}</style>",
    // Blocked remote images would show as broken-image icons; hide them.
    // Blocked internet pictures, and built-in ones that couldn't be found,
    // would show as broken-image icons with their file names; hide them.
    `<style>img[src^="cid:" i]{display:none!important}${opts.showImages ? "" : `img[src^="http:" i]:not([src^="${opts.origin ?? "-"}/api/inbox/attachment"]),img[src^="https:" i]:not([src^="${opts.origin ?? "-"}/api/inbox/attachment"]),img[src^="//"]{display:none!important}`}</style>`,
    styles,
    "</head><body>",
    body,
    "</body></html>",
  ].join("");
}

// ---------------------------------------------------------------------------
// Times, in NZ
// ---------------------------------------------------------------------------

const NZ = "Pacific/Auckland";
const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: NZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-NZ", { timeZone: NZ, hour: "numeric", minute: "2-digit" });
const weekdayFmt = new Intl.DateTimeFormat("en-NZ", { timeZone: NZ, weekday: "short" });
const dayMonthFmt = new Intl.DateTimeFormat("en-NZ", { timeZone: NZ, day: "numeric", month: "short" });
const fullFmt = new Intl.DateTimeFormat("en-NZ", { timeZone: NZ, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

function dayNumber(d: Date): number {
  const [y, m, day] = dayKeyFmt.format(d).split("-").map(Number);
  return Date.UTC(y, m - 1, day) / 86400000;
}

/** Short NZ time for lists: "9:42 am" today, "Yesterday", "Tue" this
 * week, otherwise "8 Dec" (with the year if it isn't this year). */
export function inboxTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diff = dayNumber(now) - dayNumber(d);
  if (diff <= 0) return timeFmt.format(d);
  if (diff === 1) return "Yesterday";
  if (diff < 7) return weekdayFmt.format(d);
  const sameYear = dayKeyFmt.format(d).slice(0, 4) === dayKeyFmt.format(now).slice(0, 4);
  return sameYear ? dayMonthFmt.format(d) : `${dayMonthFmt.format(d)} ${dayKeyFmt.format(d).slice(0, 4)}`;
}

/** Full NZ date and time, e.g. "Wed, 9 Dec 2026, 9:42 am". */
export function inboxFullTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : fullFmt.format(d);
}

/** "just now", "3 min ago", "at 9:42 am", "Tue 8 Dec, 9:42 am". */
export function syncedAgo(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "not yet";
  const d = new Date(iso);
  const secs = Math.round((now.getTime() - d.getTime()) / 1000);
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (dayNumber(now) === dayNumber(d)) return `at ${timeFmt.format(d)}`;
  return inboxFullTime(iso);
}
