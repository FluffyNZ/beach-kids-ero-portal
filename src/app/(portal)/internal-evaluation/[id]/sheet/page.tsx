import { notFound } from "next/navigation";
import { getIeState } from "@/lib/data/evaluation";
import { FailedState, SetupState } from "@/components/evaluation/parts";
import { DiscussionSheet } from "@/components/evaluation/print";

export const metadata = { title: "Discussion sheet" };
export const dynamic = "force-dynamic";

export default async function SheetPage({ params }: { params: { id: string } }) {
  const s = await getIeState(params.id);
  if (s.kind === "setup") return <SetupState />;
  if (s.kind === "failed") return <FailedState />;
  if (s.kind !== "ok" || !s.viewer.mgmt || !s.evaluation) notFound();
  return <DiscussionSheet s={s} back={`/internal-evaluation/${params.id}?tab=korero`} />;
}
