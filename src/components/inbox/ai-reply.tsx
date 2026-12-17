"use client";

import { useState, useTransition } from "react";
import { aiReplyDraft, type AiReplyResult } from "@/lib/actions/inbox-ai";
import { formatUsd, LIMITS, type DraftFlag } from "@/lib/ai/writing-rules";
import type { AiReplySetup } from "@/lib/data/ai-writing";
import { cn } from "@/lib/utils";

const REFINE = ["Shorter", "Friendlier", "More formal", "Say we'll check and come back to them"];

export type AiReviewState = { flags: DraftFlag[]; questions: string[] } | null;

/** "Write reply with AI", inside the reply box (not a separate chat or
 * sidebar). The draft goes into the reply for the person to check, change
 * and send themselves. Anything it wasn't told (an amount, a date, a
 * promise) is listed to check, and Send waits until they've ticked that
 * they have. */
export function AiReplyBar({
  setup,
  threadId,
  messageId,
  currentReply,
  onDraft,
  onReview,
  disabled,
  signing,
}: {
  setup: AiReplySetup;
  threadId: string;
  messageId: string;
  /** What's typed above the quoted email now. */
  currentReply: () => string;
  /** Puts the draft into the reply box. */
  onDraft: (text: string) => void;
  /** Points to check before sending (null: nothing to check). */
  onReview: (state: AiReviewState) => void;
  disabled?: boolean;
  /** The composer's signature, when it has the signature selector: read at each request, so rewriting keeps what's chosen. */
  signing?: () => { signatureAdded: boolean; words: string[]; signAs: string | null };
}) {
  const [open, setOpen] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [refine, setRefine] = useState("");
  const [signAs, setSignAs] = useState(setup.defaultSigner ?? "");
  const [res, setRes] = useState<AiReplyResult | null>(null);
  const [lastDraft, setLastDraft] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const place = (text: string) => {
    const typed = currentReply().trim();
    if (typed && typed !== (lastDraft ?? "").trim()) return setConfirmReplace(text);
    onDraft(text);
    setLastDraft(text);
  };

  const run = (mode: "write" | "refine") =>
    start(async () => {
      const r = await aiReplyDraft({
        threadId,
        messageId,
        instructions: mode === "refine" ? refine : instructions,
        previous: mode === "refine" ? currentReply() : null,
        ...(signing
          ? (() => {
              const sg = signing();
              return { signAs: sg.signAs, signatureAdded: sg.signatureAdded, signatureWords: sg.words };
            })()
          : { signAs: signAs || null }),
      });
      setRes(r);
      if (!r.ok) return;
      onReview(r.flags.length || r.status === "needs_info" ? { flags: r.flags, questions: r.status === "needs_info" ? r.questions : [] } : null);
      if (r.status === "draft" && r.body) {
        if (mode === "refine") {
          onDraft(r.body);
          setLastDraft(r.body);
          setRefine("");
        } else place(r.body);
      }
    });

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={disabled} onClick={() => setOpen(true)} data-ai-reply-open>
          Write reply with AI
        </button>
        <span className="text-xs text-charcoal/70">A draft for you to check and send. Nothing is sent by the AI.</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-lilac-200 bg-lilac-50/60 px-3 py-3 text-sm text-charcoal" data-ai-reply>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1">
          <span className="font-medium">What should the reply say? (optional)</span>
          <input
            className="input"
            value={instructions}
            maxLength={LIMITS.instruction}
            placeholder="For example: Yes, Thursdays are fine from 1 March. Thank them for letting us know."
            onChange={(e) => setInstructions(e.target.value)}
            disabled={pending}
            data-ai-reply-instructions
          />
        </label>
        {!signing && setup.signers.length > 0 && (
          <label className="flex flex-col gap-1">
            <span className="font-medium">Sign as</span>
            <select className="input" value={signAs} onChange={(e) => setSignAs(e.target.value)} disabled={pending} data-ai-reply-sign-as>
              <option value="">The centre</option>
              {setup.signers.map((s) => (
                <option key={s.staffId} value={s.staffId}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="flex gap-2">
          <button type="button" className="btn-primary px-3 py-1.5" disabled={pending || disabled} onClick={() => run("write")} data-ai-reply-write>
            {pending ? "Writing…" : res?.ok ? "Write again" : "Write draft"}
          </button>
          <button
            type="button"
            className="btn-ghost px-2 py-1.5"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              setRes(null);
              onReview(null);
            }}
            data-ai-reply-close
          >
            Close
          </button>
        </span>
      </div>
      <p className="text-xs text-charcoal/70">Only facts you give it (or in the centre&apos;s knowledge) are used. It won&apos;t agree to changes, confirm places or promise discounts unless you say so here.</p>

      {confirmReplace && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2" data-ai-reply-confirm>
          <span>Replace what you&apos;ve typed with the AI draft?</span>
          <button
            type="button"
            className="btn-secondary px-3 py-1"
            onClick={() => {
              onDraft(confirmReplace);
              setLastDraft(confirmReplace);
              setConfirmReplace(null);
            }}
            data-ai-reply-replace
          >
            Replace
          </button>
          <button type="button" className="btn-ghost px-3 py-1" onClick={() => setConfirmReplace(null)} data-ai-reply-keep>
            Keep mine
          </button>
        </div>
      )}

      {res && !res.ok && (
        <p role="alert" className="rounded-lg border border-status-action/40 bg-status-actionBg px-3 py-2" data-ai-reply-error={res.reason}>
          {res.error}
        </p>
      )}

      {res && res.ok && (
        <div className="flex flex-col gap-2" data-ai-reply-result={res.status}>
          {res.status === "needs_info" && (
            <div className="rounded-lg bg-status-attentionBg px-3 py-2" data-ai-reply-questions>
              <p className="font-medium">Before it can write a full reply, it needs to know:</p>
              <ul className="list-disc pl-5">
                {res.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs">Type the answers above and press Write again{res.body ? ", or use its holding reply for now." : "."}</p>
              {res.body && (
                <button type="button" className="btn-secondary mt-2 px-3 py-1" onClick={() => place(res.body)} data-ai-reply-use-holding>
                  Use the holding reply
                </button>
              )}
            </div>
          )}
          {res.flags.length > 0 && (
            <ul className="flex flex-col gap-1" data-ai-reply-flags>
              {res.flags.map((f, i) => (
                <li key={i} className="rounded-lg bg-status-actionBg px-3 py-1.5" data-ai-reply-flag={f.kind}>
                  Check: {f.text}
                </li>
              ))}
            </ul>
          )}
          {res.notes.length > 0 && (
            <ul className="text-xs text-charcoal/80" data-ai-reply-notes>
              {res.notes.map((n, i) => (
                <li key={i}>Note: {n}</li>
              ))}
            </ul>
          )}
          {res.status === "draft" && (
            <div className="flex flex-col gap-1.5 border-t border-lilac-200 pt-2">
              <span className="font-medium">Change the draft</span>
              <div className="flex flex-wrap gap-1.5">
                {REFINE.map((q) => (
                  <button key={q} type="button" className={cn("rounded-full border px-3 py-1 text-xs", refine === q ? "border-charcoal bg-white" : "border-charcoal/15 bg-white/60 hover:bg-white")} disabled={pending} onClick={() => setRefine(q)} data-ai-reply-quick={q}>
                    {q}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input className="input flex-1" value={refine} maxLength={LIMITS.instruction} placeholder="Or say what to change" onChange={(e) => setRefine(e.target.value)} disabled={pending} data-ai-reply-refine-text />
                <button type="button" className="btn-secondary px-3 py-1.5" disabled={pending || !refine.trim()} onClick={() => run("refine")} data-ai-reply-refine>
                  {pending ? "Changing…" : "Change it"}
                </button>
              </div>
            </div>
          )}
          <p className="text-xs text-charcoal/70" data-ai-reply-shared>
            Shared with the AI: {(res.shared ?? []).join(", ")}. Estimated cost {formatUsd(res.costUsd)}.
          </p>
        </div>
      )}
    </div>
  );
}
