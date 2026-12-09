"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { refreshInboxStatus } from "@/lib/actions/inbox";
import type { InboxStatus } from "@/lib/inbox/view";

// Keeps the Business Inbox's unread count and newest emails current on
// every open page, for people with inbox access only (for anyone else the
// layout passes null and this does nothing — no requests, no data).
//
// Checks once a minute while the tab is visible, and straight away when
// the tab comes back into view. The server only asks Gmail if its saved
// numbers are more than 45 seconds old, so several open tabs don't
// multiply the calls to Google.

const POLL_MS = 60_000;

const InboxContext = createContext<InboxStatus | null>(null);

export function useInboxStatus(): InboxStatus | null {
  return useContext(InboxContext);
}

export function InboxLiveProvider({ initial, children }: { initial: InboxStatus | null; children: React.ReactNode }) {
  const [status, setStatus] = useState<InboxStatus | null>(initial);
  const busy = useRef(false);
  const enabled = initial !== null;

  // A server render (e.g. after router.refresh()) may bring newer numbers.
  useEffect(() => {
    if (!initial) {
      setStatus(null);
      return;
    }
    setStatus((current) => {
      if (!current || current.state !== initial.state) return initial;
      return (initial.lastSyncedAt ?? "") >= (current.lastSyncedAt ?? "") ? initial : current;
    });
  }, [initial]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const check = async () => {
      if (busy.current || document.visibilityState !== "visible") return;
      busy.current = true;
      try {
        const next = await refreshInboxStatus();
        if (!stopped) setStatus(next);
      } catch {
        // Offline or a deploy in progress: keep showing what we have; the
        // card already says when it last synced.
      } finally {
        busy.current = false;
      }
    };
    check();
    const timer = setInterval(check, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [enabled]);

  return <InboxContext.Provider value={status}>{children}</InboxContext.Provider>;
}

/** The sidebar badge's text: the unread count, "99+", or "!" when the
 * mailbox needs reconnecting. Null shows no badge. */
export function inboxBadge(status: InboxStatus | null): { text: string; label: string; tone: "count" | "warning" } | null {
  if (!status) return null;
  if (status.state === "needs_reconnect") return { text: "!", label: "Business Inbox needs reconnecting", tone: "warning" };
  if (status.state !== "ok" || status.unreadCount <= 0) return null;
  const n = status.unreadCapped || status.unreadCount > 99 ? "99+" : String(status.unreadCount);
  return { text: n, label: `${n} unread ${status.unreadCount === 1 ? "conversation" : "conversations"}`, tone: "count" };
}
