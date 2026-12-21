"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useInboxUpdate } from "@/components/inbox/inbox-live";
import { inboxThreadHref } from "@/lib/email/routes";
import { sendInboxMessage, type SendInput } from "@/lib/actions/inbox";
import { closeInboxDraft, saveInboxDraft, type InboxDraftRecord } from "@/lib/actions/inbox-drafts";
import { Modal } from "@/components/ui/modal";
import { INBOX_HREF } from "@/lib/email/routes";
import type { ComposeDraft, SendSetup } from "@/lib/data/inbox";
import type { AiReplySetup } from "@/lib/data/ai-writing";
import { AiReplyBar, type AiReviewState } from "@/components/inbox/ai-reply";
import { defaultSignatureKey, renderChoice, signatureChoices, type SignatureSetup } from "@/lib/signatures/compose";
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
  signatures = null,
  onClose,
  saved = null,
}: {
  /** A saved Earlydesk draft being picked up again (0155). */
  saved?: InboxDraftRecord | null;
  kind: SendInput["kind"];
  send: SendSetup;
  draft: ComposeDraft;
  threadId?: string;
  messageId?: string;
  attachmentCount?: number;
  /** AI Reply, when AI writing is on and this login may use it (replies only). */
  ai?: AiReplySetup | null;
  /** Email signatures this login may use (null: signatures aren't set up, so none is added). */
  signatures?: SignatureSetup | null;
  onClose?: () => void;
}) {
  const router = useRouter();
  const updateInbox = useInboxUpdate();
  // A saved draft's address is used only if it can still send: never swapped for another without saying so.
  const savedFrom = saved?.from ? send.choices.find((c) => c.email.toLowerCase() === saved.from.toLowerCase())?.email ?? null : null;
  const fromGone = Boolean(saved?.from && !savedFrom);
  const [from, setFromRaw] = useState(fromGone ? "" : savedFrom ?? send.defaultFrom ?? send.choices[0]?.email ?? "");
  const [to, setToRaw] = useState(saved ? saved.to : draft.to);
  const [cc, setCcRaw] = useState(saved ? saved.cc : draft.cc);
  const [bcc, setBccRaw] = useState(saved ? saved.bcc : "");
  const [showCcBcc, setShowCcBcc] = useState(Boolean(saved ? saved.cc || saved.bcc : draft.cc));
  const [subject, setSubjectRaw] = useState(saved ? saved.subject : draft.subject);
  // The message only: the signature and the quoted email are shown under it and added when sending.
  const [body, setBodyRaw] = useState(saved ? saved.body : "");
  // Saving (0155): Saving…, Saved at…, or Save failed with Retry. Never overwrites a newer save from another tab.
  const [saveState, setSaveState] = useState<"idle" | "dirty" | "saving" | "saved" | "error" | "conflict">(saved ? "saved" : "idle");
  const [savedAt, setSavedAt] = useState<string | null>(saved?.savedAt ?? null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const draftRef = useRef<{ id: string | null; version: number | null }>({ id: saved?.id ?? null, version: saved?.version ?? null });
  const dirty = () => setSaveState((st) => (st === "conflict" ? st : "dirty"));
  const setFrom = (v: string) => { setFromRaw(v); dirty(); };
  const setTo = (v: string) => { setToRaw(v); dirty(); };
  const setCc = (v: string) => { setCcRaw(v); dirty(); };
  const setBcc = (v: string) => { setBccRaw(v); dirty(); };
  const setSubject = (v: string) => { setSubjectRaw(v); dirty(); };
  const setBody = (v: string) => { setBodyRaw(v); dirty(); };
  // An AI draft with points to check: Send waits for "I've checked these".
  const [review, setReview] = useState<AiReviewState>(null);
  const [checked, setChecked] = useState(false);
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const currentReply = () => bodyRef.current;
  const putDraft = (text: string) => setBody(text.trim());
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

  // Signatures: the ones this person may use from this address; the first is chosen unless they pick another.
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);
  const choices = useMemo(() => (signatures ? signatureChoices(signatures, from, kind) : []), [signatures, from, kind]);
  const [picked, setPicked] = useState<string | null>(null);
  const sigKey = picked === "none" ? "none" : picked && choices.some((c) => c.key === picked) ? picked : defaultSignatureKey(choices);
  const chosen = choices.find((c) => c.key === sigKey) ?? null;
  const drawn = useMemo(() => (signatures && chosen ? renderChoice(signatures, chosen.design, from, kind, origin ? `${origin}/email` : null) : null), [signatures, chosen, from, kind, origin]);
  const signingRef = useRef({ signatureAdded: false, words: [] as string[], signAs: ai?.defaultSigner ?? null });
  signingRef.current = { signatureAdded: Boolean(drawn?.html), words: [drawn?.resolved.signOff, drawn?.resolved.name].filter((w): w is string => Boolean(w)), signAs: ai?.defaultSigner ?? null };

  const fromChoice = send.choices.find((c) => c.email === from);

  const meaningful = Boolean(to.trim() || cc.trim() || bcc.trim() || subject.trim() !== (saved ? "" : draft.subject.trim()) || body.trim());
  const saving = useRef(false);
  const saveDraft = async (): Promise<boolean> => {
    if (saving.current) return false;
    saving.current = true;
    setSaveState("saving");
    setSaveError(null);
    try {
      const res = await saveInboxDraft({ id: draftRef.current.id, version: draftRef.current.version, kind, threadId: threadId ?? null, messageId: messageId ?? null, from, to, cc, bcc, subject, body });
      if (!res.ok) {
        setSaveState(res.conflict ? "conflict" : "error");
        setSaveError(res.error);
        return false;
      }
      draftRef.current = { id: res.id, version: res.version };
      setSavedAt(res.savedAt);
      setSaveState((st) => (st === "saving" ? "saved" : st));
      return true;
    } catch {
      setSaveState("error");
      setSaveError("Couldn't reach Earlydesk. Your text is still here.");
      return false;
    } finally {
      saving.current = false;
    }
  };
  // Saves a moment after typing stops. Inbox checks in the background never touch what's typed.
  useEffect(() => {
    if (saveState !== "dirty" || !meaningful || pending) return;
    const t = setTimeout(() => void saveDraft(), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveState, to, cc, bcc, subject, body, from, meaningful]);
  // Leaving with unsaved text: the browser asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if ((saveState === "dirty" || saveState === "error" || saveState === "saving") && meaningful) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState, meaningful]);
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
        quote: draft.quote,
        signatureId: drawn?.html ? chosen?.design.id ?? null : null,
        includeAttachments: kind === "forward" && withAttachments,
      });
      if (!res.success) {
        setError(res.error);
        setUncertain(/can't tell whether|couldn't confirm/i.test(res.error));
        return;
      }
      updateInbox(res.status);
      if (draftRef.current.id) await closeInboxDraft({ id: draftRef.current.id, reason: "sent" }).catch(() => undefined);
      setSaveState("idle");
      if (kind === "reply" || kind === "reply_all") {
        onClose?.();
        router.refresh();
      } else {
        router.push(`${inboxThreadHref(res.threadId)}?sent=1`);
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
        {(onClose || draftRef.current.id) && (
          <button type="button" className="btn-ghost min-h-[44px] px-2 py-1 text-sm md:min-h-0" onClick={() => (draftRef.current.id || meaningful ? setDiscarding(true) : onClose?.())} disabled={pending} data-composer-discard>
            Discard
          </button>
        )}
      </div>
      {fromGone && !from && (
        <p role="alert" className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal" data-composer-from-gone>
          This draft was saved to send from {saved?.from}, which can&apos;t send from here any more. Choose the address to send from. Nothing is changed for you.
        </p>
      )}

      <div className="grid grid-cols-1 gap-x-3 gap-y-2 text-sm sm:grid-cols-[4.5rem_1fr] sm:items-center">
        <label className="font-medium text-charcoal" htmlFor={`from-${key}`}>
          From
        </label>
        {send.choices.length > 1 || fromGone ? (
          <select id={`from-${key}`} name="from" className={field} value={from} onChange={(e) => setFrom(e.target.value)} data-composer-from-select>
            {!from && <option value="">Choose an address</option>}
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
          currentReply={currentReply}
          onDraft={putDraft}
          signing={signatures ? () => signingRef.current : undefined}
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

      {signatures && (
        <div className="flex flex-col gap-2" data-composer-signature>
          {drawn?.html ? <SignaturePreview html={drawn.html} /> : null}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2 text-charcoal">
              <span className="font-medium">Signature</span>
              <select className="input min-h-[36px] py-1 text-sm" value={sigKey} onChange={(e) => setPicked(e.target.value)} disabled={pending} data-composer-signature-select>
                {choices.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
                <option value="none">No signature</option>
              </select>
            </label>
            <Link href="/settings/email-signatures" className="text-xs font-medium text-lilac-700 underline-offset-4 hover:underline">
              {choices.length ? "Edit signatures" : "Set up a signature"}
            </Link>
          </div>
        </div>
      )}

      {draft.quote && kind !== "send" && (
        <details className="rounded-lg border border-charcoal/10 bg-canvas px-3 py-2 text-sm text-charcoal" open={kind === "forward"} data-composer-quote>
          <summary className="cursor-pointer select-none text-xs font-medium text-charcoal/70">{kind === "forward" ? "Forwarded message (sent under your signature)" : "Quoted email (sent under your signature)"}</summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-charcoal/80">{draft.quote}</pre>
        </details>
      )}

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

      <p className="text-sm text-charcoal" role="status" aria-live="polite" data-composer-save={saveState}>
        {saveState === "saving" && "Saving…"}
        {saveState === "saved" && savedAt && `Draft saved at ${new Date(savedAt).toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit" })}. Earlydesk draft, not in Gmail.`}
        {saveState === "dirty" && meaningful && <span className="text-charcoal/70">Not saved yet</span>}
        {saveState === "error" && (
          <span className="font-medium text-status-action">
            Save failed{saveError ? `: ${saveError}` : ""}{" "}
            <button type="button" className="underline" onClick={() => void saveDraft()} data-composer-retry>
              Retry
            </button>
          </span>
        )}
        {saveState === "conflict" && (
          <span className="font-medium text-charcoal">
            {saveError}{" "}
            <button type="button" className="underline" onClick={() => router.refresh()} data-composer-reload>
              Reload
            </button>
          </span>
        )}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-charcoal/70">Sends from {fromChoice?.email ?? "the mailbox"} through Gmail — it&apos;ll be in Gmail&apos;s Sent too.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-secondary min-h-[44px] md:min-h-0"
            disabled={pending || saveState === "saving" || saveState === "conflict" || !meaningful}
            onClick={async () => {
              if (await saveDraft()) {
                if (onClose) onClose();
                else router.push("/email/drafts");
              }
            }}
            data-composer-save-close
          >
            Save &amp; close
          </button>
          <button type="button" className="btn-secondary min-h-[44px] opacity-60 md:min-h-0" aria-disabled="true" aria-describedby={`nosched-${key}`} onClick={() => setInfo("Schedule send isn't available for Business Inbox emails: they go through Gmail straight away. Save it as a draft and send it when you're ready.")} data-composer-schedule-unavailable>
            Schedule send
          </button>
          <button type="submit" className="btn-primary min-h-[44px] md:min-h-0" disabled={pending || uncertain || !from || (review !== null && !checked)} data-composer-send>
            {pending ? "Sending…" : "Send now"}
          </button>
        </div>
      </div>
      <p id={`nosched-${key}`} className="text-xs text-charcoal/70">Schedule send isn&apos;t available for Business Inbox emails yet (Gmail sends them straight away). Centre emails can be scheduled.</p>

      {discarding && (
        <Modal open onClose={() => setDiscarding(false)} title="Discard this draft?">
          <div className="flex flex-col gap-4 text-sm text-charcoal" data-composer-discard-confirm>
            <p>What you&apos;ve typed here is deleted. {threadId ? "The conversation in Gmail isn't touched." : ""}</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setDiscarding(false)} autoFocus>
                Keep editing
              </button>
              <button
                type="button"
                className="btn-primary min-h-[44px]"
                onClick={async () => {
                  if (draftRef.current.id) {
                    const r = await closeInboxDraft({ id: draftRef.current.id, reason: "discarded" });
                    if (!r.ok) {
                      setDiscarding(false);
                      setSaveError(r.error);
                      return setSaveState("error");
                    }
                  }
                  setSaveState("idle");
                  setDiscarding(false);
                  if (onClose) onClose();
                  else router.push(INBOX_HREF);
                }}
                data-composer-discard-go
              >
                Discard
              </button>
            </div>
          </div>
        </Modal>
      )}
    </form>
  );
}

/** The signature as it will arrive: the same HTML, drawn in a box that the app's own styles can't reach. */
function SignaturePreview({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(150);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="margin:0;padding:0 2px 4px;background:#fff;">${html}</body></html>`;
  return (
    <iframe
      ref={frame}
      title="Your signature, as it will be sent"
      srcDoc={doc}
      sandbox="allow-same-origin allow-popups"
      className="block w-full rounded-lg border border-dashed border-charcoal/15 bg-white"
      style={{ height }}
      onLoad={() => {
        const h = frame.current?.contentDocument?.body?.scrollHeight;
        if (h) setHeight(Math.min(400, h + 4));
      }}
      data-composer-signature-preview
    />
  );
}
