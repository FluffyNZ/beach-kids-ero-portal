import Link from "next/link";
import { notFound } from "next/navigation";
import { EmailShell } from "@/components/email/shell/email-shell";
import { MessageList } from "@/components/email/shell/message-list";
import { InboxList } from "@/components/inbox/inbox-list";
import { getEmailWorkspace, shellCounts } from "@/lib/data/email-workspace";
import { getInboxAccess } from "@/lib/data/inbox";
import { cn } from "@/lib/utils";

export const metadata = { title: "Sent emails" };
export const dynamic = "force-dynamic";

// Sent: centre emails (one row per message, its copies underneath) or the
// Business Inbox's Gmail Sent. Two sources, never merged or matched by subject.
export default async function SentPage({ searchParams }: { searchParams: { attention?: string; source?: string; after?: string } }) {
  const access = await getInboxAccess().catch(() => null);
  const source = searchParams.source === "inbox" && access?.allowed ? "inbox" : "centre";
  if (searchParams.source === "inbox" && !access?.allowed) notFound();
  const attention = searchParams.attention === "1";
  const w = await getEmailWorkspace();
  const counts = await shellCounts(w);
  const inboxSent = source === "inbox" && !attention ? await InboxList({ searchParams: { after: searchParams.after }, sentView: true }) : null;
  const chip = (s: "centre" | "inbox", label: string) => (
    <Link
      href={s === "centre" ? "/email/sent" : "/email/sent?source=inbox"}
      aria-current={source === s ? "page" : undefined}
      className={cn(
        "inline-flex min-h-[36px] items-center rounded-full border px-3.5 text-sm font-medium",
        source === s ? "border-lilac-200 bg-lilac-100 text-charcoal" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
      )}
      data-sent-source={s}
    >
      {label}
    </Link>
  );
  return (
    <EmailShell tab="sent" attention={attention} counts={counts}>
      {!attention && access?.allowed && (
        <nav aria-label="Sent from" className="flex flex-wrap gap-2">
          {chip("centre", "Centre email")}
          {chip("inbox", "Business Inbox")}
        </nav>
      )}
      {attention ? (
        <MessageList view="attention" groups={w.attention.filter((g) => g.attention?.list === "sent")} />
      ) : source === "inbox" ? (
        inboxSent
      ) : (
        <>
          <MessageList view="sent" groups={w.sent} />
          <p className="text-xs text-charcoal/70">“Sent” means the sending service accepted the email. Earlydesk doesn&apos;t receive delivery or read confirmations.</p>
        </>
      )}
    </EmailShell>
  );
}
