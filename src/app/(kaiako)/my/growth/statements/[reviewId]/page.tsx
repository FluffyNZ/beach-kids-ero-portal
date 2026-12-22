import Link from "next/link";
import { getCycleSummaries, getGrowthPeople, getGrowthViewer, getReviews } from "@/lib/data/growth";
import { StatementCopy } from "@/components/growth/statement-copy";
import { GrowthNotice } from "@/components/growth/bits";

export const metadata = { title: "Annual statement" };
export const dynamic = "force-dynamic";

export default async function MyStatementPage({ params }: { params: { reviewId: string } }) {
  const viewer = await getGrowthViewer();
  if (!viewer?.staffId) return <GrowthNotice tone="denied" title="This statement isn't available to you" />;
  const [{ reviews, acks }, cycles, people] = await Promise.all([getReviews(viewer.staffId), getCycleSummaries(viewer.staffId), getGrowthPeople(viewer.staffId)]);
  const r = reviews.find((x) => x.id === params.reviewId && x.status === "issued");
  if (!r) return <GrowthNotice tone="denied" title="This statement isn't available to you" body="Only issued statements about you are shown here." />;
  return (
    <div className="flex flex-col gap-3">
      <Link href="/my/growth" className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline">← My growth</Link>
      <StatementCopy
        review={r}
        cycleTitle={cycles.find((c) => c.id === r.cycle_id)?.title ?? "Growth cycle"}
        reviewerName={people.find((p) => p.profileId === r.reviewer_id)?.name ?? "Your reviewer"}
        ack={acks.find((a) => a.review_id === r.id) ?? null}
        correctedBy={reviews.some((x) => x.supersedes_id === r.id && x.status === "issued")}
      />
    </div>
  );
}
