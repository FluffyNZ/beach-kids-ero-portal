"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EmailHtml } from "@/components/inbox/email-html";
import { Composer } from "@/components/inbox/composer";
import type { AiReplySetup } from "@/lib/data/ai-writing";
import type { SignatureSetup } from "@/lib/signatures/compose";
import { useInboxUpdate } from "@/components/inbox/inbox-live";
import { ExternalLinkIcon } from "@/components/icons";
import { archiveThread, markThreadRead, markThreadUnread, trashThread } from "@/lib/actions/inbox";
import type { InboxThread } from "@/lib/data/inbox";
import type { InboxDraftRecord } from "@/lib/actions/inbox-drafts";
import { gmailThreadUrl, inboxFullTime } from "@/lib/inbox/view";
import { INBOX_HREF } from "@/lib/email/routes";
import { cn } from "@/lib/utils";

function size(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1000) return `${Math.round(bytes / 1000)} KB`;
  return `${bytes} bytes`;
}

type Reply = { kind: "reply" | "reply_all" | "forward"; messageId: string };

/** One conversation: the messages, the conversation actions (Archive, Move
 * to Trash, Mark unread) and Reply / Reply all / Forward. Opening it here
 * marks it read in Gmail — but only once it's actually on screen, so a
 * glance at Home (or a link being prefetched) leaves it unread. */
export function ThreadView({ thread, justSent, ai = null, signatures = null, resume = null, openResume = false }: { thread: InboxThread; justSent: boolean; ai?: AiReplySetup | null; signatures?: SignatureSetup | null; resume?: InboxDraftRecord | null; openResume?: boolean }) {
  const router = useRouter();
  const updateInbox = useInboxUpdate();
  // A saved reply (0155) opens where it was left, if the email it answers is still in the shared inbox.
  const resumeTarget = resume ? thread.messages.find((m) => m.id === resume.messageId) ?? null : null;
  const [reply, setReply] = useState<Reply | null>(resume && resumeTarget && openResume && resume.kind !== "send" ? { kind: resume.kind as Reply["kind"], messageId: resume.messageId! } : null);
  const [useSaved, setUseSaved] = useState(Boolean(resume && resumeTarget));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const marked = useRef(false);
  const canChange = thread.status.canChange;
  const latest = thread.messages[thread.messages.length - 1];
  const hasUnread = thread.messages.some((m) => m.unread);

  useEffect(() => {
    if (marked.current || !canChange || !hasUnread) return;
    marked.current = true;
    markThreadRead(thread.threadId).then((res) => {
      if (res.success) updateInbox(res.status);
    });
  }, [thread.threadId, canChange, hasUnread, updateInbox]);

  const act = (name: string, fn: () => Promise<any>, after: (res: any) => void) => {
    setError(null);
    setBusy(name);
    start(async () => {
      const res = await fn();
      setBusy(null);
      if (!res.success) {
        setError(res.error);
        return;
      }
      updateInbox(res.status);
      after(res);
    });
  };

  const gmail = gmailThreadUrl(thread.status.email, thread.threadId);
  const target = reply ? thread.messages.find((m) => m.id === reply.messageId) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-charcoal">{thread.subject}</h1>
        <a href={gmail} target="_blank" rel="noopener noreferrer" className="btn-secondary inline-flex shrink-0 items-center gap-1.5" data-open-in-gmail>
          Open in Gmail <ExternalLinkIcon className="h-3.5 w-3.5" />
        </a>
      </div>

      {canChange ? (
        <div className="-mt-1 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Conversation">
          <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => setReply({ kind: "reply", messageId: latest.id })}>
            Reply
          </button>
          <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => setReply({ kind: "reply_all", messageId: latest.id })}>
            Reply all
          </button>
          <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => setReply({ kind: "forward", messageId: latest.id })}>
            Forward
          </button>
          <span className="mx-1 hidden h-6 w-px bg-charcoal/10 sm:block" aria-hidden="true" />
          <button
            type="button"
            className="btn-ghost"
            disabled={busy !== null}
            data-action="archive"
            onClick={() => act("archive", () => archiveThread(thread.threadId), () => router.push(`${INBOX_HREF}?done=archived`))}
          >
            {busy === "archive" ? "Archiving…" : "Archive"}
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={busy !== null}
            data-action="trash"
            onClick={() => act("trash", () => trashThread(thread.threadId), (res) => router.push(res.undoId ? `${INBOX_HREF}?trashed=${res.undoId}` : `${INBOX_HREF}?done=trashed`))}
          >
            {busy === "trash" ? "Moving…" : "Move to Trash"}
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={busy !== null}
            data-action="unread"
            onClick={() => act("unread", () => markThreadUnread(thread.threadId), () => router.push(`${INBOX_HREF}?done=unread`))}
          >
            {busy === "unread" ? "Marking…" : "Mark unread"}
          </button>
        </div>
      ) : (
        <p className="-mt-1 rounded-xl bg-canvas px-4 py-3 text-sm text-charcoal" data-read-only>
          This mailbox is connected read-only, so replying, archiving and Trash happen in Gmail for now.{" "}
          {thread.status.canManage ? (
            <a href="/api/inbox/google/connect" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Reconnect with Google to allow them here
            </a>
          ) : (
            "An admin can reconnect it to allow them here."
          )}
        </p>
      )}

      {justSent && (
        <p role="status" className="rounded-xl bg-status-readyBg px-4 py-3 text-sm text-charcoal">
          Sent. It&apos;s in this conversation and in Gmail&apos;s Sent.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm font-medium text-status-action">
          {error}
        </p>
      )}

      <ol className="flex flex-col gap-3" aria-label="Messages">
        {thread.messages.map((m) => (
          <li key={m.id} className={cn("card overflow-hidden", m.sentByUs && "border-lilac-200")} data-inbox-message={m.id} data-sent={m.sentByUs ? "1" : "0"}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-charcoal/10 px-4 py-3 sm:px-5">
              <div className="min-w-0 text-sm">
                <p className="break-words">
                  <span className="font-semibold text-charcoal">{m.fromName}</span>
                  {m.fromEmail && m.fromEmail !== m.fromName && <span className="text-charcoal/70"> &lt;{m.fromEmail}&gt;</span>}
                  {m.sentByUs && <span className="ml-2 rounded-full bg-lilac-100 px-2 py-0.5 text-xs font-medium text-charcoal">Sent</span>}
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
                <div className="mt-4 border-t border-charcoal/10 pt-3" data-attachments>
                  <p className="text-xs font-medium text-charcoal">
                    {m.attachments.length} {m.attachments.length === 1 ? "attachment" : "attachments"}
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-3">
                    {m.attachments.map((a, i) => (
                      <li key={i} className="flex w-44 flex-col overflow-hidden rounded-xl border border-charcoal/10 bg-white" data-attachment={a.filename}>
                        {a.isImage && a.viewUrl ? (
                          <a href={a.viewUrl} target="_blank" rel="noopener noreferrer" className="block h-28 bg-canvas" title={`Open ${a.filename}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={a.viewUrl} alt={a.filename} loading="lazy" className="h-full w-full object-cover" />
                          </a>
                        ) : (
                          <div className="flex h-28 items-center justify-center bg-canvas text-xs font-semibold uppercase tracking-wide text-charcoal/60" aria-hidden="true">
                            {(a.filename.split(".").pop() ?? "file").slice(0, 5)}
                          </div>
                        )}
                        <div className="flex flex-1 flex-col gap-1 px-3 py-2">
                          <span className="break-words text-xs font-medium text-charcoal">{a.filename}</span>
                          <span className="text-xs text-charcoal/70">{size(a.size)}</span>
                          <span className="mt-auto flex gap-3 text-xs">
                            {a.viewUrl && (
                              <a href={a.viewUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                                Open
                              </a>
                            )}
                            <a href={a.downloadUrl} className="font-medium text-lilac-700 underline-offset-4 hover:underline" data-download>
                              Download
                            </a>
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {canChange && m.id !== latest.id && (
                <div className="mt-3 flex flex-wrap gap-3 text-sm">
                  <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setReply({ kind: "reply", messageId: m.id })}>
                    Reply to this
                  </button>
                  <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setReply({ kind: "forward", messageId: m.id })}>
                    Forward this
                  </button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {resume && !reply && resumeTarget && (
        <p className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-charcoal" data-resume-bar>
          <span>You have a saved {resume.kind === "forward" ? "forward" : "reply"} for this conversation (saved in Earlydesk, not Gmail).</span>
          <button type="button" className="btn-secondary min-h-[44px] md:min-h-0" onClick={() => { setUseSaved(true); setReply({ kind: resume.kind as Reply["kind"], messageId: resume.messageId! }); }} data-resume-open>
            Continue it
          </button>
        </p>
      )}
      {resume && !resumeTarget && (
        <p role="alert" className="card px-4 py-3 text-sm text-charcoal" data-resume-missing>
          You have a saved reply here, but the email it answers is no longer part of the shared inbox, so it can&apos;t be sent from Earlydesk. Its text is kept in Email → Drafts.
        </p>
      )}
      {reply && target && (
        <Composer
          key={`${reply.kind}-${reply.messageId}`}
          saved={useSaved && resume && resume.kind === reply.kind && resume.messageId === reply.messageId ? resume : null}
          kind={reply.kind}
          send={thread.send}
          draft={reply.kind === "reply" ? target.drafts.reply : reply.kind === "reply_all" ? target.drafts.replyAll : target.drafts.forward}
          threadId={thread.threadId}
          messageId={target.id}
          attachmentCount={target.attachments.length}
          ai={ai}
          signatures={signatures}
          onClose={() => setReply(null)}
        />
      )}

      {thread.hiddenCount > 0 && (
        <p className="text-xs text-charcoal/70">
          {thread.hiddenCount} {thread.hiddenCount === 1 ? "message" : "messages"} in this Gmail conversation {thread.hiddenCount === 1 ? "isn't" : "aren't"} part of the shared inbox and {thread.hiddenCount === 1 ? "isn't" : "aren't"} shown or changed here.
        </p>
      )}
      <p className="text-xs text-charcoal/70">
        <Link href={INBOX_HREF} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
          ← Back to Business Inbox
        </Link>
      </p>
    </div>
  );
}
