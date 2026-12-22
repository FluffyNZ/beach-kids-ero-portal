import { notFound } from "next/navigation";
import { getIeState } from "@/lib/data/evaluation";
import { FailedState, SetupState } from "@/components/evaluation/parts";
import { EroSummaryPrint } from "@/components/evaluation/print";

export const metadata = { title: "ERO summary" };
export const dynamic = "force-dynamic";

export default async function SummaryPage({ params }: { params: { id: string } }) {
  const s = await getIeState(params.id);
  if (s.kind === "setup") return <SetupState />;
  if (s.kind === "failed") return <FailedState />;
  if (s.kind !== "ok" || !s.viewer.mgmt || !s.evaluation) notFound();
  const o = s.outputs.filter((x) => x.kind === "ero_summary").slice(-1)[0] ?? null;
  return <EroSummaryPrint s={s} o={o} back={`/internal-evaluation/${params.id}?tab=outputs`} />;
}
