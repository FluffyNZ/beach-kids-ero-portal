import Link from "next/link";
import { notFound } from "next/navigation";
import { listInboxThreads } from "@/lib/data/inbox";
import { PageHeader } from "@/components/ui/page-header";
import { InboxNotice } from "@/components/inbox/inbox-notice";
import { InboxAutoRefresh, InboxSyncedNote } from "@/components/inbox/inbox-live-bits";
import { ExternalLinkIcon } from "@/components/icons";
import { gmailInboxUrl, inboxFullTime, inboxTime, type InboxFilter } from "@/lib/inbox/view";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Business Inbox: the shared view of the connected Beach Kids mailbox,
// newest conversations first. Read-only — opening a conversation here does
// not mark it read in Gmail; replies are written in Gmail. Not available
// (404) to logins without inbox access.
export default async function InboxPage({ searchParams }: { searchParams: { filter?: string; after?: string } }) {
  const filter: InboxFilter = searchParams.filter === "unread" ? "unread" : "all";
  const after = typeof searchParams.after === "string" && /^[A-Za-z0-9_\-]{1,200}$/.test(searchParams.after) ? searchParams.after : null;
  const result = await listInboxThreads(filter, after);
  if (!result) notFound();
  const { status, items, nextPageToken, error } = result;
  const ok = status.state === "ok";
  const tab = (f: InboxFilter, label: string) => (
    <Link
      href={f === "unread" ? "/inbox?filter=unread" : "/inbox"}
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
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <InboxAutoRefresh />
      <PageHeader
        title="Business Inbox"
        description={status.email ? `${status.email}${status.viewLabel ? ` · ${status.viewLabel}` : ""}` : "The Beach Kids business mailbox, read-only."}
        actions={
          status.email ? (
            <a href={gmailInboxUrl(status.email)} target="_blank" rel="noopener noreferrer" className="btn-secondary inline-flex items-center gap-1.5">
              Open Gmail <ExternalLinkIcon className="h-3.5 w-3.5" />
            </a>
          ) : undefined
        }
      />

      {!ok ? (
        <div className="card overflow-hidden">
          <InboxNotice status={status} bordered={false} />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Show" className="flex gap-2">
              {tab("all", "All")}
              {tab("unread", "Unread")}
            </nav>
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
                {filter === "unread" ? "No unread emails." : "No emails in the shared inbox."}
              </p>
            ) : (
              <ul aria-label="Conversations" className="divide-y divide-charcoal/10">
                {items.map((m) => (
                  <li key={m.threadId} data-inbox-row={m.threadId} data-unread={m.unread ? "1" : "0"}>
                    <Link href={`/inbox/${m.threadId}`} className="flex gap-3 px-4 py-3 hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5">
                      <span aria-hidden="true" className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", m.unread ? "bg-lilac-400" : "bg-transparent")} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className={cn("truncate text-sm text-charcoal", m.unread ? "font-semibold" : "font-medium")} title={m.fromEmail}>
                            {m.fromName}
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
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {(after || nextPageToken) && (
            <nav aria-label="More conversations" className="flex justify-between gap-3 text-sm">
              {after ? (
                <Link href={filter === "unread" ? "/inbox?filter=unread" : "/inbox"} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  ← Newest
                </Link>
              ) : (
                <span />
              )}
              {nextPageToken && (
                <Link
                  href={`/inbox?${new URLSearchParams({ ...(filter === "unread" ? { filter: "unread" } : {}), after: nextPageToken }).toString()}`}
                  className="font-medium text-lilac-700 underline-offset-4 hover:underline"
                >
                  Older →
                </Link>
              )}
            </nav>
          )}

          <p className="text-xs text-charcoal/70">
            Read-only: opening an email here doesn&apos;t mark it as read in Gmail. Use Open in Gmail to reply.
          </p>
        </>
      )}
    </div>
  );
}
