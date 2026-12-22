import { notFound } from "next/navigation";
import { getIeState } from "@/lib/data/evaluation";
import { FailedState, SetupState } from "@/components/evaluation/parts";
import { EvaluationWorkspace } from "@/components/evaluation/workspace";

export const metadata = { title: "Internal evaluation" };
export const dynamic = "force-dynamic";

export default async function EvaluationPage({ params, searchParams }: { params: { id: string }; searchParams?: { tab?: string; new?: string; item?: string } }) {
  const s = await getIeState(params.id);
  if (s.kind === "setup") return <SetupState />;
  if (s.kind === "failed") return <FailedState />;
  if (s.kind !== "ok" || !s.viewer.mgmt || !s.evaluation || s.evaluation.id !== params.id) notFound();
  const base = `/internal-evaluation/${params.id}`;
  return (
    <EvaluationWorkspace
      s={s}
      mode="management"
      base={base}
      tab={searchParams?.tab ?? "overview"}
      backHref="/internal-evaluation"
      sheetHref={`${base}/sheet`}
      summaryHref={`${base}/summary`}
      previewHref={`/my/evaluation?e=${params.id}`}
      newKorero={searchParams?.new === "1"}
      focusItem={searchParams?.item ?? null}
    />
  );
}
