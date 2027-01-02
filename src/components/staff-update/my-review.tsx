"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { answerMyThread, markMyThreadSeen, sendMyFeedback, signReview } from "@/lib/actions/staff-update";
import { switchAccount } from "@/lib/actions/auth";
import { ArrowLeftIcon, ArrowRightIcon, CheckCircleIcon } from "@/components/icons";
import { dayMon, dayMonth, DECISION_PAST, KIND_LABEL, stamp } from "@/lib/staff-update/words";
import type { MyReview, MyThread } from "@/lib/staff-update/types";
import { Note, Pill, suField, suLink, suPrimary, suSoft } from "./parts";
import { cn } from "@/lib/utils";

const box = "mt-0.5 h-6 w-6 shrink-0 accent-[#4C3A91]";

/** Whose login this is, and the way to change it on a shared iPad. */
export function WhoBar({ name, next, guard }: { name: string; next: string; guard?: () => boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-charcoal/10 pb-2">
      <Link href="/my" className={cn(suLink, "inline-flex min-h-[44px] items-center gap-1.5 text-[15px]")}><ArrowLeftIcon className="h-4 w-4" /> My day</Link>
      <form action={switchAccount} onSubmit={(e) => { if (guard && !guard()) e.preventDefault(); }} className="flex items-center gap-2 text-[15px]"><input type="hidden" name="next" value={next} /><span className="font-medium text-charcoal" data-my-who>{name}</span><button type="submit" className={cn(suLink, "min-h-[44px]")} data-my-switch>Switch account</button></form>
    </div>
  );
}

const shortName = (n: string) => { const w = n.trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : n; };

/** One review: read, contribute, sign. Each is its own action, and nothing but the last one signs. */
export function MyReviewView({ r, name, threads, next }: { r: MyReview; name: string; threads: MyThread[]; next: string | null }) {
  const router = useRouter(), uid = useId();
  const [kind, setKind] = useState<"suggestion" | "question">("suggestion"), [body, setBody] = useState(""), [korero, setKorero] = useState(false), [read, setRead] = useState(false);
  const [error, setError] = useState<string | null>(null), [sent, setSent] = useState<string | null>(null), [busy, startT] = useTransition();
  // The same key until it's accepted, so a second tap or a retry is never a second reply.
  const key = useRef(crypto.randomUUID()), top = useRef<HTMLDivElement>(null);
  const draft = r.purpose === "draft_review", doc = draft ? "draft" : "approved policy", open = ["awaiting", "overdue", "deferred"].includes(r.state), signed = r.state === "signed";
  const leads = r.leads.map((l) => l.name), who = leads.length > 1 ? `${leads.slice(0, -1).join(", ")} and ${leads[leads.length - 1]}` : leads[0] ?? "your review lead";
  const writing = Boolean(body.trim()) || korero;
  const unsent = useRef(false);
  unsent.current = writing;
  useEffect(() => { const w = (e: BeforeUnloadEvent) => { if (unsent.current) { e.preventDefault(); e.returnValue = ""; } }; window.addEventListener("beforeunload", w); return () => window.removeEventListener("beforeunload", w); }, []);
  const feedback = () => (writing ? { kind: korero ? "korero" : kind, body, key: key.current } : null);
  const clear = () => { setBody(""); setKorero(false); key.current = crypto.randomUUID(); };
  const send = () => startT(async () => {
    setError(null);
    const f = feedback();
    if (!f) return setError("Write something first, or tick that you'd like a private kōrero.");
    const x = await sendMyFeedback(r.id, f).catch(() => ({ ok: false as const, error: "It didn't send. What you wrote is still here. Try again." }));
    if (!x.ok) return setError(x.error);
    clear(); setSent(`Sent privately to ${who}.${signed ? "" : " You haven't signed yet."}`); router.refresh();
  });
  const sign = () => startT(async () => {
    setError(null);
    if (!read) return setError(`Tick that you've read this ${doc} first.`);
    const x = await signReview(r.id, r.versionId, read, feedback()).catch(() => ({ ok: false as const, error: "We couldn't tell whether that saved. Try again: you can't sign twice." }));
    if (!x.ok) return setError(x.error);
    clear(); setSent(null); router.refresh(); top.current?.focus();
  });
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5" data-my-review={r.state}>
      <WhoBar name={shortName(name)} next={`/my/reviews/${r.id}`} guard={() => !writing || window.confirm("You haven't sent what you wrote. Switch account and lose it?")} />
      <header ref={top} tabIndex={-1} className="flex flex-col gap-2 focus:outline-none">
        <div className="flex flex-wrap items-center justify-between gap-2"><Pill tone={draft ? "amber" : "green"} data-my-kind="">{draft ? "Draft for feedback" : "Approved policy"}</Pill>{!signed && <span className={cn("text-[15px] font-semibold", r.state === "overdue" ? "text-status-action" : "text-charcoal/80")} data-my-due>{r.state === "overdue" ? `Was due ${dayMon(r.dueOn)}` : open || r.state === "upcoming" ? `Due ${dayMon(r.dueOn)}` : ""}</span>}</div>
        <h1 className="break-words text-[28px] font-bold leading-tight tracking-tight text-charcoal">{r.policyTitle}</h1>
        <p className="text-[15px] font-semibold text-lilac-700">Version {r.version} · {signed ? "Signed" : r.state === "upcoming" ? `Opens ${dayMonth(r.opensOn)}` : open ? "Review open" : r.state === "superseded" ? "Replaced" : r.state === "withdrawn" ? "Withdrawn" : "Closed"}</p>
      </header>
      {r.receipt && <div className="flex items-start gap-3 rounded-2xl bg-status-readyBg p-4" role="status" data-my-receipt={r.receipt.no}><CheckCircleIcon className="mt-0.5 h-6 w-6 shrink-0 text-[#245843]" /><div className="min-w-0 text-[15px] text-charcoal"><p className="font-semibold">Signed by {r.receipt.name}</p><p>{stamp(r.receipt.at)} · Receipt {r.receipt.no}</p><p className="mt-1 text-sm text-charcoal/80">{r.receipt.wording}</p></div></div>}
      {(r.state === "superseded" || r.state === "withdrawn") && <Note tone="warn" data-my-ended="">{r.note} {signed ? "" : "You don't need to sign this one."}{next && <> <Link href={`/my/reviews/${next}`} className={suLink} data-my-next>Open the newer version</Link></>}</Note>}
      {signed && next && <Note data-my-newer="">There&apos;s a newer version to read. Your signature stays with version {r.version}. <Link href={`/my/reviews/${next}`} className={suLink} data-my-next>Open the newer version</Link></Note>}
      {r.state === "closed" && <Note>This review has closed. Talk to {who} if there&apos;s something they should know.</Note>}
      {r.decision && <Note tone="good" data-my-decision=""><p className="font-semibold">{DECISION_PAST[r.decision.decision]}</p><p>{r.decision.summary}</p></Note>}

      {r.state === "upcoming" ? <p className="text-[15px] leading-relaxed text-charcoal/85">You can read it here from {dayMonth(r.opensOn)}. {draft ? "Until then, keep using the approved procedure." : ""}</p> : (
        <>
          {r.about && <p className="whitespace-pre-line break-words text-[15px] leading-relaxed text-charcoal/85">{r.about}</p>}
          {r.changeSummary && <div className="rounded-xl bg-lilac-50 px-4 py-3 text-[15px] text-charcoal"><p className="font-semibold">What changed</p><p className="whitespace-pre-line break-words">{r.changeSummary}</p></div>}
          {draft && <p className="text-[15px] font-medium text-charcoal">{r.compareVersion ? `Keep using approved version ${r.compareVersion} until a decision is made.` : "This isn't approved yet. Keep doing what you do now until a decision is made."}</p>}
          {r.state !== "withdrawn" && !(r.state === "superseded" && !signed) && <div className="flex flex-col gap-1"><Link href={`/my/reviews/${r.id}/read`} className={cn(suSoft, "min-h-[52px] w-full text-base")} data-my-read>Read {signed ? "the version you signed" : `full ${draft ? "draft" : "policy"}`} · Version {r.version} <ArrowRightIcon className="h-4 w-4" /></Link>{r.compareVersion && <Link href={`/my/reviews/${r.id}/read?copy=compare`} className={cn(suLink, "flex min-h-[44px] items-center justify-center text-[15px]")} data-my-compare>Compare with the approved copy</Link>}</div>}
        </>
      )}

      {(r.canFeedback || open) && (
        <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (open) sign(); else send(); }}>
          {r.canFeedback ? (
            <section className="flex flex-col gap-3 border-t border-charcoal/10 pt-5" aria-labelledby={`${uid}-q`} data-my-contribute>
              <div><h2 id={`${uid}-q`} className="break-words text-lg font-semibold text-charcoal">{r.question || (draft ? "What would help on a busy day?" : "Is anything unclear?")}</h2><p className="text-sm text-charcoal/75" data-my-seenby>Optional. Only {who} can read what you send.</p></div>
              <div role="radiogroup" aria-label="What would you like to do?" className="grid grid-cols-2 gap-2">{([["suggestion", "Suggest a change"], ["question", "Ask a question"]] as const).map(([k, l]) => <label key={k} className={cn("flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl border px-3 text-center text-[15px] font-medium focus-within:ring-2 focus-within:ring-charcoal/40", kind === k ? "border-lilac-700 bg-lilac-100 text-lilac-700" : "border-charcoal/15 bg-white text-charcoal")}><input type="radio" name={`${uid}-k`} className="sr-only" checked={kind === k} onChange={() => setKind(k)} data-my-k={k} />{l}</label>)}</div>
              <label className="block"><span className="sr-only">{kind === "question" ? "Your question" : "Your suggestion"}</span><textarea className={cn(suField, "text-base")} rows={4} maxLength={4000} value={body} onChange={(e) => { setBody(e.target.value); setSent(null); }} placeholder={kind === "question" ? "What would you like to know?" : "What would you change, or add?"} data-my-body /></label>
              <label className="flex items-start gap-3 text-base text-charcoal"><input type="checkbox" className={box} checked={korero} onChange={(e) => { setKorero(e.target.checked); setSent(null); }} data-my-korero /><span>I&apos;d like a private kōrero<span className="block text-sm text-charcoal/75">You don&apos;t need to say why.</span></span></label>
            </section>
          ) : open && <p className="border-t border-charcoal/10 pt-5 text-[15px] text-charcoal/80" data-my-fb-closed>Feedback has closed, but you can still sign that you&apos;ve read it.</p>}
          {open && (
            <section className="flex flex-col gap-4 border-t border-charcoal/10 pt-5" aria-label="Sign">
              <label className="flex items-start gap-3 text-base text-charcoal"><input type="checkbox" className={box} checked={read} onChange={(e) => { setRead(e.target.checked); setError(null); }} data-my-read-it /><span><span className="font-semibold">I&apos;ve read {draft ? `this draft, version ${r.version}` : `the approved policy, version ${r.version}`}.</span><span className="block text-sm text-charcoal/75">My signature confirms I&apos;ve read it.{draft ? " It doesn't mean I agree with it." : ""}</span></span></label>
              {writing && r.canFeedback && <p className="rounded-xl bg-lilac-50 px-4 py-3 text-[15px] text-charcoal" role="status" data-my-with>{korero ? "Your request for a private kōrero" : kind === "question" ? "Your question" : "Your suggestion"} will be sent to {who} with your signature.</p>}
            </section>
          )}
          {error && <Note tone="bad" data-my-error="">{error}</Note>}
          {sent && <Note tone="good" data-my-sent="">{sent}</Note>}
          <div className="flex flex-col gap-1">
            {open && <button type="submit" disabled={busy} className={cn(suPrimary, "min-h-[52px] w-full text-base")} data-my-sign>{busy ? "Saving…" : <>Sign as {shortName(name)} <ArrowRightIcon className="h-4 w-4" /></>}</button>}
            {r.canFeedback && <button type="button" disabled={busy || (!writing && !open)} onClick={send} className={open ? cn(suLink, "min-h-[48px] text-[15px]") : cn(suPrimary, "min-h-[52px] w-full text-base")} data-my-send>{open ? "Send feedback without signing" : "Send feedback"}</button>}
          </div>
        </form>
      )}
      {!r.canFeedback && sent && <Note tone="good" data-my-sent="">{sent}</Note>}
      <Threads threads={threads} />
    </div>
  );
}

/** What I've sent and what came back. Only me and the people named can see it. */
export function Threads({ threads, showAbout = false }: { threads: MyThread[]; showAbout?: boolean }) {
  if (!threads.length) return null;
  return <section id="replies" aria-labelledby="my-threads" className="flex scroll-mt-20 flex-col gap-3 border-t border-charcoal/10 pt-5"><h2 id="my-threads" className="text-lg font-semibold text-charcoal">Your replies</h2>{threads.map((t) => <MyThreadCard key={t.id} t={t} showAbout={showAbout} />)}</section>;
}
function MyThreadCard({ t, showAbout }: { t: MyThread; showAbout: boolean }) {
  const router = useRouter();
  const [body, setBody] = useState(""), [error, setError] = useState<string | null>(null), [busy, startT] = useTransition(), [open, setOpen] = useState(t.unread > 0);
  useEffect(() => { if (t.unread > 0) void markMyThreadSeen(t.id).catch(() => undefined); }, [t.id, t.unread]);
  return (
    <article className="card flex flex-col gap-3 p-4" data-my-thread={t.kind}>
      <p className="text-[15px] text-charcoal"><span className="font-semibold">{KIND_LABEL[t.kind]}</span>{showAbout ? ` · ${t.about}` : ""}{t.unread > 0 && <span className="ml-2 rounded-full bg-lilac-700 px-2 py-0.5 text-xs font-semibold text-white">New reply</span>}<span className="block text-sm text-charcoal/75">{stamp(t.at)} · Seen only by {t.seenBy.join(" and ") || "your review lead"}</span></p>
      {t.body && <p className="whitespace-pre-line break-words text-[15px] text-charcoal">{t.body}</p>}
      {t.messages.map((m) => <div key={m.id} className={cn("rounded-xl px-4 py-3 text-[15px] text-charcoal", m.fromLead ? "bg-lilac-50" : "ml-4 bg-charcoal/[0.04]")} data-my-message={m.fromLead ? "lead" : "me"}><p className="text-sm font-semibold">{m.fromLead ? m.name : "You"} <span className="font-normal text-charcoal/75">{stamp(m.at)}</span></p><p className="whitespace-pre-line break-words">{m.body}</p></div>)}
      {t.messages.length === 0 && <p className="text-sm text-charcoal/75">{t.status === "resolved" ? "Marked as done." : "Waiting for a reply."}</p>}
      {open ? <div className="flex flex-col gap-2"><textarea aria-label="Write back" className={cn(suField, "text-base")} rows={2} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} data-my-answer />{error && <Note tone="bad">{error}</Note>}<button type="button" className={cn(suSoft, "self-start")} disabled={busy || !body.trim()} onClick={() => startT(async () => { const r = await answerMyThread(t.id, body).catch(() => ({ ok: false as const, error: "It didn't send. Try again." })); if (!r.ok) return setError(r.error); setBody(""); setOpen(false); router.refresh(); })} data-my-answer-send>Send</button></div> : t.messages.length > 0 && <button type="button" className={cn(suLink, "min-h-[44px] self-start text-sm")} onClick={() => setOpen(true)}>Write back</button>}
    </article>
  );
}
