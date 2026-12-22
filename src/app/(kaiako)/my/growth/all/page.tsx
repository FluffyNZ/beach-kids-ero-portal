import Link from "next/link";
import { getMyGrowth } from "@/lib/data/growth";
import { WorkList } from "@/components/growth/work-list";
import { GrowthNotice } from "@/components/growth/bits";

export const metadata = { title: "My work" };
export const dynamic = "force-dynamic";

export default async function MyGrowthAllPage({ searchParams }: { searchParams?: { cycle?: string; type?: string } }) {
  const g = await getMyGrowth();
  if (g.state !== "ok" || !g.viewer) return <GrowthNotice tone="denied" title="There's no private workspace for this login" />;
  return (
    <div className="flex flex-col gap-4">
      <Link href="/my/growth" className="inline-flex min-h-[44px] items-center gap-2 self-start font-semibold text-lilac-700 hover:underline">← My growth</Link>
      <h1 className="text-2xl font-bold tracking-tight text-charcoal">My work</h1>
      <WorkList cards={g.cards} cycles={g.cycles.map((c) => ({ id: c.id, title: c.title, status: c.status }))} initialCycleId={searchParams?.cycle ?? null} initialType={searchParams?.type ?? null} viewerId={g.viewer.profileId} hrefBase="/my/growth" emptyText="Nothing yet. A sentence is enough to start." />
    </div>
  );
}
