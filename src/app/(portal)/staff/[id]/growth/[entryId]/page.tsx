import { notFound } from "next/navigation";
import { getEntryDetail, getGrowthViewer } from "@/lib/data/growth";
import { EntryView } from "@/components/growth/entry-view";
import { GrowthNotice } from "@/components/growth/bits";
import { nzTodayDateString } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Professional growth work" };

export default async function StaffGrowthEntryPage({ params, searchParams }: { params: { id: string; entryId: string }; searchParams: { v?: string } }) {
  const viewer = await getGrowthViewer();
  if (!viewer) notFound();
  const v = Number(searchParams.v);
  const detail = await getEntryDetail(params.entryId, viewer, Number.isInteger(v) && v > 0 ? v : undefined);
  if (!detail || detail.staff.id !== params.id) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <GrowthNotice tone="denied" title="This work isn't available to you" body="It may not have been shared with you, it may have been archived, or your access may have changed." />
      </div>
    );
  }
  const base = `/staff/${params.id}/growth/${params.entryId}`;
  return (
    <div className="mx-auto w-full max-w-3xl">
      <EntryView
        detail={detail}
        viewer={{ profileId: viewer.profileId, name: viewer.name, staffId: viewer.staffId }}
        backHref={`/staff/${params.id}?tab=growth`}
        backLabel={detail.staff.name}
        editHref={`${base}/edit`}
        basePath={base}
        today={nzTodayDateString()}
      />
    </div>
  );
}
