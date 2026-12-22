import Link from "next/link";
import { notFound } from "next/navigation";
import { getStaffById } from "@/lib/data/staff";
import { getGrowthViewer, getStaffWork } from "@/lib/data/growth";
import { WorkList } from "@/components/growth/work-list";
import { GrowthNotice } from "@/components/growth/bits";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shared work" };

// Staff → person → Professional growth → View all shared work.
export default async function StaffGrowthWorkPage({ params, searchParams }: { params: { id: string }; searchParams: { cycle?: string; type?: string } }) {
  const [staff, viewer] = await Promise.all([getStaffById(params.id), getGrowthViewer()]);
  if (!staff || !viewer) notFound();
  const work = await getStaffWork(staff.id, viewer, { includeArchived: true });
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div>
        <Link href={`/staff/${staff.id}?tab=growth`} className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-lilac-700 hover:underline">← {staff.full_name}</Link>
        <h1 className="text-2xl font-semibold tracking-tight text-charcoal">Shared work</h1>
        <p className="text-sm text-charcoal/65">Work about {staff.full_name} that has been shared with you, and work you added. Each entry shows who can read it.</p>
      </div>
      {!work.ready ? (
        <GrowthNotice tone="setup" title="Professional growth isn't fully switched on yet" body="Work can be added once the 0156 database update is run." />
      ) : (
        <WorkList
          cards={work.cards}
          cycles={staff.growthCycles.map((c) => ({ id: c.id, title: c.title, status: c.status }))}
          initialCycleId={searchParams.cycle ?? null}
          initialType={searchParams.type ?? null}
          viewerId={viewer.profileId}
          hrefBase={`/staff/${staff.id}/growth`}
          emptyText="Nothing has been shared with you yet."
        />
      )}
    </div>
  );
}
