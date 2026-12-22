import { redirect } from "next/navigation";
import { getMyContext } from "@/lib/data/my";
import { getIeState } from "@/lib/data/evaluation";
import { FailedState, SetupState } from "@/components/evaluation/parts";
import { DiscussionSheet } from "@/components/evaluation/print";

export const metadata = { title: "Discussion sheet" };
export const dynamic = "force-dynamic";

export default async function LeadSheetPage({ searchParams }: { searchParams?: { e?: string } }) {
  const me = await getMyContext();
  if (!me) redirect("/login");
  const s = await getIeState(searchParams?.e ?? null);
  if (s.kind === "setup") return <SetupState />;
  if (s.kind !== "ok" || !s.evaluation || !s.viewer.lead) return <FailedState />;
  return <DiscussionSheet s={s} back="/my/evaluation/lead?tab=korero" />;
}
