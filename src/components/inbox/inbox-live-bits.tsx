"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useInboxStatus } from "@/components/inbox/inbox-live";
import { syncedAgo, type InboxStatus } from "@/lib/inbox/view";

function signature(s: InboxStatus | null): string {
  if (!s) return "";
  return [s.state, s.unreadCount, s.unreadCapped, s.recent.map((r) => `${r.threadId}@${r.at}`).join(",")].join("|");
}

/** On the inbox page: when the once-a-minute check finds something new
 * (count or newest emails changed), reload the list from the server. */
export function InboxAutoRefresh() {
  const status = useInboxStatus();
  const router = useRouter();
  const seen = useRef<string | null>(null);
  useEffect(() => {
    const sig = signature(status);
    if (!status || !status.lastSyncedAt) return;
    if (seen.current === null) {
      seen.current = sig;
      return;
    }
    if (sig !== seen.current) {
      seen.current = sig;
      router.refresh();
    }
  }, [status, router]);
  return null;
}

/** "Last synced 2 min ago", live. */
export function InboxSyncedNote({ fallback }: { fallback: string | null }) {
  const status = useInboxStatus();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const at = status?.lastSyncedAt ?? fallback;
  const problem = status?.problem;
  return (
    <p className="text-xs text-charcoal/70" data-inbox-synced>
      {problem ? `Couldn't check just now — last synced ${syncedAgo(at, now)}.` : `Last synced ${syncedAgo(at, now)} · checks every 30 seconds`}
    </p>
  );
}
