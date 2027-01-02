"use client";

import { CHANNEL_LABEL, DECISION_LABEL, dayMonth, range, stampDay } from "@/lib/staff-update/words";
import type { RoundView } from "@/lib/staff-update/types";
import { Back, suPrimary } from "./parts";

/** A summary for the file or a visit: counts, dates and decisions. No names, and nothing anyone wrote. */
export function RoundPrint({ v }: { v: RoundView }) {
  const r = v.round, c = r.counts, wh = v.offline.filter((o) => o.who === "whanau"), st = v.offline.filter((o) => o.who === "staff");
  const how = (l: typeof wh) => Array.from(new Set(l.map((o) => CHANNEL_LABEL[o.channel].toLowerCase()))).join(", ");
  const row = (t: string, x: React.ReactNode) => x ? <tr className="border-b border-charcoal/15 align-top"><th scope="row" className="w-44 py-2 pr-4 text-left font-semibold">{t}</th><td className="whitespace-pre-line py-2">{x}</td></tr> : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden"><Back href={`/email/staff-update/reviews/${r.id}`}>The review</Back><button type="button" className={suPrimary} onClick={() => window.print()} data-su-print-now>Print</button></div>
      <article className="ie-print rounded-2xl border border-charcoal/10 bg-white p-6 text-[15px] text-charcoal print:border-0 print:p-0 sm:p-10" data-su-summary-sheet>
        <p className="text-sm">Beach Kids Waihī · Policy review summary</p><h2 className="mt-1 text-2xl font-bold">{r.policyTitle}</h2><p>{r.purpose === "draft_review" ? "Draft" : "Approved"} version {r.version}</p>
        <table className="mt-5 w-full border-t border-charcoal/15"><tbody>
          {row("Shared with staff", v.editions.length ? v.editions.map((e) => `${e.title}, ${stampDay(e.at)}`).join("; ") : "Privately, to each person")}
          {row("Open for feedback", `${range(r.opensOn, r.feedbackUntil)} ${r.feedbackUntil.slice(0, 4)}`)}
          {row("Asked", r.question)}{row("What changed", r.changeSummary)}
          {row("Staff", `${c.assigned} asked. ${c.signed} signed that they'd read version ${r.version}.${c.away ? ` ${c.away} away.` : ""}${st.length ? ` ${st.length} ${st.length === 1 ? "record" : "records"} of reading or talking it through ${how(st)}.` : ""}`)}
          {row("Staff feedback", v.feedbackCount ? `${v.feedbackCount} ${v.feedbackCount === 1 ? "reply" : "replies"} received` : "No feedback received")}
          {row("Whānau", wh.length ? `${wh.length} ${wh.length === 1 ? "invitation or contribution" : "invitations or contributions"} recorded (${how(wh)})` : "None recorded")}
        </tbody></table>
        {v.decisions.length === 0 ? <p className="mt-6">No decision recorded yet.</p> : v.decisions.map((d) => <section key={d.id} className="mt-6 break-inside-avoid"><h3 className="text-lg font-semibold">Decision: {DECISION_LABEL[d.decision]}</h3><table className="mt-2 w-full border-t border-charcoal/15"><tbody>{row("Decided", `${stampDay(d.at)} by ${d.by}`)}{row("What we heard", d.noFeedback ? "No feedback received" : d.themes)}{row("Reason", d.reason)}{row("From", d.effectiveOn && dayMonth(d.effectiveOn))}{row("Next step", d.actionText && `${d.actionText}${d.actionOwner ? ` (${d.actionOwner})` : ""}`)}{row("Practice check", d.practiceCheckedOn ? `${dayMonth(d.practiceCheckedOn)}: ${d.practiceResult}` : d.practiceCheckOn && `Planned for ${dayMonth(d.practiceCheckOn)}`)}</tbody></table></section>)}
        <p className="mt-6 text-sm text-charcoal/75">Individual replies, private conversations and names are left out of this summary.</p>
      </article>
    </div>
  );
}
