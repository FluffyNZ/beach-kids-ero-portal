import { notFound } from "next/navigation";
import { EmailShell } from "@/components/email/shell/email-shell";
import { InboxList } from "@/components/inbox/inbox-list";

export const metadata = { title: "Inbox" };
export const dynamic = "force-dynamic";

// Email → Inbox: the shared Business Inbox (newest activity first, All or
// Unread). Not available (404) to logins without inbox access; their other
// Email views still work.
export default async function EmailInboxPage({ searchParams }: { searchParams: { filter?: string; after?: string; trashed?: string; done?: string; attention?: string } }) {
  const list = await InboxList({ searchParams });
  if (!list) notFound();
  return (
    <EmailShell tab="inbox" attention={false}>
      {list}
    </EmailShell>
  );
}
