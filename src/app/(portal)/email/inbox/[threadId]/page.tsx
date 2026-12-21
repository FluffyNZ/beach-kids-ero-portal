import { notFound } from "next/navigation";
import { getInboxThread } from "@/lib/data/inbox";
import { InboxNotice } from "@/components/inbox/inbox-notice";
import { ThreadView } from "@/components/inbox/thread-view";
import { gmailThreadUrl } from "@/lib/inbox/view";
import { getAiReplySetup } from "@/lib/data/ai-writing";
import { getSignatureSetup } from "@/lib/data/email-signatures";
import { getCurrentProfile, isManagementLogin } from "@/lib/data/profiles";
import { cleanKey } from "@/lib/ai/claude";
import { BackLink } from "@/components/email/shell/back-link";
import { inboxBackHref } from "@/lib/email/routes";
import { getInboxDraft, getInboxDraftForThread } from "@/lib/actions/inbox-drafts";

export const metadata = { title: "Inbox conversation" };

export const dynamic = "force-dynamic";


// One conversation from the Business Inbox, read straight from Gmail. Once
// it's on screen it's marked read in Gmail (see ThreadView); reply, reply
// all, forward, archive, Trash and mark unread are all here.
export default async function InboxThreadPage({ params, searchParams }: { params: { threadId: string }; searchParams?: { sent?: string; from?: string; draft?: string } }) {
  const backTo = inboxBackHref(searchParams?.from);
  const back = <BackLink href={backTo.href} label={backTo.label} />;
  const result = await getInboxThread(params.threadId);
  if (result.kind === "no_access") notFound();

  if (result.kind === "not_found") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4" data-inbox-thread-page="1">
        {back}
        <div className="card px-5 py-6 text-sm text-charcoal">This conversation isn&apos;t in the shared Business Inbox.</div>
      </div>
    );
  }
  if (result.kind === "status") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4" data-inbox-thread-page="1">
        {back}
        <div className="card overflow-hidden">
          <InboxNotice status={result.status} bordered={false} />
        </div>
      </div>
    );
  }
  if (result.kind === "error") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4" data-inbox-thread-page="1">
        {back}
        <div role="alert" className="card px-5 py-6 text-sm text-charcoal">
          {result.message} Try again in a minute
          {result.status.email && (
            <>
              , or{" "}
              <a href={gmailThreadUrl(result.status.email, params.threadId)} target="_blank" rel="noopener noreferrer" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                open it in Gmail
              </a>
            </>
          )}
          .
        </div>
      </div>
    );
  }

  // AI Reply: only when AI writing is switched on, for manager and admin logins.
  const [management, me] = await Promise.all([isManagementLogin(), getCurrentProfile()]);
  const ai = await getAiReplySetup({ keyConfigured: Boolean(cleanKey(process.env.ANTHROPIC_API_KEY)), management, staffId: (me as { staff_id?: string | null } | null)?.staff_id ?? null }).catch(() => null);
  const signatures = await getSignatureSetup().catch(() => null);
  // A saved reply (0155): the one asked for, or this person's open draft for this conversation.
  const asked = searchParams?.draft ? await getInboxDraft(searchParams.draft) : null;
  const resume = asked && asked.threadId === result.thread.threadId ? asked : await getInboxDraftForThread(result.thread.threadId).catch(() => null);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4" data-inbox-thread-page="1">
      {back}
      <ThreadView thread={result.thread} justSent={searchParams?.sent === "1"} ai={ai} signatures={signatures} resume={resume && resume.kind !== "send" ? resume : null} openResume={Boolean(searchParams?.draft)} />
    </div>
  );
}
