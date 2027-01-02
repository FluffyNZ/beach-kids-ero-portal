"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { prepareUpdate } from "@/lib/actions/staff-update";
import { addMonth, clock, dayMonth, firstOfMonth, monthName, monthYear, stamp, weekday } from "@/lib/staff-update/words";
import { PLAN_2027 } from "@/lib/staff-update/ideas";
import { nzParts } from "@/lib/nz-time";
import type { EditionRow, HomeData } from "@/lib/staff-update/types";
import { Kpi, KpiBand, Note, Pill, suCard, suField, suLink, suPrimary, suSoft, type Tone } from "./parts";
import { cn } from "@/lib/utils";

const statusOf = (e: EditionRow): { label: string; tone: Tone } =>
  e.status === "draft" ? (e.holdReason ? { label: "Held for review", tone: "red" } : { label: "Draft for review", tone: "lilac" }) : e.status === "scheduled" ? { label: "Approved and scheduled", tone: "green" } : { label: "Sent", tone: "green" };

/** Email → Staff Update: one month at a time, with the next thing to do. */
export function MonthHome({ data, month: start }: { data: HomeData; month: string }) {
  const router = useRouter();
  const [month, setMonth] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [busy, startT] = useTransition();
  const now = firstOfMonth(data.today);
  const monthly = data.editions.filter((e) => e.kind === "monthly");
  const months = useMemo(() => Array.from(new Set([...[0, 1, 2, 3].map((n) => addMonth(now, n)), ...data.editions.map((e) => e.month), month])).sort(), [now, data.editions, month]);
  const e = monthly.find((x) => x.month === month) ?? null;
  const corrections = data.editions.filter((x) => x.kind === "correction" && x.month === month);
  const canPrepare = month >= now && month <= addMonth(now, 3);
  const plan = PLAN_2027.find((p) => p.month === month);
  const earlier = monthly.filter((x) => x.status === "published" && x.month !== month);
  const report = e ? `/email/staff-update/${e.id}/responses` : "";

  const prepare = () =>
    startT(async () => {
      setError(null);
      const r = await prepareUpdate(month);
      if (!r.ok) return setError(r.error);
      router.push(`/email/staff-update/${r.id}`);
    });

  return (
    <div className="flex flex-col gap-5" data-su-home>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex flex-col">
          <span className="mb-1.5 text-sm font-medium text-charcoal">Month</span>
          <select className={cn(suField, "w-56")} value={month} onChange={(x) => { setMonth(x.target.value); setError(null); window.history.replaceState(null, "", `${window.location.pathname}?${(() => { const q = new URLSearchParams(window.location.search); q.set("month", x.target.value.slice(0, 7)); return q; })()}`); }} data-su-month>
            {months.map((m) => <option key={m} value={m}>{monthYear(m)}{m === now ? " (now)" : ""}</option>)}
          </select>
        </label>
        <Link href="/email/staff-update/settings" className={cn(suLink, "inline-flex min-h-[44px] items-center text-sm")}>Settings and planning</Link>
      </div>

      {data.openReplies > 0 && <Note data-su-open-replies="">{data.openReplies === 1 ? "1 reply is" : `${data.openReplies} replies are`} waiting for you. They stay here until someone answers, even after the month has gone.</Note>}
      {data.settings.autoPrepare && data.settings.lastError && !monthly.some((x) => x.month === addMonth(now)) && <Note tone="warn">The automatic draft for {monthName(addMonth(now))} couldn&apos;t be prepared. Choose the month above and prepare it yourself.</Note>}

      <section aria-labelledby="su-title" className={cn(suCard, "p-5 sm:p-7")} data-su-card={e?.status ?? "none"}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-charcoal/70">Staff update</p>
            <h2 id="su-title" className="mt-1 text-2xl font-bold tracking-tight text-charcoal">{e?.title ?? `${monthName(month)} at Beach Kids`}</h2>
          </div>
          {e ? <Pill tone={statusOf(e).tone} data-su-status="">{statusOf(e).label}</Pill> : <Pill tone="grey" data-su-status="">Not started</Pill>}
        </div>
        <p className="mt-1 text-[15px] text-charcoal/75" data-su-when>
          {!e ? (canPrepare ? (data.settings.autoPrepare && month === addMonth(now) ? `A draft is prepared for you on ${dayMonth(`${now.slice(0, 8)}${data.settings.prepareDay}`)}. You can start sooner.` : "Start with suggestions from your policies, calendar and past decisions.") : "No staff update went out this month.")
            : e.status === "published" ? `Sent ${stamp(e.publishedAt!)}. Approved by ${e.approvedBy}.`
            : e.status === "scheduled" ? `Sends ${weekday(nzParts(e.sendAt!).date)} at ${clock(nzParts(e.sendAt!).time)}. Approved by ${e.approvedBy}.`
            : e.sendDate ? `Proposed send: ${weekday(e.sendDate)} at ${clock(e.sendTime)}. Nothing goes until it's approved.` : "Choose a send date. Nothing goes until it's approved."}
        </p>
        {e?.status === "draft" && e.holdReason && <div className="mt-4"><Note tone="bad" data-su-hold="">{e.holdReason}</Note></div>}
        {e?.status === "published" && (
          <div className="mt-5">
            {e.counts.assigned > 0 ? (
              <KpiBand>
                <Kpi n={e.counts.signed} of={e.counts.assigned} label="Signed" hint="Exact version" href={`${report}?show=signed`} />
                <Kpi n={e.counts.due + e.counts.upcoming} label={e.counts.upcoming ? "Not signed yet" : "Still due"} hint={e.counts.due ? "Remind privately" : e.counts.upcoming ? "Opens later" : "Nobody to remind"} href={`${report}?show=due`} />
                <Kpi n={e.counts.away} label="Away" hint="Revisit on return" href={`${report}?show=away`} />
                <Kpi n={e.counts.questions} label="Questions" hint="Need a reply" href={`${report}?show=questions`} />
              </KpiBand>
            ) : <Note>This update had no policy review.</Note>}
            {(e.delivery.trouble > 0 || e.delivery.notEmailed > 0) && <p className="mt-3 text-sm text-charcoal"><Link href={`${report}#emails`} className={suLink}>{e.delivery.trouble + e.delivery.notEmailed === 1 ? "1 person didn't" : `${e.delivery.trouble + e.delivery.notEmailed} people didn't`} get the email</Link>. Plan a paper copy, or fix the address and send it.</p>}
          </div>
        )}
        {error && <div className="mt-4"><Note tone="bad">{error}</Note></div>}
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-charcoal/10 pt-5">
          {!e ? canPrepare && <button type="button" className={suPrimary} disabled={busy} onClick={prepare} data-su-prepare>{busy ? "Preparing…" : "Prepare update"}</button>
            : e.status === "draft" ? <Link href={`/email/staff-update/${e.id}`} className={suPrimary} data-su-continue>Continue draft</Link>
            : e.status === "scheduled" ? <Link href={`/email/staff-update/${e.id}`} className={suPrimary} data-su-view>View what&apos;s approved</Link>
            : <><Link href={report} className={suPrimary} data-su-responses>View responses</Link><Link href={`/email/staff-update/${e.id}`} className={suSoft}>See the update</Link></>}
        </div>
      </section>

      {corrections.map((c) => (
        <section key={c.id} className={cn(suCard, "flex flex-wrap items-center justify-between gap-3 p-4")} data-su-correction={c.status}>
          <span className="min-w-0"><span className="block font-semibold text-charcoal">{c.subject || c.title}</span><span className="text-sm text-charcoal/70">{statusOf(c).label}</span></span>
          <Link href={c.status === "published" ? `/email/staff-update/${c.id}/responses` : `/email/staff-update/${c.id}`} className={suSoft}>{c.status === "draft" ? "Continue" : "View"}</Link>
        </section>
      ))}

      {plan && (!e || e.status === "draft") && (
        <section aria-labelledby="su-plan" className="rounded-2xl bg-[#E3F1EC] p-5 text-[#245048]">
          <h3 id="su-plan" className="font-semibold">An idea for {monthName(month)}: {plan.focus}</h3>
          <p className="mt-1 text-[15px]">“{plan.ask}”</p>
          <p className="mt-1 text-sm">Suggested review dates: {dayMonth(plan.opens)} to {dayMonth(plan.due)}. Nothing is booked until you choose it.</p>
        </section>
      )}

      {earlier.length > 0 && (
        <section aria-labelledby="su-earlier">
          <h3 id="su-earlier" className="mb-2 text-lg font-semibold text-charcoal">Earlier updates</h3>
          <ul className={cn(suCard, "divide-y divide-charcoal/10")}>
            {earlier.map((x) => (
              <li key={x.id}>
                <Link href={`/email/staff-update/${x.id}/responses`} className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-lilac-50">
                  <span className="font-medium text-charcoal">{monthYear(x.month)}</span>
                  <span className="text-sm text-charcoal/70">{x.counts.assigned ? `${x.counts.signed} of ${x.counts.assigned} signed${x.counts.questions ? ` · ${x.counts.questions} ${x.counts.questions === 1 ? "question" : "questions"} open` : ""}` : "No review"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
