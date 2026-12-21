"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useInboxStatus, inboxBadge } from "@/components/inbox/inbox-live";
import { rememberEmailTab } from "@/lib/actions/email-workspace";
import { EMAIL_TAB_LABEL, emailTabHref, type EmailTab } from "@/lib/email/routes";
import { cn } from "@/lib/utils";

/** The five Email views. Desktop: tabs. Phone: a labelled view switcher,
 * so every destination is reachable without scrolling sideways. */
export function EmailTabs({ current, tabs, counts, remember = true }: { current: EmailTab | null; tabs: EmailTab[]; counts: Partial<Record<EmailTab, number>>; remember?: boolean }) {
  const router = useRouter();
  const inbox = useInboxStatus();
  const unread = inboxBadge(inbox);
  useEffect(() => {
    if (current && remember) void rememberEmailTab(current).catch(() => undefined);
  }, [current, remember]);

  const countFor = (t: EmailTab): { text: string; label: string; strong: boolean } | null => {
    if (t === "inbox") return unread ? { text: unread.text, label: unread.label, strong: unread.tone === "count" } : null;
    const n = counts[t] ?? 0;
    return n > 0 ? { text: n > 99 ? "99+" : String(n), label: `${n} ${t === "drafts" ? (n === 1 ? "draft" : "drafts") : "scheduled"}`, strong: false } : null;
  };

  return (
    <>
      <nav aria-label="Email views" className="hidden border-b border-charcoal/10 sm:block" data-email-tabs>
        <ul className="flex gap-1">
          {tabs.map((t) => {
            const active = t === current;
            const c = countFor(t);
            return (
              <li key={t}>
                <Link
                  href={emailTabHref(t)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px flex min-h-[44px] items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal",
                    active ? "border-lilac-600 text-charcoal" : "border-transparent text-charcoal/70 hover:border-charcoal/20 hover:text-charcoal"
                  )}
                  data-email-tab={t}
                >
                  {EMAIL_TAB_LABEL[t]}
                  {c && (
                    <span
                      className={cn("rounded-full px-1.5 text-[11px] font-semibold leading-5", c.strong ? "bg-status-action text-white" : "bg-charcoal/[0.07] text-charcoal/80")}
                      data-tab-count={t}
                    >
                      <span aria-hidden="true">{c.text}</span>
                      <span className="sr-only">{c.label}</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <label className="flex flex-col gap-1 sm:hidden" data-email-switcher>
        <span className="text-xs font-medium text-charcoal/70">View</span>
        <select
          className="input min-h-[44px] text-base"
          value={current ?? ""}
          onChange={(e) => e.target.value && router.push(emailTabHref(e.target.value as EmailTab))}
        >
          {!current && <option value="">Choose a view</option>}
          {tabs.map((t) => {
            const c = countFor(t);
            return (
              <option key={t} value={t}>
                {EMAIL_TAB_LABEL[t]}
                {c ? ` (${c.text}${t === "inbox" ? " unread" : ""})` : ""}
              </option>
            );
          })}
        </select>
      </label>
    </>
  );
}
