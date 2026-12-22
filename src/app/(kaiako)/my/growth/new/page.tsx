import { getMyGrowth } from "@/lib/data/growth";
import { WorkFormPage } from "@/components/growth/edit-work";
import { GrowthNotice } from "@/components/growth/bits";

export const metadata = { title: "Add work" };
export const dynamic = "force-dynamic";

export default async function MyGrowthNewPage({ searchParams }: { searchParams?: { source?: string; sourceKind?: string; label?: string; type?: string; date?: string; title?: string } }) {
  const g = await getMyGrowth();
  if (g.state !== "ok" || !g.staff || !g.viewer) return <GrowthNotice tone="denied" title="There's no private workspace for this login" body="My growth needs a login linked to your own staff record." />;
  const open = g.cycles.filter((c) => c.status === "open");
  if (!open.length) return <GrowthNotice title="You don't have an open growth cycle" body="Management starts cycles." />;
  const s = searchParams ?? {};
  const source = s.source && s.sourceKind ? { kind: s.sourceKind, id: s.source, label: s.label ?? "Linked record", workType: s.type, title: s.title, workDate: s.date } : null;
  return (
    <div className="-mt-5 sm:mt-0 sm:rounded-2xl sm:border sm:border-charcoal/10 sm:bg-white sm:px-6">
      <WorkFormPage
        mode="self"
        staff={g.staff}
        me={{ profileId: g.viewer.profileId, name: g.viewer.name }}
        cycles={g.cycles.map((c) => ({ id: c.id, title: c.title, status: c.status }))}
        goals={g.cycles.flatMap((c) => c.goals.map((x) => ({ id: x.id, cycleId: c.id, description: x.description, isFocus: x.is_focus })))}
        people={g.people}
        today={g.today}
        source={source}
        doneBase="/my/growth"
        cancelHref="/my/growth"
      />
    </div>
  );
}
