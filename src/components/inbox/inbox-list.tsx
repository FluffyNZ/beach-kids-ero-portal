import Link from "next/link";
import { INBOX_HREF, inboxThreadHref } from "@/lib/email/routes";
import { OriginLink } from "@/components/email/shell/back-link";
import { listInboxThreads } from "@/lib/data/inbox";
import { InboxNotice } from "@/components/inbox/inbox-notice";
import { InboxAutoRefresh, InboxSyncedNote } from "@/components/inbox/inbox-live-bits";
import { TrashedNotice } from "@/components/inbox/list-notices";
import { ExternalLinkIcon } from "@/components/icons";
import { gmailInboxUrl, inboxFullTime, inboxTime, type InboxFilter } from "@/lib/inbox/view";
import { cn } from "@/lib/utils";

// Business Inbox: the shared view of the connected Beach Kids mailbox,
// newest conversations first, with All / Unread / Sent. Not available (404)
// to logins without inbox access.
const DONE: Record<string, string> = {
  archived: "Conversation archived. It's still in Gmail's All Mail.",
  unread: "Marked as unread.",
  restored: "Restored to the Inbox.",
  trashed: "Conversation moved to Trash.",
};

/** The Business Inbox list: Inbox (All, Unread) or Sent. Used by Email →
 * Inbox and Email → Sent (Business Inbox). Null when the person has no
 * inbox access (the page then 404s). */
export async function InboxList({ searchParams, sentView = false }: { searchParams: { filter?: string; after?: string; trashed?: string; done?: string }; sentView?: boolean }) {
  const filter: InboxFilter = sentView ? "sent" : searchParams.filter === "unread" ? "unread" : "all";
  const base = sentView ? "/email/sent?source=inbox" : INBOX_HREF;
  const withParams = (p: Record<string, string>) => {
    const q = new URLSearchParams(p).toString();
    return q ? `${base}${base.includes("?") ? "&" : "?"}${q}` : base;
  };
  const trashed = typeof searchParams.trashed === "string" && /^[0-9a-f-]{36}$/i.test(searchParams.trashed) ? searchParams.trashed : null;
  const done = typeof searchParams.done === "string" ? DONE[searchParams.done] ?? null : null;
  const after = typeof searchParams.after === "string" && /^[A-Za-z0-9_\-]{1,200}$/.test(searchParams.after) ? searchParams.after : null;
  const result = await listInboxThreads(filter, after);
  if (!result) return null;
  const { status, items, nextPageToken, error } = result;
  const ok = status.state === "ok";
  const tab = (f: InboxFilter, label: string) => (
    <Link
      href={f === "all" ? INBOX_HREF : `${INBOX_HREF}?filter=${f}`}
      aria-current={filter === f ? "page" : undefined}
      className={cn(
        "inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium",
        filter === f ? "border-lilac-200 bg-lilac-100 text-charcoal" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
      )}
    >
      {label}
      {f === "unread" && ok && status.unreadCount > 0 && (
        <span className="rounded-full bg-status-action px-1.5 text-[11px] font-semibold text-white">{status.unreadCapped ? "99+" : status.unreadCount}</span>
      )}
    </Link>
  );

  return (
    <div className="flex w-full flex-col gap-5" data-inbox-list={filter}>
      <InboxAutoRefresh />
      {status.email && (
        <div className="flex flex-wrap items-center justify-between gap-3" data-inbox-mailbox>
          <p className="min-w-0 text-sm text-charcoal/70">
            Business Inbox · <span className="break-all font-medium text-charcoal">{status.email}</span>
            {status.viewLabel ? ` · ${status.viewLabel}` : ""}
          </p>
          <a href={gmailInboxUrl(status.email)} target="_blank" rel="noopener noreferrer" className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 md:min-h-0">
            Open Gmail <ExternalLinkIcon className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {!ok ? (
        <div className="card overflow-hidden">
          <InboxNotice status={status} bordered={false} />
        </div>
      ) : (
        <>
          {trashed && <TrashedNotice undoId={trashed} />}
          {done && !trashed && (
            <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-done>
              {done}
            </p>
          )}
          {!status.canChange && (
            <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-charcoal" data-read-only>
              Connected read-only — replying, archiving and Trash happen in Gmail for now.{" "}
              {status.canManage ? (
                <a href="/api/inbox/google/connect" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  Reconnect with Google to allow them here
                </a>
              ) : (
                "An admin can reconnect the mailbox to allow them here."
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {sentView ? (
              <span />
            ) : (
              <nav aria-label="Show" className="flex gap-2">
                {tab("all", "All")}
                {tab("unread", "Unread")}
                <Link href="/email/sent?source=inbox" className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-charcoal/15 bg-white px-3.5 text-sm font-medium text-charcoal hover:bg-lilac-50">
                  Gmail Sent
                </Link>
              </nav>
            )}
            <InboxSyncedNote fallback={status.lastSyncedAt} />
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-status-attention/30 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
              {error} Try again in a minute, or open Gmail.
            </p>
          )}

          <div className="card overflow-hidden">
            {items.length === 0 && !error ? (
              <p className="px-5 py-6 text-sm text-charcoal/70" data-inbox-empty>
                {filter === "unread" ? "No unread emails." : filter === "sent" ? "Nothing sent yet." : "No emails in the shared inbox."}
              </p>
            ) : (
              <ul aria-label="Conversations" className="divide-y divide-charcoal/10">
                {items.map((m) => (
                  <li key={m.threadId} data-inbox-row={m.threadId} data-unread={m.unread ? "1" : "0"}>
                    <OriginLink href={inboxThreadHref(m.threadId, filter === "all" ? undefined : filter)} prefetch={false} className="flex gap-3 px-4 py-3 hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5">
                      <span aria-hidden="true" className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", m.unread ? "bg-lilac-400" : "bg-transparent")} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className={cn("truncate text-sm text-charcoal", m.unread ? "font-semibold" : "font-medium")} title={m.fromEmail}>
                            {filter === "sent" && m.toLabel ? `To: ${m.toLabel}` : m.fromName}
                            {m.messageCount > 1 && <span className="ml-1.5 font-normal text-charcoal/70">{m.messageCount}</span>}
                          </span>
                          <time dateTime={m.at} title={inboxFullTime(m.at)} className="shrink-0 text-xs text-charcoal/70">
                            {inboxTime(m.at)}
                          </time>
                        </span>
                        <span className={cn("block truncate text-sm", m.unread ? "font-medium text-charcoal" : "text-charcoal/80")}>
                          {m.unread && <span className="sr-only">Unread: </span>}
                          {m.subject}
                        </span>
                      </span>
                    </OriginLink>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {(after || nextPageToken) && (
            <nav aria-label="More conversations" className="flex justify-between gap-3 text-sm">
              {after ? (
                <Link href={withParams(filter === "unread" ? { filter } : {})} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  ← Newest
                </Link>
              ) : (
                <span />
              )}
              {nextPageToken && (
                <Link
                  href={withParams({ ...(filter === "unread" ? { filter } : {}), after: nextPageToken })}
                  className="font-medium text-lilac-700 underline-offset-4 hover:underline"
                >
                  Older →
                </Link>
              )}
            </nav>
          )}

          <p className="text-xs text-charcoal/70">
            Opening a conversation marks it read in Gmail; this list, the Home card and the counts don&apos;t. Changes made in Gmail show here within 30 seconds.
          </p>
        </>
      )}
    </div>
  );
}
