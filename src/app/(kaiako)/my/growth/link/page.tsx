import { FEATURES } from "@/lib/features";
import { getLinkSources, getMyGrowth } from "@/lib/data/growth";
import { LinkExisting } from "@/components/growth/link-existing";
import { GrowthNotice } from "@/components/growth/bits";

export const metadata = { title: "Link existing work" };
export const dynamic = "force-dynamic";

export default async function LinkExistingPage() {
  const g = await getMyGrowth();
  if (g.state !== "ok" || !g.staff || !g.viewer) return <GrowthNotice tone="denied" title="There's no private workspace for this login" />;
  if (!g.current) return <GrowthNotice title="You don't have an open growth cycle" body="Management starts cycles." />;
  const sources = await getLinkSources(g.staff.id, g.viewer, FEATURES.learningStories);
  return (
    <div className="lg:relative lg:left-1/2 lg:w-[min(76rem,calc(100vw-3rem))] lg:-translate-x-1/2">
      <LinkExisting sources={sources} cycleId={g.current.id} staffName={g.staff.name} cycleTitle={g.current.title} today={g.today} />
    </div>
  );
}
