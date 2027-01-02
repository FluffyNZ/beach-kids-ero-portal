import Link from "next/link";
import { dayMonth, DECISION_LABEL, range, stampDay } from "@/lib/staff-update/words";
import type { PolicyTeamReview } from "@/lib/staff-update/types";

/** Under Review & history: what staff were asked to read, and what was decided. Counts and decisions only, never what anyone wrote. */
export function TeamReviews({ items }: { items: PolicyTeamReview[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="team-heading" className="card p-4 sm:p-5" data-team-reviews>
      <h2 id="team-heading" className="text-lg font-semibold text-charcoal">Team reviews</h2>
      <p className="mb-3 text-sm text-charcoal/70">From the monthly staff update. A team review isn&apos;t a formal review or an approval unless one was recorded.</p>
      <ol className="divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
        {items.map(({ round: r, decisions, whanau, feedbackCount }) => (
          <li key={r.id} className="px-3.5 py-3 text-sm text-charcoal" data-team-review={r.version}>
            <p className="font-medium">{r.purpose === "draft_review" ? "Draft" : "Approved"} version {r.version} · {range(r.opensOn, r.dueOn)} {r.dueOn.slice(0, 4)}</p>
            <p className="text-charcoal/75">{r.counts.signed} of {r.counts.assigned} signed that they&apos;d read it · {feedbackCount ? `${feedbackCount} ${feedbackCount === 1 ? "reply" : "replies"}` : "no feedback received"}{whanau ? ` · ${whanau} whānau ${whanau === 1 ? "record" : "records"}` : ""}</p>
            {decisions.map((d) => <p key={d.id} className="mt-1"><span className="font-medium">{DECISION_LABEL[d.decision]}</span>, {stampDay(d.at)} by {d.by}: {d.reason}{d.practiceCheckedOn ? ` Checked in practice ${dayMonth(d.practiceCheckedOn)}.` : d.practiceCheckOn ? ` Practice check ${dayMonth(d.practiceCheckOn)}.` : ""}</p>)}
            <Link href={`/email/staff-update/reviews/${r.id}`} className="mt-1 inline-flex min-h-[40px] items-center font-medium text-lilac-700 underline-offset-4 hover:underline">Open this review</Link>{r.counts.signed > 0 && <Link href={`/email/staff-update/reviews/${r.id}?print=signatures`} className="ml-4 inline-flex min-h-[40px] items-center font-medium text-lilac-700 underline-offset-4 hover:underline" data-team-signoff>Policy and sign-off sheet</Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}
