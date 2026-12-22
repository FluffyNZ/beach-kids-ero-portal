import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyContext } from "@/lib/data/my";
import { getIeState } from "@/lib/data/evaluation";
import { FailedState, SetupState } from "@/components/evaluation/parts";
import { EvaluationWorkspace } from "@/components/evaluation/workspace";

export const metadata = { title: "Internal evaluation" };
export const dynamic = "force-dynamic";

// The lead view (e.g. Rochelle's), scoped by the database to the evaluation
// she leads. A role title or a name never decides this: only an active lead
// assignment made by management, for this login.
export default async function LeadEvaluationPage({ searchParams }: { searchParams?: { tab?: string; new?: string; item?: string; e?: string } }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  if (me.state !== "ok") return null;
  const s = await getIeState(searchParams?.e ?? null);
  if (s.kind === "setup") return <SetupState />;
  if (s.kind === "failed") return <FailedState />;
  if (s.kind !== "ok" || !s.evaluation || !s.viewer.lead) {
    return (
      <div className="card p-5" data-ie-not-lead>
        <h1 className="text-lg font-semibold">You&apos;re not an evaluation lead</h1>
        <p className="mt-1 text-sm text-charcoal/75">Management chooses evaluation leads. You can still add examples and follow the team&apos;s progress.</p>
        <Link href="/my/evaluation" className="mt-3 inline-block text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">Our evaluation</Link>
      </div>
    );
  }
  const q = searchParams?.e ? `?e=${s.evaluation.id}` : "";
  return (
    <div className="relative left-1/2 w-[min(72rem,calc(100vw-2rem))] -translate-x-1/2">
      <EvaluationWorkspace
        s={s}
        mode="lead"
        base={`/my/evaluation/lead${q}`}
        tab={searchParams?.tab ?? "overview"}
        backHref="/my"
        sheetHref={`/my/evaluation/lead/sheet${q}`}
        summaryHref={`/my/evaluation/lead/summary${q}`}
        newKorero={searchParams?.new === "1"}
        focusItem={searchParams?.item ?? null}
      />
    </div>
  );
}
