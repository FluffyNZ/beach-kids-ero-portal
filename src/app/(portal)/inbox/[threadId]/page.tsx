import Link from "next/link";
import { notFound } from "next/navigation";
import { getInboxThread } from "@/lib/data/inbox";
import { InboxNotice } from "@/components/inbox/inbox-notice";
import { EmailHtml } from "@/components/inbox/email-html";
import { ExternalLinkIcon } from "@/components/icons";
import { gmailThreadUrl, inboxFullTime } from "@/lib/inbox/view";

export const dynamic = "force-dynamic";

function size(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1000) return `${Math.round(bytes / 1000)} KB`;
  return `${bytes} bytes`;
}

const back = (
  <Link href="/inbox" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
    ← Business Inbox
  </Link>
);

// One conversation from the Business Inbox, read straight from Gmail. Reading
// it here leaves it unread in Gmail (Earlydesk only has read-only access);
// "Open in Gmail" is where to reply.
export default async function InboxThreadPage({ params }: { params: { threadId: string } }) {
  const result = await getInboxThread(params.threadId);
  if (result.kind === "no_access") notFound();

  if (result.kind === "not_found") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {back}
        <div className="card px-5 py-6 text-sm text-charcoal">This conversation isn&apos;t in the shared Business Inbox.</div>
      </div>
    );
  }
  if (result.kind === "status") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {back}
        <div className="card overflow-hidden">
          <InboxNotice status={result.status} bordered={false} />
        </div>
      </div>
    );
  }
  if (result.kind === "error") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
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

  const { thread } = result;
  const gmail = gmailThreadUrl(thread.status.email, thread.threadId);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-charcoal">{thread.subject}</h1>
        <a href={gmail} target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex shrink-0 items-center gap-1.5" data-open-in-gmail>
          Open in Gmail <ExternalLinkIcon className="h-3.5 w-3.5" />
        </a>
      </div>
      <p className="-mt-2 text-xs text-charcoal/70">Read-only — this stays unread in Gmail. Reply in Gmail.</p>

      <ol className="flex flex-col gap-3" aria-label="Messages">
        {thread.messages.map((m) => (
          <li key={m.id} className="card overflow-hidden" data-inbox-message={m.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-charcoal/10 px-4 py-3 sm:px-5">
              <div className="min-w-0 text-sm">
                <p className="break-words">
                  <span className="font-semibold text-charcoal">{m.fromName}</span>
                  {m.fromEmail && m.fromEmail !== m.fromName && <span className="text-charcoal/70"> &lt;{m.fromEmail}&gt;</span>}
                </p>
                {m.to && <p className="break-words text-xs text-charcoal/70">To: {m.to}</p>}
                {m.cc && <p className="break-words text-xs text-charcoal/70">Cc: {m.cc}</p>}
              </div>
              <time dateTime={m.at} className="shrink-0 text-xs text-charcoal/70">
                {inboxFullTime(m.at)}
              </time>
            </div>
            <div className="px-4 py-4 sm:px-5">
              {m.body.kind === "html" ? (
                <EmailHtml html={m.body.html} remoteImages={m.body.remoteImages} />
              ) : m.body.kind === "text" ? (
                <div className="whitespace-pre-wrap break-words text-sm text-charcoal">{m.body.text}</div>
              ) : (
                <p className="text-sm text-charcoal/70">No message text. Open it in Gmail to see the full email.</p>
              )}
              {m.attachments.length > 0 && (
                <div className="mt-4 border-t border-charcoal/10 pt-3">
                  <p className="text-xs font-medium text-charcoal">
                    {m.attachments.length} {m.attachments.length === 1 ? "attachment" : "attachments"} — open in Gmail to download
                  </p>
                  <ul className="mt-1 flex flex-col gap-0.5 text-xs text-charcoal/70">
                    {m.attachments.map((a, i) => (
                      <li key={i} className="break-words">
                        {a.filename} · {size(a.size)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {thread.hiddenCount > 0 && (
        <p className="text-xs text-charcoal/70">
          {thread.hiddenCount} {thread.hiddenCount === 1 ? "message" : "messages"} in this Gmail conversation {thread.hiddenCount === 1 ? "isn't" : "aren't"} part of the shared inbox and {thread.hiddenCount === 1 ? "isn't" : "aren't"} shown.
        </p>
      )}
    </div>
  );
}
