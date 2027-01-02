"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@/components/icons";
import { clock, dayMon, dayMonth, monthYear, range, SECTION_LABEL, stampDay, weekday, weekdayLong } from "@/lib/staff-update/words";
import { dateHeading, sectionOrder } from "@/lib/staff-update/render";
import type { CopyItem, LinkHome, MyData, MyEdition, MyReview } from "@/lib/staff-update/types";
import { Note, Pill, suField, suLabel, suLink, suPrimary, suSoft } from "./parts";
import { SentList, Threads, WhoBar } from "./my-review";
import { useSu } from "./su-context";
import { cn } from "@/lib/utils";

const line = (r: MyReview) => r.state === "signed" ? `Signed ${stampDay(r.receipt!.at)} · Receipt ${r.receipt!.no}` : r.state === "upcoming" ? `Opens ${dayMonth(r.opensOn)}` : r.state === "overdue" ? `Was due ${dayMonth(r.dueOn)}` : r.state === "awaiting" || r.state === "deferred" ? `Sign by ${dayMonth(r.dueOn)}` : r.state === "superseded" ? "Replaced by a newer version" : r.state === "withdrawn" ? "Withdrawn" : "Closed";

export function MyUpdates({ d }: { d: MyData }) {
  const todo = d.reviews.filter((r) => ["awaiting", "overdue", "deferred"].includes(r.state)), soon = d.reviews.filter((r) => r.state === "upcoming"), past = d.reviews.filter((r) => !todo.includes(r) && !soon.includes(r)).sort((a, b) => (b.receipt?.at ?? b.dueOn).localeCompare(a.receipt?.at ?? a.dueOn));
  const list = (title: string, rs: MyReview[], k: string) => rs.length > 0 && <section aria-labelledby={`my-${k}`}><h2 id={`my-${k}`} className="mb-2 text-lg font-semibold text-charcoal">{title}</h2><ul className="card divide-y divide-charcoal/10 overflow-hidden" data-my-list={k}>{rs.map((r) => <li key={r.id}><Link href={`/my/reviews/${r.id}`} className="flex min-h-[64px] items-center gap-3 px-4 py-3 hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal/40"><span className="min-w-0 flex-1"><span className="block break-words font-medium text-charcoal">{r.policyTitle}</span><span className={cn("block text-sm", r.state === "overdue" ? "font-medium text-status-action" : "text-charcoal/75")}>{r.purpose === "draft_review" ? "Draft" : "Approved"} version {r.version} · {line(r)}</span></span><ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/60" /></Link></li>)}</ul></section>;
  return (
    <div className="flex flex-col gap-6" data-my-updates>
      <WhoBar name={d.name} next="/my/reviews" />
      <h1 className="text-2xl font-bold tracking-tight text-charcoal">Updates and reviews</h1>
      {todo.length === 0 && <Note tone="good" data-my-none="">{soon.length ? `Nothing to do yet. Your next review opens ${dayMonth(soon[0].opensOn)}.` : "You're up to date. There's nothing to sign."}</Note>}
      {list("To read and sign", todo, "todo")}{list("Coming up", soon, "soon")}
      <Threads threads={d.threads} showAbout />
      {list("Finished", past, "past")}
      {d.editions.length > 0 && <section aria-labelledby="my-eds"><h2 id="my-eds" className="mb-2 text-lg font-semibold text-charcoal">Staff updates</h2><ul className="card divide-y divide-charcoal/10 overflow-hidden" data-my-editions>{d.editions.map((e) => <li key={e.id}><Link href={`/my/updates/${e.id}`} className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3 hover:bg-lilac-50"><span className="font-medium text-charcoal">{e.kind === "correction" ? `Correction · ${monthYear(e.month)}` : monthYear(e.month)}</span><span className="flex items-center gap-2 text-sm text-charcoal/75">{stampDay(e.at)} <ChevronRightIcon className="h-4 w-4" /></span></Link></li>)}</ul></section>}
    </div>
  );
}

/** The update itself, with anything that has changed on the calendar since. */
export function MyEditionView({ c, name, reviews = null, children }: { c: MyEdition; name: string; reviews?: MyReview[] | null; children?: React.ReactNode }) {
  const su = useSu(), e = c.edition;
  const mine = (id?: string | null) => reviews?.find((x) => x.id === id) ?? null;
  const now = (i: CopyItem) => { const n = c.current[i.id]; if (!n) return null; if (n.gone) return "This has since been taken off the calendar."; const bits = [n.start && n.start !== i.startsOn && `it's now ${n.end && n.end !== n.start ? range(n.start, n.end) : weekdayLong(n.start)}`, n.from && `from ${clock(n.from)}${n.to ? ` to ${clock(n.to)}` : ""}`, n.note && n.note !== i.body && n.note].filter(Boolean); return `Changed since this went out${bits.length ? `: ${bits.join(", ")}` : ""}.`; };
  const dates = (items: CopyItem[]) => <ul className="flex flex-col gap-4">{[...items].sort((a, b) => (a.startsOn ?? "").localeCompare(b.startsOn ?? "")).map((i) => <li key={i.id} className="grid gap-x-4 sm:grid-cols-[110px_minmax(0,1fr)]" data-my-date={i.title}><span className="text-[15px] font-semibold text-lilac-700">{i.startsOn && (i.endsOn && i.endsOn !== i.startsOn ? range(i.startsOn, i.endsOn, true) : weekday(i.startsOn))}</span><div className="min-w-0"><p className="break-words font-semibold text-charcoal">{i.title}{i.observedOn ? ` · Observed on ${weekdayLong(i.observedOn)}` : ""}</p>{i.body && <p className="whitespace-pre-line text-[15px] text-charcoal/80">{i.body}</p>}{i.prep && <p className="text-[15px] text-charcoal/80">Prepare: {i.prep}</p>}{(i.lead || i.deadline) && <p className="text-sm text-charcoal/75">{[i.lead && `Lead: ${i.lead}`, i.deadline && `ready by ${dayMon(i.deadline)}`].filter(Boolean).join(", ").replace(/^ready/, "Ready")}</p>}{now(i) && <p className="mt-1 rounded-lg bg-status-attentionBg px-3 py-2 text-sm font-medium text-charcoal" data-my-changed>{now(i)}</p>}</div></li>)}</ul>;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5" data-my-edition>
      <WhoBar name={name} next={`/my/updates/${e.id}`} />
      <article className="overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
        <header className="bg-[#E6DFFA] bg-[length:auto_58%] bg-[position:right_bottom] bg-no-repeat px-5 pb-24 pt-6 sm:bg-[length:cover] sm:px-8 sm:pb-16" style={{ backgroundImage: "url(/email/coast-staff.png)" }}><p className="text-xs font-bold uppercase tracking-[0.1em] text-lilac-700">{monthYear(e.month)} / {e.kind === "correction" ? "Correction" : "Team update"}</p><h1 className="mt-1 text-[28px] leading-tight text-[#35244E]">This month at<span className="block text-4xl font-bold">Beach Kids</span></h1></header>
        <div className="flex flex-col gap-6 p-5 sm:p-8">
          <div><p className="text-lg font-semibold text-charcoal">{e.greeting}</p><p className="whitespace-pre-line break-words text-base leading-relaxed text-charcoal/90">{e.intro}</p></div>
          {c.rounds.map((r) => <section key={r.id} className="rounded-2xl bg-lilac-100 p-5"><div className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-lilac-700"><span className="uppercase tracking-wide">{r.heading ? r.policyTitle : r.purpose === "draft_review" ? "A draft for feedback" : "Policy to read"}</span><span>{range(r.opensOn, r.dueOn)}</span></div><h2 className="mt-1 text-xl font-bold text-[#35244E]">{r.heading || r.policyTitle}</h2><p className="mt-1 whitespace-pre-line text-[15px] text-charcoal/90">{r.scenario || r.question}</p>{mine(r.assignmentId)?.receipt && <p className="mt-3 text-[15px] font-semibold text-[#245843]" data-my-done>{line(mine(r.assignmentId)!)}</p>}<Link href={su.review(r.assignmentId!)} className={cn(mine(r.assignmentId)?.receipt ? suSoft : suPrimary, "mt-4")} data-my-open>{!reviews ? "View my review" : mine(r.assignmentId)?.receipt ? "See what I signed" : mine(r.assignmentId)?.state === "upcoming" ? `Opens ${dayMonth(r.opensOn)}` : "Read and sign"}</Link></section>)}
          {sectionOrder(c.items).map((s) => { const items = c.items.filter((i) => i.section === s); return <section key={s} className="border-t border-charcoal/10 pt-5"><h2 className="mb-3 text-xl font-bold text-charcoal">{s === "date" ? dateHeading(items, e.month) : s === "extra" && items.length === 1 && items[0].title ? items[0].title : SECTION_LABEL[s]}</h2>{s === "date" ? dates(items) : <div className="flex flex-col gap-3">{items.map((i) => <div key={i.id}>{i.title && !(s === "extra" && items.length === 1) && <p className="font-semibold text-charcoal">{i.title}</p>}<p className="whitespace-pre-line break-words text-base text-charcoal/90">{i.body}</p></div>)}</div>}</section>; })}
          <p className="border-t border-charcoal/10 pt-5 text-base text-charcoal/90">{e.signoff}<span className="block font-semibold text-charcoal">{e.signoffNames}</span></p>
        </div>
      </article>
      {children}
      {c.replyTo && <SayBox id={e.id} to={c.replyTo} />}
    </div>
  );
}

function SayBox({ id, to }: { id: string; to: string }) {
  const su = useSu();
  const [body, setBody] = useState(""), [done, setDone] = useState(false), [error, setError] = useState<string | null>(null), [busy, startT] = useTransition(), key = useRef(crypto.randomUUID());
  if (done) return <Note tone="good" data-my-said="">Sent privately to {to}. {su.link ? "A reply will come in its own private email." : "Any reply will be in My day."}</Note>;
  return <form id="say" className="card flex scroll-mt-20 flex-col gap-3 p-5" onSubmit={(e) => { e.preventDefault(); startT(async () => { const r = await su.say(id, body, key.current).catch(() => ({ ok: false as const, error: "It didn't send. Try again." })); if (!r.ok) return setError(r.error); setDone(true); }); }} data-my-say><label className="block"><span className={suLabel}>Tell {to.split(" ")[0]} something</span><textarea className={cn(suField, "text-base")} rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} data-my-say-body /><span className="mt-1 block text-sm text-charcoal/75">Private. Only {to} can read it.</span></label>{error && <Note tone="bad">{error}</Note>}<button type="submit" className={cn(suPrimary, "self-start")} disabled={busy || !body.trim()} data-my-say-send>{busy ? "Sending…" : "Send"}</button></form>;
}

/** Someone's private page from their email: the update, what they're asked to sign, and a way to reply. */
export function LinkHomeView({ d }: { d: LinkHome }) {
  const su = useSu(), rs = d.reviews ?? [], inEdition = new Set((d.edition?.rounds ?? []).map((r) => r.assignmentId)), extra = rs.filter((r) => !inEdition.has(r.id) && ["awaiting", "overdue", "deferred", "upcoming"].includes(r.state));
  if (d.scope === "reply") return <div className="mx-auto flex w-full max-w-xl flex-col gap-5" data-link-reply><WhoBar name={d.name} next="" /><h1 className="text-2xl font-bold tracking-tight text-charcoal">Your private reply</h1><Threads threads={d.threads ?? []} showAbout plain /><p className="text-sm text-charcoal/75">This page only shows this conversation. Please don&apos;t forward its email.</p></div>;
  const more = extra.length > 0 && <section aria-labelledby="link-more"><h2 id="link-more" className="mb-2 text-lg font-semibold text-charcoal">{d.edition ? "Also for you" : "To read and sign"}</h2><ul className="card divide-y divide-charcoal/10 overflow-hidden" data-my-list="more">{extra.map((r) => <li key={r.id}><Link href={su.review(r.id)} className="flex min-h-[64px] items-center gap-3 px-4 py-3 hover:bg-lilac-50"><span className="min-w-0 flex-1"><span className="block break-words font-medium text-charcoal">{r.policyTitle}</span><span className="block text-sm text-charcoal/75">{r.purpose === "draft_review" ? "Draft" : "Approved"} version {r.version} · {line(r)}</span></span><ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/60" /></Link></li>)}</ul></section>;
  const sent = <SentList items={d.sent ?? []} showAbout />;
  return d.edition ? <MyEditionView c={d.edition} name={d.name} reviews={rs}>{more}{sent}</MyEditionView> : <div className="mx-auto flex w-full max-w-2xl flex-col gap-5"><WhoBar name={d.name} next="" />{more || <Note tone="good">You&apos;re up to date. There&apos;s nothing to sign.</Note>}{sent}</div>;
}
