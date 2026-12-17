import Link from "next/link";
import { notFound } from "next/navigation";
import { getComposeSetup } from "@/lib/data/inbox";
import { getSignatureSetup } from "@/lib/data/email-signatures";
import { PageHeader } from "@/components/ui/page-header";
import { InboxNotice } from "@/components/inbox/inbox-notice";
import { Composer } from "@/components/inbox/composer";

export const metadata = { title: "New Business Inbox email" };

export const dynamic = "force-dynamic";

// Business Inbox → New email. Sent through the connected Gmail mailbox (so
// it's in Gmail's Sent), from the centre's address.
export default async function InboxComposePage() {
  const [setup, signatures] = await Promise.all([getComposeSetup(), getSignatureSetup().catch(() => null)]);
  if (!setup) notFound();
  const { status, send, error } = setup;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link href="/inbox" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← Business Inbox
      </Link>
      <PageHeader title="New email" description={status.email ? `From the Business Inbox (${status.email})` : undefined} />
      {status.state !== "ok" ? (
        <div className="card overflow-hidden">
          <InboxNotice status={status} bordered={false} />
        </div>
      ) : error || !send ? (
        <p role="alert" className="card px-5 py-4 text-sm text-charcoal">
          {error ?? "Couldn't check the mailbox."} Try again in a minute.
        </p>
      ) : (
        <Composer kind="send" send={send} draft={{ to: "", cc: "", subject: "", quote: "" }} signatures={signatures} />
      )}
    </div>
  );
}
