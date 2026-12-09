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

export type BodyParts = {
  html: GmailPart | null;
  text: GmailPart | null;
  attachments: Array<{ filename: string; mimeType: string; size: number }>;
};

/** The readable body (HTML preferred, else plain text) and the list of
 * attachments, from a message's MIME tree. */
export function collectParts(payload: GmailPart | undefined): BodyParts {
  const out: BodyParts = { html: null, text: null, attachments: [] };
  const walk = (p: GmailPart | undefined) => {
    if (!p) return;
    const type = (p.mimeType ?? "").toLowerCase();
    if (isAttachment(p)) {
      if (p.filename) out.attachments.push({ filename: p.filename, mimeType: type || "application/octet-stream", size: p.body?.size ?? 0 });
      return;
    }
    if (type === "text/html" && !out.html) out.html = p;
    else if (type === "text/plain" && !out.text) out.text = p;
    for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  return out;
}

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
export function prepareEmailHtml(html: string, opts: { showImages: boolean }): string {
  let h = html;
  h = h.replace(/<!doctype[^>]*>/gi, "");
  h = h.replace(/<(script|iframe|frame|frameset|object|embed|applet|form|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  h = h.replace(/<(script|iframe|frame|object|embed|applet|form|base|link)\b[^>]*>/gi, "");
  h = h.replace(/<meta\b[^>]*>/gi, "");
  const styles = (h.match(/<style\b[\s\S]*?<\/style\s*>/gi) ?? []).join("\n");
  const bodyMatch = h.match(/<body\b[^>]*>([\s\S]*?)(<\/body\s*>|$)/i);
  let body = bodyMatch ? bodyMatch[1] : h.replace(/<head\b[\s\S]*?<\/head\s*>/i, "").replace(/<\/?html\b[^>]*>/gi, "");
  body = body.replace(/<style\b[\s\S]*?<\/style\s*>/gi, "");
  const img = opts.showImages ? "data: https:" : "data:";
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src ${img}; font-src data:; form-action 'none'`;
  return [
    "<!doctype html><html><head>",
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    '<meta charset="utf-8"><base target="_blank">',
    "<style>html,body{margin:0;padding:0}body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.5;color:#2b2b2b;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}</style>",
    // Blocked remote images would show as broken-image icons; hide them.
    opts.showImages ? "" : '<style>img[src^="http:" i],img[src^="https:" i],img[src^="//"]{display:none!important}</style>',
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
