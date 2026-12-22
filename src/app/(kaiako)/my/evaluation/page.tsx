import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyContext } from "@/lib/data/my";
import { getIeState } from "@/lib/data/evaluation";
import { ArrowLeftIcon } from "@/components/icons";
import { FailedState, FocusCard, Notice, SetupState, ieCard } from "@/components/evaluation/parts";
import { ContributeButton, MyEntries } from "@/components/evaluation/contribute";
import { formContext } from "@/components/evaluation/workspace";
import { KoreroTab, Respond } from "@/components/evaluation/korero";
import { ActionsImpactTab } from "@/components/evaluation/actions-impact";
import { decisionLabel, ieDate, ieDateTime, resultLabel } from "@/lib/evaluation/constants";

export const metadata = { title: "Our evaluation" };
export const dynamic = "force-dynamic";

// What every kaiako and reliever sees: the open focus, the team's published
// progress and their own examples. Nobody else's originals, ever.
export default async function MyEvaluationPage({ searchParams }: { searchParams?: { add?: string; e?: string } }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  if (me.state !== "ok") return null;
  const s = await getIeState(searchParams?.e ?? null);
  if (s.kind === "setup") return <SetupState />;
  if (s.kind === "failed") return <FailedState />;
  if (s.kind === "denied") return <p className="card p-4 text-sm">Internal evaluation isn&apos;t available for this login.</p>;
  const e = s.evaluation;
  const back = (
    <Link href="/my" className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
      <ArrowLeftIcon className="h-4 w-4" /> My day
    </Link>
  );
  if (!e || (e.status !== "open" && e.status !== "completed" && !s.viewer.lead)) {
    return (
      <div className="ie-font flex flex-col gap-4" data-ie-staff-empty>
        {back}
        <h1 className="text-2xl font-bold tracking-tight">Our evaluation</h1>
        <p className={`${ieCard} p-4 text-sm text-charcoal/75`}>Nothing has been shared with the team yet. When management opens a focus, it&apos;ll appear here and on My day.</p>
      </div>
    );
  }
  const ctx = formContext(s);
  const published = s.findings.filter((f) => f.status === "published");
  const decisions = s.impacts.filter((i) => i.confirmed_at);
  return (
    <div className="ie-font flex flex-col gap-5" data-ie-staff-view>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
        {s.viewer.lead && (
          <Link href="/my/evaluation/lead" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-my-ie-manage>
            Manage evaluation
          </Link>
        )}
      </div>
      <h1 className="text-2xl font-bold tracking-tight">Our evaluation</h1>
      <FocusCard e={e} />
      {ctx ? (
        <div className="flex flex-wrap gap-2">
          <ContributeButton ctx={ctx} label="Add an example" autoOpen={searchParams?.add === "1"} />
          <ContributeButton ctx={ctx} label="Record a whānau conversation" variant="secondary" source="whanau" />
        </div>
      ) : e.status === "completed" ? (
        <Notice>This focus is complete. You can still read the team&apos;s progress.</Notice>
      ) : null}

      <section aria-labelledby="ie-mine-title" className="flex flex-col gap-3">
        <h2 id="ie-mine-title" className="text-lg font-semibold">Your examples</h2>
        <p className="text-sm text-charcoal/70">Only you see your drafts. Shared examples are seen by you and the evaluation leads.</p>
        {ctx ? <MyEntries ctx={ctx} mine={s.mine} /> : <p className="text-sm text-charcoal/70">{s.mine.length} example{s.mine.length === 1 ? "" : "s"}.</p>}
      </section>

      {published.length > 0 && (
        <section aria-labelledby="ie-pub-title" className="flex flex-col gap-3" data-ie-team-progress>
          <h2 id="ie-pub-title" className="text-lg font-semibold">What the team decided</h2>
          {published.map((f) => (
            <article key={f.id} className={`${ieCard} flex flex-col gap-2 p-4`} data-ie-published={f.id}>
              <p className="whitespace-pre-line text-[15px]">{f.team_summary}</p>
              <p className="text-xs text-charcoal/70">Shared {ieDateTime(f.published_at)}</p>
              {s.viewer.staffId && <Respond evaluationId={e.id} about="finding" aboutId={f.id} label="Suggest a different interpretation" mine={s.responses.filter((r) => r.about === "finding" && r.aboutId === f.id && r.mine)} />}
            </article>
          ))}
        </section>
      )}

      {s.actions.length > 0 && (
        <section aria-labelledby="ie-try-staff" className="flex flex-col gap-3">
          <h2 id="ie-try-staff" className="sr-only">Changes we&apos;re trying</h2>
          <ActionsImpactTab evaluationId={e.id} isLead={false} isMgmt={false} viewerId={s.viewer.profileId} today={s.today} rooms={s.rooms} people={[]} actions={s.actions} impacts={[]} findings={[]} excerpts={[]} />
        </section>
      )}

      {decisions.length > 0 && (
        <section aria-labelledby="ie-dec-title" className="flex flex-col gap-2">
          <h2 id="ie-dec-title" className="text-lg font-semibold">What happened</h2>
          {decisions.map((i) => (
            <p key={i.id} className={`${ieCard} p-4 text-sm`}>
              <span className="font-semibold">{resultLabel(i.result)} · {decisionLabel(i.decision)}</span>
              {i.decision_reason && <span className="block">{i.decision_reason}</span>}
              {i.next_review_date && <span className="block text-charcoal/70">Next review {ieDate(i.next_review_date)}</span>}
            </p>
          ))}
        </section>
      )}

      {s.korero.length > 0 && (
        <section aria-labelledby="ie-k-staff" className="flex flex-col gap-3">
          <h2 id="ie-k-staff" className="text-lg font-semibold">Team kōrero</h2>
          <KoreroTab evaluationId={e.id} isLead={false} isMgmt={false} canRespond={!!s.viewer.staffId} korero={s.korero} excerpts={s.excerpts} rooms={s.rooms} responses={s.responses} findings={[]} />
        </section>
      )}

      {s.viewer.staffId && e.status === "open" && (
        <section className={`${ieCard} p-4`}>
          <h2 className="text-base font-semibold">See it differently?</h2>
          <p className="mt-1 text-sm text-charcoal/70">Tell the leads privately if you&apos;d read the examples another way.</p>
          <div className="mt-2">
            <Respond evaluationId={e.id} about="interpretation" aboutId={null} label="Suggest a different interpretation" mine={s.responses.filter((r) => r.about === "interpretation" && r.mine)} />
          </div>
        </section>
      )}
    </div>
  );
}
