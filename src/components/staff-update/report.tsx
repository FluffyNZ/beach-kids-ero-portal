"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { changeLink, retryDelivery, startCorrection } from "@/lib/actions/staff-update";
import { dayMonth, stamp } from "@/lib/staff-update/words";
import type { Delivery, ReportData } from "@/lib/staff-update/types";
import { Back, Kpi, KpiBand, Note, Pill, suCard, suLink, suPrimary, suSoft, type Tone } from "./parts";
import { FeedbackList } from "./feedback";
import { cn } from "@/lib/utils";

const DELIVERY: Record<Delivery["status"], { label: string; tone: Tone }> = { queued: { label: "Waiting to send", tone: "lilac" }, sending: { label: "Sending", tone: "lilac" }, sent: { label: "Emailed", tone: "green" }, failed: { label: "Not sent", tone: "red" }, held: { label: "Held", tone: "amber" }, unsure: { label: "Not sure it went", tone: "amber" }, not_emailed: { label: "Not emailed", tone: "amber" }, skipped: { label: "Not needed", tone: "grey" } };

/** After sending: signatures, questions and emails, each counted on its own. */
export function Report({ d }: { d: ReportData }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null), [busy, startT] = useTransition();
  const e = d.row, c = e.counts, live = d.rounds.filter((r) => r.status === "open" && !r.stale);
  const updates = d.deliveries.filter((x) => x.kind === "update"), trouble = updates.filter((x) => ["failed", "held", "unsure", "not_emailed"].includes(x.status)), reminders = d.deliveries.filter((x) => x.kind !== "update" && x.status !== "skipped");
  const one = live.length === 1 ? live[0] : d.rounds.length === 1 ? d.rounds[0] : null;
  const to = (q: string) => (one ? `/email/staff-update/reviews/${one.id}?show=${q}` : "#reviews");
  useEffect(() => { if (e.delivery.waiting) { const t = setTimeout(() => router.refresh(), 8000); return () => clearTimeout(t); } }, [e.delivery.waiting, router]);
  return (
    <div className="flex flex-col gap-5" data-su-report>
      <Back href={`/email/staff-update?month=${e.month.slice(0, 7)}`}>Staff Update</Back>
      <section aria-labelledby="su-rep" className={cn(suCard, "p-5 sm:p-7")}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 id="su-rep" className="break-words text-2xl font-bold tracking-tight text-charcoal">{e.title}</h2><p className="mt-1 text-[15px] text-charcoal/75">Sent {stamp(e.publishedAt!)}. Approved by {e.approvedBy}.</p></div>
          <div className="flex flex-wrap gap-2"><Link href={`/email/staff-update/${e.id}`} className={suSoft}>See the update</Link><button type="button" className={suSoft} disabled={busy} onClick={() => startT(async () => { const r = await startCorrection(e.id); if (!r.ok) return setError(r.error); router.push(`/email/staff-update/${r.id}`); })} data-su-correct>Prepare a correction</button></div></div>
        {error && <div className="mt-3"><Note tone="bad">{error}</Note></div>}
        {d.rounds.length > 0 ? <div className="mt-5"><KpiBand><Kpi n={c.signed} of={c.assigned} label="Signed" hint="Exact version" href={to("signed")} /><Kpi n={c.due + c.upcoming} label={c.upcoming ? "Not signed yet" : "Still due"} hint={c.due ? "Remind privately" : c.upcoming ? "Opens later" : "Nobody to remind"} href={to("due")} /><Kpi n={c.away} label="Away" hint="Revisit on return" href={to("away")} /><Kpi n={c.questions} label="Questions" hint="Need a reply" href={to("questions")} /></KpiBand>
          <p className="mt-3 text-[15px] text-charcoal/75">{d.rounds.length > 1 ? `${c.people} people have ${c.assigned} reviews between them. ` : ""}{c.suggestions ? `${c.suggestions === 1 ? "1 suggestion is" : `${c.suggestions} suggestions are`} waiting to be read. ` : ""}Someone can have signed and still be waiting for an answer.</p></div> : <div className="mt-5"><Note>This update had no policy review.</Note></div>}
      </section>

      {d.rounds.length > 0 && <section id="reviews" aria-labelledby="su-rev" className="scroll-mt-4"><h3 id="su-rev" className="mb-2 text-lg font-semibold text-charcoal">Policy reviews</h3>
        <ul className="flex flex-col gap-3">{d.rounds.map((r) => (
          <li key={r.id} className={cn(suCard, "flex flex-wrap items-center justify-between gap-4 p-5")} data-su-report-round={r.version}>
            <div className="min-w-0 flex-1 basis-60"><p className="font-semibold text-charcoal">{r.policyTitle} <span className="font-normal text-charcoal/75">· {r.purpose === "draft_review" ? "draft" : "approved"} version {r.version}</span></p><p className="mt-0.5 text-[15px] text-charcoal/75">{r.status === "replaced" || r.stale ? "Replaced by a newer version" : r.status === "withdrawn" ? "Withdrawn" : r.status === "decided" ? "Decision recorded" : r.status === "closed" ? "Closed" : d.today < r.opensOn ? `Opens ${dayMonth(r.opensOn)}` : `Open until ${dayMonth(r.dueOn)}`} · {r.counts.signed} of {r.counts.assigned} signed{r.counts.questions ? ` · ${r.counts.questions} ${r.counts.questions === 1 ? "question" : "questions"} to answer` : ""}</p></div>
            <Link href={`/email/staff-update/reviews/${r.id}`} className={r === one || live.includes(r) ? suPrimary : suSoft} data-su-open-round>{live.includes(r) ? "See who needs time" : "Open"}</Link>
          </li>))}</ul></section>}

      {(d.says.length > 0 || d.saysHidden > 0) && <FeedbackList title="Replies to the update" items={d.says} hidden={d.saysHidden} managers={d.managers} me={d.me} today={d.today} onChanged={() => router.refresh()} />}

      <section id="emails" aria-labelledby="su-em" className={cn(suCard, "scroll-mt-4")} data-su-emails>
        <div className="p-5 pb-3"><h3 id="su-em" className="text-lg font-semibold text-charcoal">Emails</h3><p className="text-[15px] text-charcoal/75">{e.delivery.sent} of {e.delivery.total} accepted by the sending service{e.delivery.waiting ? `, ${e.delivery.waiting} still going` : ""}. Earlydesk can&apos;t tell whether an email was opened.{reminders.length ? ` ${reminders.length} ${reminders.length === 1 ? "reminder or private note" : "reminders and private notes"} sent.` : ""}</p></div>
        {trouble.length > 0 && <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">{trouble.map((x) => <Copy key={x.id} x={x} can={d.canApprove} onDone={() => router.refresh()} />)}</ul>}
        <details className="border-t border-charcoal/10"><summary className={cn(suLink, "flex min-h-[48px] cursor-pointer items-center px-5 text-sm")}>Everyone&apos;s copy and private link</summary><ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">{updates.map((x) => <LinkRow key={x.id} x={x} can={d.canApprove} onDone={() => router.refresh()} />)}</ul></details>
      </section>
    </div>
  );
}

function Copy({ x, can, onDone }: { x: Delivery; can: boolean; onDone: () => void }) {
  const [busy, startT] = useTransition(), [error, setError] = useState<string | null>(null);
  const go = (again: boolean) => startT(async () => { const r = await retryDelivery(x.id, x.nowEmail, again).catch(() => ({ ok: false as const, error: "That didn't work. Try again." })); if (!r.ok) return setError(r.error); onDone(); });
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3" data-su-copy={x.status}>
      <div className="min-w-0 flex-1 basis-60"><p className="font-medium text-charcoal">{x.name}</p><p className="text-sm text-charcoal/75">{x.reason} {x.status === "unsure" ? "" : "Until it goes, plan a paper copy or a conversation."}</p>{error && <p role="alert" className="text-sm font-medium text-status-action">{error}</p>}</div>
      <Pill tone={DELIVERY[x.status].tone}>{DELIVERY[x.status].label}</Pill>
      {can && <span className="flex flex-wrap gap-2">{x.status === "unsure" && <button type="button" className={suSoft} disabled={busy} onClick={() => go(false)}>They got it</button>}{x.nowEmail ? <button type="button" className={suSoft} disabled={busy} onClick={() => go(true)} data-su-retry>{busy ? "Sending…" : x.status === "unsure" ? "Send again" : `Send to ${x.nowEmail}`}</button> : x.staffId && <Link href={`/staff/${x.staffId}`} className={suSoft}>Add an email address</Link>}</span>}
    </li>
  );
}

/** One person's copy. Their link is never shown here: opening it would be opening their page. */
function LinkRow({ x, can, onDone }: { x: Delivery; can: boolean; onDone: () => void }) {
  const [busy, startT] = useTransition(), [sure, setSure] = useState(false), [error, setError] = useState<string | null>(null);
  const go = (send: boolean) => startT(async () => { const r = await changeLink(x.id, send).catch(() => ({ ok: false as const, error: "That didn't work. Try again." })); if (!r.ok) return setError(r.error); setError(null); setSure(false); onDone(); });
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2.5 text-sm" data-su-link={x.name}>
      <span className="min-w-0 flex-1 basis-40 break-words text-charcoal">{x.name}{x.linkEnded && <span className="text-charcoal/75"> · link ended</span>}{error && <span role="alert" className="block font-medium text-status-action">{error}</span>}</span>
      <Pill tone={DELIVERY[x.status].tone}>{DELIVERY[x.status].label}</Pill>
      {can && x.status === "sent" && (sure ? <span className="flex flex-wrap gap-2"><button type="button" className={suSoft} disabled={busy} onClick={() => go(true)} data-su-link-new>{busy ? "Working…" : "Send a new link"}</button>{!x.linkEnded && <button type="button" className={suSoft} disabled={busy} onClick={() => go(false)} data-su-link-end>Just cancel it</button>}</span> : <button type="button" className={cn(suLink, "min-h-[44px]")} onClick={() => setSure(true)} data-su-link-open>{x.linkEnded ? "New link" : "Cancel or replace link"}</button>)}
    </li>
  );
}
