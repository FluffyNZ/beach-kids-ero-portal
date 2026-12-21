import { BackLink } from "@/components/email/shell/back-link";
import { INBOX_HREF } from "@/lib/email/routes";
import { notFound, redirect } from "next/navigation";
import { getInboxDraft } from "@/lib/actions/inbox-drafts";
import { inboxThreadHref } from "@/lib/email/routes";
import { getComposeSetup } from "@/lib/data/inbox";
import { getSignatureSetup } from "@/lib/data/email-signatures";
import { PageHeader } from "@/components/ui/page-header";
import { InboxNotice } from "@/components/inbox/inbox-notice";
import { Composer } from "@/components/inbox/composer";

export const metadata = { title: "New business email" };

export const dynamic = "force-dynamic";

// Business Inbox → New email. Sent through the connected Gmail mailbox (so
// it's in Gmail's Sent), from the centre's address.
export default async function InboxComposePage({ searchParams }: { searchParams?: { draft?: string } }) {
  const [setup, signatures, saved] = await Promise.all([getComposeSetup(), getSignatureSetup().catch(() => null), searchParams?.draft ? getInboxDraft(searchParams.draft) : Promise.resolve(null)]);
  if (!setup) notFound();
  // A saved reply or forward belongs with its conversation.
  if (saved && saved.kind !== "send" && saved.threadId) redirect(`${inboxThreadHref(saved.threadId)}?draft=${saved.id}`);
  const { status, send, error } = setup;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <BackLink href={INBOX_HREF} label="Inbox" />
      <PageHeader title="Business email" description={status.email ? `Sends from the Business Inbox: ${status.email}` : undefined} />
      {status.state !== "ok" ? (
        <div className="card overflow-hidden">
          <InboxNotice status={status} bordered={false} />
        </div>
      ) : error || !send ? (
        <p role="alert" className="card px-5 py-4 text-sm text-charcoal">
          {error ?? "Couldn't check the mailbox."} Try again in a minute.
        </p>
      ) : (
        <>
          {searchParams?.draft && !saved && (
            <p role="alert" className="card px-5 py-4 text-sm text-charcoal" data-draft-missing>
              That draft couldn&apos;t be opened. It may have been sent or discarded, or it belongs to someone else.
            </p>
          )}
          <Composer key={saved?.id ?? "new"} kind="send" send={send} draft={{ to: "", cc: "", subject: "", quote: "" }} signatures={signatures} saved={saved && saved.kind === "send" ? saved : null} />
        </>
      )}
    </div>
  );
}
