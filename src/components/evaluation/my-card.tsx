import Link from "next/link";
import { ChevronRightIcon, TargetIcon } from "@/components/icons";
import type { IeState } from "@/lib/evaluation/types";
import { ieDate, ieTime, stageChip } from "@/lib/evaluation/constants";
import { ContributeButton } from "./contribute";
import { formContext } from "./workspace";

/** "Our evaluation" on My day. Quiet when there's nothing shared, and it can
 * never take My day down: any failure simply leaves the card out. */
export function MyEvaluationCard({ s }: { s: IeState | null }) {
  if (!s || s.kind !== "ok") return null;
  const e = s.evaluation;
  if (!e || (e.status !== "open" && !(e.status === "draft" && s.viewer.lead))) return null;
  const ctx = formContext(s);
  const draft = s.mine.find((m) => m.status === "draft") ?? null;
  const next = s.korero.filter((k) => k.meetDate && k.meetDate >= s.today && k.status === "planned").sort((a, b) => a.meetDate!.localeCompare(b.meetDate!))[0];
  const myAction = s.actions.find((a) => a.mine && a.status === "active") ?? s.actions.find((a) => a.status === "active");
  const followUp = next
    ? `Next kōrero ${ieDate(next.meetDate, { weekday: true, year: false })}${next.meetTime ? `, ${ieTime(next.meetTime)}` : ""}`
    : myAction?.trialTo
      ? `Trying a change until ${ieDate(myAction.trialTo, { year: false })}`
      : myAction?.revisitDate
        ? `Follow-up ${ieDate(myAction.revisitDate, { year: false })}`
        : null;
  return (
    <section aria-labelledby="ie-my-title" className="card ie-font flex flex-col gap-3 p-4" data-my-evaluation>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-lilac-100 text-lilac-700">
          <TargetIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="ie-my-title" className="font-semibold text-charcoal">Our evaluation</h2>
            <span className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-semibold text-lilac-700">{stageChip(e.stage, e.status)}</span>
          </div>
          <p className="mt-1 text-[15px] text-charcoal">{e.short_question}</p>
          {followUp && <p className="mt-1 text-sm text-charcoal/70">{followUp}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {ctx && <ContributeButton ctx={ctx} label="Add an example" testId="my-add" />}
        {ctx && draft && <ContributeButton ctx={ctx} label="Continue draft" variant="secondary" draft={draft} testId="my-draft" />}
        <Link href="/my/evaluation" className="inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-my-ie-progress>
          View progress <ChevronRightIcon className="h-4 w-4" />
        </Link>
      </div>
      {s.viewer.lead && (
        <Link href="/my/evaluation/lead" className="self-start border-t border-charcoal/10 pt-2 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-my-ie-manage>
          Manage evaluation
        </Link>
      )}
    </section>
  );
}
