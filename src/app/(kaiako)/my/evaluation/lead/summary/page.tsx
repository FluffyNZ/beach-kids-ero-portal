import { redirect } from "next/navigation";
import { getMyContext } from "@/lib/data/my";
import { getIeState } from "@/lib/data/evaluation";
import { FailedState, SetupState } from "@/components/evaluation/parts";
import { EroSummaryPrint } from "@/components/evaluation/print";

export const metadata = { title: "ERO summary" };
export const dynamic = "force-dynamic";

export default async function LeadSummaryPage({ searchParams }: { searchParams?: { e?: string } }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  const s = await getIeState(searchParams?.e ?? null);
  if (s.kind === "setup") return <SetupState />;
  if (s.kind !== "ok" || !s.evaluation || !s.viewer.lead) return <FailedState />;
  const o = s.outputs.filter((x) => x.kind === "ero_summary").slice(-1)[0] ?? null;
  return <EroSummaryPrint s={s} o={o} back="/my/evaluation/lead?tab=outputs" />;
}
