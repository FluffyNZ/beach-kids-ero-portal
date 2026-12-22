import Link from "next/link";
import { getIeState } from "@/lib/data/evaluation";
import { PageHeader } from "@/components/ui/page-header";
import { FailedState, SetupState, StatusChip, ieCard } from "@/components/evaluation/parts";
import { EvaluationForm } from "@/components/evaluation/setup";
import { ieDate } from "@/lib/evaluation/constants";
import { cn } from "@/lib/utils";

export const metadata = { title: "Internal evaluation" };
export const dynamic = "force-dynamic";

// Management's list: one shared centre focus at a time, earlier ones kept.
// Creating one here never shares it; that's a separate "open" step.
export default async function InternalEvaluationPage({ searchParams }: { searchParams?: { new?: string; parent?: string } }) {
  const s = await getIeState(null);
  if (s.kind === "setup") return <div className="flex flex-col gap-5"><PageHeader title="Internal evaluation" /><SetupState /></div>;
  if (s.kind === "failed") return <div className="flex flex-col gap-5"><PageHeader title="Internal evaluation" /><FailedState /></div>;
  if (s.kind !== "ok" || !s.viewer.mgmt) return <PageHeader title="Internal evaluation" description="This page is for management." />;
  const creating = searchParams?.new === "1";
  const parent = searchParams?.parent && s.evaluations.some((x) => x.id === searchParams.parent) ? searchParams.parent : null;
  const current = s.evaluations.find((x) => x.status === "open");
  const rest = s.evaluations.filter((x) => x.id !== current?.id);
  return (
    <div className="ie-font flex flex-col gap-5" data-ie-list>
      <PageHeader
        title="Internal evaluation"
        description="Curriculum evaluation for Regulation 43: one shared question, examples from the rooms, team kōrero, a change to try and a check on the difference it made."
        actions={!creating ? <Link href="/internal-evaluation?new=1" className="btn-primary" data-ie-create>New evaluation</Link> : undefined}
      />
      {creating && (
        <div className="flex flex-col gap-3">
          {parent && <p className="rounded-xl bg-lilac-50 px-4 py-2 text-sm">A new focus under the same theme. The earlier one is kept as it is.</p>}
          <EvaluationForm e={null} parentId={parent} />
          <Link href="/internal-evaluation" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Cancel</Link>
        </div>
      )}
      {current ? (
        <Link href={`/internal-evaluation/${current.id}`} className={cn(ieCard, "flex flex-col gap-2 p-5 hover:border-lilac-400")} data-ie-current>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">Current focus{current.planYear ? ` · ${current.planYear}` : ""}</span>
            <StatusChip stage={current.stage} status={current.status} />
          </span>
          <span className="text-xl font-bold">{current.themeTitle}</span>
          <span className="text-[15px] text-charcoal/85">{current.shortQuestion}</span>
        </Link>
      ) : (
        !creating && <p className={cn(ieCard, "p-5 text-sm text-charcoal/75")} data-ie-none-open>No focus is open. Staff see nothing until one is opened.</p>
      )}
      {rest.length > 0 && (
        <section aria-labelledby="ie-others" className="flex flex-col gap-2">
          <h2 id="ie-others" className="text-lg font-semibold">Drafts and earlier evaluations</h2>
          <ul className={cn(ieCard, "divide-y divide-charcoal/10")}>
            {rest.map((x) => (
              <li key={x.id}>
                <Link href={`/internal-evaluation/${x.id}`} className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-charcoal/[0.02]" data-ie-row={x.id}>
                  <span className="min-w-0">
                    <span className="block font-medium">{x.themeTitle}</span>
                    <span className="block text-sm text-charcoal/70">{x.shortQuestion}{x.startDate ? ` · from ${ieDate(x.startDate)}` : " · not scheduled"}{x.parentId ? " · follows an earlier focus" : ""}</span>
                  </span>
                  <StatusChip stage={x.stage} status={x.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
