// Where things live in Email (Email redesign, stage 2). Business Inbox is
// the first tab inside Email; the old /inbox addresses redirect here.

export const EMAIL_TABS = ["inbox", "drafts", "scheduled", "sent", "staff-update", "templates"] as const;
export type EmailTab = (typeof EMAIL_TABS)[number];

export const EMAIL_TAB_LABEL: Record<EmailTab, string> = {
  inbox: "Inbox",
  drafts: "Drafts",
  scheduled: "Scheduled",
  sent: "Sent",
  "staff-update": "Staff Update",
  templates: "Templates",
};

export const emailTabHref = (t: EmailTab) => `/email/${t}`;

export const INBOX_HREF = "/email/inbox";
export const INBOX_COMPOSE_HREF = "/email/inbox/compose";
/** One Business Inbox conversation. `from` says where Back goes (home, or a list). */
export const inboxThreadHref = (threadId: string, from?: "home" | "unread" | "sent") =>
  `/email/inbox/${encodeURIComponent(threadId)}${from ? `?from=${from}` : ""}`;

/** The list a conversation was opened from, for Back. */
export function inboxBackHref(from: string | undefined): { href: string; label: string } {
  if (from === "home") return { href: "/dashboard#new-emails", label: "Home" };
  if (from === "unread") return { href: `${INBOX_HREF}?filter=unread`, label: "Unread" };
  if (from === "sent") return { href: "/email/sent?source=inbox", label: "Sent" };
  return { href: INBOX_HREF, label: "Inbox" };
}

/** An old /inbox address, as its new place in Email. Only the known,
 * safe parameters are carried over; anything else is dropped. */
export function legacyInboxHref(path: string, params: Record<string, string | string[] | undefined>): string {
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const keep = new URLSearchParams();
  const filter = one("filter");
  if (filter === "unread") keep.set("filter", "unread");
  const after = one("after");
  if (after && /^[A-Za-z0-9_\-]{1,200}$/.test(after)) keep.set("after", after);
  const trashed = one("trashed");
  if (trashed && /^[0-9a-f-]{36}$/i.test(trashed)) keep.set("trashed", trashed);
  const done = one("done");
  if (done && /^(archived|unread|restored|trashed)$/.test(done)) keep.set("done", done);
  const sent = one("sent");
  if (sent === "1") keep.set("sent", "1");
  const q = keep.toString();
  if (path === "compose") return INBOX_COMPOSE_HREF;
  if (path && path !== "compose") {
    if (!/^[A-Za-z0-9_\-]{1,100}$/.test(path)) return INBOX_HREF;
    return `/email/inbox/${path}${q ? `?${q}` : ""}`;
  }
  // The old Sent filter now lives in Email → Sent, Business Inbox.
  if (filter === "sent") return `/email/sent?source=inbox${after ? `&after=${after}` : ""}`;
  return `${INBOX_HREF}${q ? `?${q}` : ""}`;
}
