"use client";

import { useEffect, useState } from "react";
import { OriginLink } from "@/components/email/shell/back-link";
import { INBOX_HREF, inboxThreadHref } from "@/lib/email/routes";
import { Panel } from "@/components/ui/panel";
import { useInboxStatus } from "@/components/inbox/inbox-live";
import { InboxNotice } from "@/components/inbox/inbox-notice";
import { inboxFullTime, inboxTime, syncedAgo } from "@/lib/inbox/view";

/** Ticks every 30 seconds so "Last synced just now" and the times stay
 * true without a reload. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Home: the three newest unread conversations in the Business Inbox, kept
 * current by InboxLiveProvider. Renders nothing for logins without inbox
 * access. */
export function NewEmailsCard() {
  const status = useInboxStatus();
  const now = useNow();
  if (!status) return null;
  const ok = status.state === "ok";
  const count = ok && status.unreadCount > 0 ? status.unreadCount : undefined;

  return (
    <Panel
      id="new-emails"
      title="New emails"
      count={count}
      description="Unread in Business Inbox"
      action={{ label: "View inbox", href: INBOX_HREF }}
    >
      {!ok ? (
        <InboxNotice status={status} />
      ) : (
        <>
          {status.recent.length === 0 ? (
            <p data-inbox-empty className="border-t border-charcoal/10 px-5 py-4 text-sm text-charcoal/70">
              {status.lastSyncedAt ? "No new emails." : "Checking for new emails…"}
            </p>
          ) : (
            <ul className="divide-y divide-charcoal/[0.06] border-t border-charcoal/10" aria-label="Newest unread emails">
              {status.recent.slice(0, 3).map((m) => (
                <li key={m.threadId} data-inbox-row={m.threadId} className="flex gap-3 px-5 py-3">
                  <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-lilac-400" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate text-sm font-semibold text-charcoal" title={m.fromEmail}>
                        {m.fromName}
                      </p>
                      <time dateTime={m.at} title={inboxFullTime(m.at)} className="shrink-0 text-xs text-charcoal/70">
                        {inboxTime(m.at, now)}
                      </time>
                    </div>
                    <OriginLink
                      href={inboxThreadHref(m.threadId, "home")}
                      prefetch={false}
                      className="block truncate rounded text-sm text-charcoal underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
                    >
                      {m.subject}
                    </OriginLink>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="border-t border-charcoal/10 px-5 py-2.5 text-xs text-charcoal/70" data-inbox-synced>
            {status.problem
              ? `Couldn't check just now — showing what was there ${status.lastSyncedAt ? syncedAgo(status.lastSyncedAt, now) : "before"}.`
              : `Last synced ${syncedAgo(status.lastSyncedAt, now)}`}
          </p>
        </>
      )}
    </Panel>
  );
}
