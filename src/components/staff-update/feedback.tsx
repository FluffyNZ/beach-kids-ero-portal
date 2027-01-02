"use client";

import { useState, useTransition } from "react";
import { actOnFeedback } from "@/lib/actions/staff-update";
import { dayMonth, KIND_LABEL, stamp } from "@/lib/staff-update/words";
import type { Feedback, Named } from "@/lib/staff-update/types";
import { Note, Pill, suCard, suField, suLabel, suLink, suPrimary, suSoft, type Tone } from "./parts";
import { cn } from "@/lib/utils";

const STATUS: Record<Feedback["status"], { label: string; tone: Tone }> = { open: { label: "Needs a reply", tone: "amber" }, answered: { label: "Answered", tone: "lilac" }, resolved: { label: "Done", tone: "green" }, deferred: { label: "Come back to it", tone: "grey" } };

export function FeedbackList({ items, hidden, managers, me, today, onChanged, title = "What people said" }: { items: Feedback[]; hidden: number; managers: Named[]; me: string; today: string; onChanged: () => void; title?: string }) {
  const sorted = [...items].sort((a, b) => Number(b.status === "open") - Number(a.status === "open") || a.at.localeCompare(b.at));
  return (
    <section aria-label={title} className={suCard} data-su-feedback>
      <div className="p-5 pb-3"><h3 className="text-lg font-semibold text-charcoal">{title}</h3><p className="text-sm text-charcoal/75">Private to the leads named on each reply. Never shown in emails, counts or printouts.</p></div>
      {hidden > 0 && <div className="px-5 pb-3"><Note data-su-hidden="">{hidden === 1 ? "1 reply was" : `${hidden} replies were`} sent to other review leads, so you can&apos;t open {hidden === 1 ? "it" : "them"}.</Note></div>}
      {sorted.length === 0 ? <p className="border-t border-charcoal/10 p-5 text-[15px] text-charcoal/75">{hidden ? "Nothing was sent to you." : "No feedback received yet."}</p> : <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">{sorted.map((f) => <Thread key={f.id} f={f} managers={managers} me={me} today={today} onChanged={onChanged} />)}</ul>}
    </section>
  );
}

function Thread({ f, managers, me, today, onChanged }: { f: Feedback; managers: Named[]; me: string; today: string; onChanged: () => void }) {
  const [body, setBody] = useState(""), [later, setLater] = useState(""), [share, setShare] = useState(""), [more, setMore] = useState(false), [error, setError] = useState<string | null>(null), [busy, startT] = useTransition();
  const act = (a: string, p: Record<string, unknown> = {}) => startT(async () => { const r = await actOnFeedback(f.id, a, p).catch(() => ({ ok: false as const, error: "That didn't save. Try again." })); if (!r.ok) return setError(r.error); setError(null); setBody(""); setShare(""); setMore(false); onChanged(); });
  const others = managers.filter((m) => !f.seenBy.some((s) => s.id === m.id)), first = f.name.split(" ")[0];
  return (
    <li className="flex flex-col gap-3 p-5" data-su-thread={f.kind} data-status={f.status}>
      <div className="flex flex-wrap items-start justify-between gap-2"><p className="min-w-0 text-[15px] text-charcoal"><span className="font-semibold">{f.name}</span> · {KIND_LABEL[f.kind]}{f.signed && f.kind !== "say" ? " · has signed" : ""}<span className="block text-sm text-charcoal/70">{stamp(f.at)}{f.owner ? ` · ${f.owner} is following up` : ""}{f.followUpOn && f.status === "deferred" ? ` · back to it ${dayMonth(f.followUpOn)}` : ""}</span></p><Pill tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Pill></div>
      {f.body ? <p className="whitespace-pre-line break-words text-[15px] text-charcoal">{f.body}</p> : <p className="text-[15px] text-charcoal/75">{first} would like a private conversation. They didn&apos;t need to say why.</p>}
      {f.messages.map((m) => <div key={m.id} className={cn("rounded-xl px-4 py-3 text-[15px]", m.fromLead ? "ml-4 bg-lilac-50" : "mr-4 bg-charcoal/[0.04]")}><p className="text-sm font-semibold text-charcoal">{m.name} <span className="font-normal text-charcoal/70">{stamp(m.at)}</span></p><p className="whitespace-pre-line break-words text-charcoal">{m.body}</p></div>)}
      <label className="block"><span className="sr-only">Reply to {f.name}</span><textarea className={suField} rows={2} maxLength={4000} placeholder={f.kind === "korero" ? `Suggest a time to talk, just with ${first}` : `Reply privately to ${first}`} value={body} onChange={(e) => setBody(e.target.value)} data-su-reply /><span className="mt-1 block text-sm text-charcoal/70">{first} gets a private email saying there&apos;s a reply. Your words stay in Earlydesk.</span></label>
      {error && <Note tone="bad">{error}</Note>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={suPrimary} disabled={busy || !body.trim()} onClick={() => act("reply", { body })} data-su-send-reply>Send reply</button>
        {f.status !== "resolved" ? <button type="button" className={suSoft} disabled={busy} onClick={() => act("resolved")} data-su-resolve>Mark done</button> : <button type="button" className={suSoft} disabled={busy} onClick={() => act("open")}>Open again</button>}
        <button type="button" className={cn(suLink, "min-h-[44px] px-2 text-sm")} aria-expanded={more} onClick={() => setMore(!more)} data-su-more>More</button>
      </div>
      {more && (
        <div className="grid gap-4 rounded-xl border border-charcoal/10 p-4 sm:grid-cols-2">
          <label className="block"><span className={suLabel}>Who&apos;s following up</span><select className={suField} value={f.ownerId ?? ""} disabled={busy} onChange={(e) => act("own", { to: e.target.value })} data-su-owner><option value="">Nobody yet</option>{f.seenBy.map((s) => <option key={s.id} value={s.id}>{s.id === me ? "Me" : s.name}</option>)}</select></label>
          <div><label className="block"><span className={suLabel}>Come back to it on</span><input type="date" min={today} className={suField} value={later} onChange={(e) => setLater(e.target.value)} data-su-later /></label>{later && <button type="button" className={cn(suSoft, "mt-2")} disabled={busy} onClick={() => act("deferred", { followUpOn: later })} data-su-defer>Set aside until then</button>}</div>
          {others.length > 0 && <div className="sm:col-span-2"><label className="block"><span className={suLabel}>Share with another lead</span><select className={suField} value={share} onChange={(e) => setShare(e.target.value)} data-su-share-to><option value="">Keep it as it is</option>{others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select><span className="mt-1 block text-sm text-charcoal/70">Seen by {f.seenBy.map((s) => s.name).join(" and ")} now. {first} is told if you share it.</span></label>{share && <button type="button" className={cn(suSoft, "mt-2")} disabled={busy} onClick={() => act("share", { to: share })} data-su-share>Share and tell {first}</button>}</div>}
        </div>
      )}
    </li>
  );
}
