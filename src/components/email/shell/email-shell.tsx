"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { NewEmailMenu } from "@/components/email/new-email-menu";
import { LinkMenu, type MenuLink } from "@/components/staff/directory/menu";
import { EmailTabs } from "@/components/email/shell/email-tabs";
import { useInboxStatus } from "@/components/inbox/inbox-live";
import { emailShellCounts } from "@/lib/actions/email-workspace";
import { EMAIL_TABS, type EmailTab } from "@/lib/email/routes";
import { cn } from "@/lib/utils";

export type ShellCounts = { drafts: number; scheduled: number; attention: number; reminders: number };

/** The Email area's frame (Email redesign): the Email heading, one New email
 * menu, Email tools, the six views, and Needs attention. Business Inbox
 * appears only for logins with inbox access (the same live status as the
 * sidebar: one connection, one count); everything else in Email works
 * without it. */
export function EmailShell({
  tab,
  title,
  description,
  attention = false,
  counts: given,
  children,
}: {
  tab: EmailTab | null;
  /** For an editor or tool inside Email: its own heading. */
  title?: string;
  description?: string;
  /** The Needs attention filter is on. */
  attention?: boolean;
  /** From the page when it already has them; otherwise fetched once. */
  counts?: ShellCounts;
  children: React.ReactNode;
}) {
  const inbox = useInboxStatus();
  const [counts, setCounts] = useState<ShellCounts | null>(given ?? null);
  useEffect(() => {
    if (given) return setCounts(given);
    let live = true;
    emailShellCounts()
      .then((c) => live && setCounts(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [given]);
  const tabs = EMAIL_TABS.filter((t) => t !== "inbox" || inbox !== null);
  const business = inbox && inbox.state === "ok" && inbox.canChange && inbox.email ? { address: inbox.email } : null;
  const reminders = counts?.reminders ?? 0;
  const tools: MenuLink[] = [
    { key: "reminders", label: "Reminders", href: "/email/reminders", badge: reminders > 0 ? `${reminders} this week` : undefined },
    { key: "enquiries", label: "Enquiries", href: "/email/enquiries" },
    { key: "history", label: "Full history", href: "/email/history" },
    ...(inbox?.canManage ? [{ key: "mailbox", label: "Mailbox settings", href: "/settings/business-inbox" }] : []),
  ];
  const here = tab && tab !== "inbox" && tab !== "templates" && tab !== "staff-update" ? `/email/${tab}` : "/email/drafts";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 [contain:inline-size]" data-email-shell={tab ?? "editor"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-charcoal md:text-[28px]">{title ?? "Email"}</h1>
          {description && <p className="mt-1 text-sm text-charcoal/70">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LinkMenu
            title="Email tools"
            items={tools}
            trigger={
              <>
                Email tools
                {reminders > 0 && (
                  <span className="ml-1.5 rounded-full bg-charcoal/[0.07] px-1.5 text-[11px] font-semibold leading-5 text-charcoal/80" data-tools-reminders aria-hidden="true">
                    {reminders}
                  </span>
                )}
              </>
            }
            buttonLabel={reminders > 0 ? `Email tools, ${reminders} ${reminders === 1 ? "reminder" : "reminders"} this week` : "Email tools"}
            buttonClassName="btn-secondary inline-flex min-h-[44px] items-center md:min-h-0"
            dataAttr={{ "data-email-tools": "" }}
          />
          <NewEmailMenu business={business} businessFirst={tab === "inbox"} />
        </div>
      </div>
      <EmailTabs current={tab} tabs={tabs} counts={{ drafts: counts?.drafts ?? 0, scheduled: counts?.scheduled ?? 0 }} />
      {(counts?.attention ?? 0) > 0 && tab !== null && (
        <div className="flex flex-wrap items-center gap-2" data-attention-bar>
          <Link
            href={attention ? here : `${here}?attention=1`}
            aria-pressed={attention}
            className={cn(
              "inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-sm font-medium md:min-h-[36px]",
              attention ? "border-status-action/40 bg-status-actionBg text-charcoal" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
            )}
            data-attention-filter={attention ? "on" : "off"}
          >
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-action" />
            Needs attention · {counts!.attention}
            {attention && <span className="text-charcoal/60">· show all</span>}
          </Link>
        </div>
      )}
      {children}
    </div>
  );
}
