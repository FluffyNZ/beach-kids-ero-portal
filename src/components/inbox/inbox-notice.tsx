import Link from "next/link";
import type { InboxStatus } from "@/lib/inbox/view";

function Message({ children, action, bordered = true }: { children: React.ReactNode; action?: React.ReactNode; bordered?: boolean }) {
  return (
    <div className={bordered ? "border-t border-charcoal/10 px-5 py-4 text-sm text-charcoal" : "px-5 py-4 text-sm text-charcoal"}>
      <p>{children}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

const settingsLink = (label: string) => (
  <Link href="/settings/business-inbox" className="btn-secondary px-3 py-1.5">
    {label}
  </Link>
);

/** What to show instead of emails when the inbox can't be read: never
 * "No new emails" for a mailbox that couldn't be checked. */
export function InboxNotice({ status, bordered = true }: { status: InboxStatus; bordered?: boolean }) {
  const admin = status.canManage;
  switch (status.state) {
    case "needs_reconnect":
      return (
        <div data-inbox-state="needs_reconnect" className={`${bordered ? "border-t border-charcoal/10 " : ""}bg-status-attentionBg/60 px-5 py-4 text-sm text-charcoal`}>
          <p className="font-medium">The mailbox connection has expired.</p>
          <p className="mt-0.5 text-charcoal/70">New emails can&apos;t be checked until it&apos;s reconnected{status.email ? ` (${status.email})` : ""}.</p>
          <div className="mt-3">
            {admin ? (
              <a href="/api/inbox/google/connect" className="btn-primary px-3 py-1.5">
                Reconnect mailbox
              </a>
            ) : (
              <p className="text-charcoal/70">Ask an admin to reconnect the mailbox.</p>
            )}
          </div>
        </div>
      );
    case "needs_setup":
      return (
        <Message bordered={bordered} action={admin ? settingsLink("Choose emails to share") : undefined}>
          {admin ? "The mailbox is connected. Choose which emails are shared before they show here." : "The Business Inbox isn't ready yet."}
        </Message>
      );
    case "not_connected":
      return (
        <Message bordered={bordered} action={admin ? settingsLink("Connect mailbox") : undefined}>
          {admin ? "Connect the Beach Kids mailbox to see new emails here." : "The business mailbox isn't connected yet."}
        </Message>
      );
    case "not_ready":
      return <Message bordered={bordered} action={admin ? settingsLink("Open settings") : undefined}>The Business Inbox needs the latest Earlydesk database update before it can be used.</Message>;
    case "not_configured":
      return <Message bordered={bordered} action={admin ? settingsLink("See what's needed") : undefined}>Google sign-in for the Business Inbox isn&apos;t set up yet.</Message>;
    default:
      return null;
  }
}
