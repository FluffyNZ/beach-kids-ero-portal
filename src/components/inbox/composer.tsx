"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useInboxUpdate } from "@/components/inbox/inbox-live";
import { sendInboxMessage, type SendInput } from "@/lib/actions/inbox";
import type { ComposeDraft, SendSetup } from "@/lib/data/inbox";
import type { AiReplySetup } from "@/lib/data/ai-writing";
import { AiReplyBar, type AiReviewState } from "@/components/inbox/ai-reply";
import { cn } from "@/lib/utils";

const KIND_LABEL = { send: "New email", reply: "Reply", reply_all: "Reply all", forward: "Forward" } as const;

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

/** Write and send from the Business Inbox — a new email, reply, reply all
 * or forward. Sent through Gmail, so it appears in Gmail's Sent and (for
 * replies) in the same conversation. Each email carries a one-off key, so
 * a double-click or retry sends it only once. */
export function Composer({
  kind,
  send,
  draft,
  threadId,
  messageId,
  attachmentCount = 0,
  ai = null,
  onClose,
}: {
  kind: SendInput["kind"];
  send: SendSetup;
  draft: ComposeDraft;
  threadId?: string;
  messageId?: string;
  attachmentCount?: number;
  /** AI Reply, when AI writing is on and this login may use it (replies only). */
  ai?: AiReplySetup | null;
  onClose?: () => void;
}) {
  const router = useRouter();
  const updateInbox = useInboxUpdate();
  const [from, setFrom] = useState(send.defaultFrom ?? send.choices[0]?.email ?? "");
  const [to, setTo] = useState(draft.to);
  const [cc, setCc] = useState(draft.cc);
  const [bcc, setBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(Boolean(draft.cc));
  const [subject, setSubject] = useState(draft.subject);
  const quoteTail = draft.quote ? `\n\n${draft.quote}` : "";
  const [body, setBody] = useState(quoteTail);
  // An AI draft with points to check: Send waits for "I've checked these".
  const [review, setReview] = useState<AiReviewState>(null);
  const [checked, setChecked] = useState(false);
  const aboveQuote = () => (quoteTail && body.endsWith(quoteTail) ? body.slice(0, body.length - quoteTail.length) : body);
  const putDraft = (text: string) => setBody((prev) => (quoteTail && prev.endsWith(quoteTail) ? `${text.trim()}${quoteTail}` : text.trim()));
  const aiOn = Boolean(ai?.available) && (kind === "reply" || kind === "reply_all") && Boolean(threadId && messageId);
  const [withAttachments, setWithAttachments] = useState(true);
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);
  const toBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Replies start typing above the quoted email; forwards and new emails
    // start at "To".
    if (kind === "reply" || kind === "reply_all") {
      box.current?.focus();
      box.current?.setSelectionRange(0, 0);
    } else toBox.current?.focus();
  }, [kind]);

  const fromChoice = send.choices.find((c) => c.email === from);
  const fromLabel = fromChoice ? (fromChoice.name ? `${fromChoice.name} <${fromChoice.email}>` : fromChoice.email) : "";

  if (send.blocked) {
    return (
      <div className="card px-4 py-4 text-sm text-charcoal sm:px-5" data-composer-blocked>
        <p className="font-medium">Sending from Earlydesk isn&apos;t available.</p>
        <p className="mt-1 text-charcoal/70">{send.blocked}</p>
        {onClose && (
          <button type="button" className="btn-ghost mt-3" onClick={onClose}>
            Close
          </button>
        )}
      </div>
    );
  }

  const submit = () => {
    setError(null);
    setInfo(null);
    start(async () => {
      const res = await sendInboxMessage({
        requestKey: key,
        kind,
        threadId: threadId ?? null,
        messageId: messageId ?? null,
        from,
        to,
        cc: showCcBcc ? cc : "",
        bcc: showCcBcc ? bcc : "",
        subject,
        body,
        includeAttachments: kind === "forward" && withAttachments,
      });
      if (!res.success) {
        setError(res.error);
        setUncertain(/can't tell whether|couldn't confirm/i.test(res.error));
        return;
      }
      updateInbox(res.status);
      if (kind === "reply" || kind === "reply_all") {
        onClose?.();
        router.refresh();
      } else {
        router.push(`/inbox/${res.threadId}?sent=1`);
      }
    });
  };

  const field = "input w-full";
  return (
    <form
      className="card flex flex-col gap-3 px-4 py-4 sm:px-5"
      data-composer={kind}
      aria-label={KIND_LABEL[kind]}
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) submit();
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-charcoal">{KIND_LABEL[kind]}</h2>
        {onClose && (
          <button type="button" className="btn-ghost px-2 py-1 text-sm" onClick={onClose} disabled={pending}>
            Discard
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-x-3 gap-y-2 text-sm sm:grid-cols-[4.5rem_1fr] sm:items-center">
        <label className="font-medium text-charcoal" htmlFor={`from-${key}`}>
          From
        </label>
        {send.choices.length > 1 ? (
          <select id={`from-${key}`} name="from" className={field} value={from} onChange={(e) => setFrom(e.target.value)}>
            {send.choices.map((c) => (
              <option key={c.email} value={c.email}>
                {c.name ? `${c.name} <${c.email}>` : c.email}
              </option>
            ))}
          </select>
        ) : (
          <p id={`from-${key}`} className="rounded-lg bg-lilac-50 px-3 py-2 font-semibold text-charcoal" data-composer-from>
            {fromLabel}
          </p>
        )}

        <label className="font-medium text-charcoal" htmlFor={`to-${key}`}>
          To
        </label>
        <div className="flex items-center gap-2">
          <input ref={toBox} id={`to-${key}`} name="to" className={field} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" autoComplete="off" />
          {!showCcBcc && (
            <button type="button" className="shrink-0 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShowCcBcc(true)}>
              Cc/Bcc
            </button>
          )}
        </div>

        {showCcBcc && (
          <>
            <label className="font-medium text-charcoal" htmlFor={`cc-${key}`}>
              Cc
            </label>
            <input id={`cc-${key}`} name="cc" className={field} value={cc} onChange={(e) => setCc(e.target.value)} autoComplete="off" />
            <label className="font-medium text-charcoal" htmlFor={`bcc-${key}`}>
              Bcc
            </label>
            <input id={`bcc-${key}`} name="bcc" className={field} value={bcc} onChange={(e) => setBcc(e.target.value)} autoComplete="off" />
          </>
        )}

        <label className="font-medium text-charcoal" htmlFor={`subject-${key}`}>
          Subject
        </label>
        <input id={`subject-${key}`} name="subject" className={field} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>

      {aiOn && ai && (
        <AiReplyBar
          setup={ai}
          threadId={threadId!}
          messageId={messageId!}
          currentReply={aboveQuote}
          onDraft={putDraft}
          onReview={(r) => {
            setReview(r);
            setChecked(false);
          }}
          disabled={pending}
        />
      )}

      <textarea
        ref={box}
        name="body"
        aria-label="Message"
        className="input min-h-[12rem] w-full font-[inherit] leading-relaxed"
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />

      {kind === "forward" && attachmentCount > 0 && (
        <label className="flex items-center gap-2 text-sm text-charcoal">
          <input type="checkbox" className="h-4 w-4" checked={withAttachments} onChange={(e) => setWithAttachments(e.target.checked)} />
          Include the {attachmentCount === 1 ? "attachment" : `${attachmentCount} attachments`}
        </label>
      )}

      {error && (
        <div role="alert" className={cn("rounded-lg px-3 py-2 text-sm", uncertain ? "bg-status-attentionBg text-charcoal" : "bg-status-actionBg font-medium text-status-action")}>
          {error}
          {uncertain && (
            <button
              type="button"
              className="ml-2 font-medium text-lilac-700 underline-offset-4 hover:underline"
              onClick={() => {
                setKey(newKey());
                setUncertain(false);
                setError(null);
                setInfo("Ready to send again — only do this if it isn't in the conversation or Gmail Sent.");
              }}
            >
              I&apos;ve checked — let me send again
            </button>
          )}
        </div>
      )}

      {review && (
        <label className="flex items-start gap-2 rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal" data-ai-reply-checked>
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>I&apos;ve checked the AI draft{review.flags.length ? ` and the ${review.flags.length === 1 ? "point" : `${review.flags.length} points`} it flagged` : ""}{review.questions.length ? ", and it doesn't promise anything we haven't agreed" : ""}.</span>
        </label>
      )}

      {info && <p role="status" className="rounded-lg bg-canvas px-3 py-2 text-sm text-charcoal">{info}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-charcoal/70">Sends from {fromChoice?.email ?? "the mailbox"} through Gmail — it&apos;ll be in Gmail&apos;s Sent too.</p>
        <button type="submit" className="btn-primary" disabled={pending || uncertain || (review !== null && !checked)} data-composer-send>
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
