import { getEntryDetail, getGrowthViewer } from "@/lib/data/growth";
import { EntryView } from "@/components/growth/entry-view";
import { GrowthNotice } from "@/components/growth/bits";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Shared work" };
export const dynamic = "force-dynamic";

export default async function MyGrowthEntryPage({ params, searchParams }: { params: { entryId: string }; searchParams: { v?: string; from?: string; saved?: string } }) {
  const viewer = await getGrowthViewer();
  const v = Number(searchParams.v);
  const detail = viewer ? await getEntryDetail(params.entryId, viewer, Number.isInteger(v) && v > 0 ? v : undefined) : null;
  if (!viewer || !detail) return <GrowthNotice tone="denied" title="This work isn't available to you" body="It may not have been shared with you, it may have been archived, or your access may have changed." />;
  const fromCoaching = searchParams.from === "coaching" || (detail.staff.id !== viewer.staffId && !detail.mine);
  const base = `/my/growth/${params.entryId}`;
  return (
    <div className="flex flex-col gap-3">
      {searchParams.saved && <p role="status" className="rounded-2xl bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-saved-banner>{searchParams.saved === "shared" ? "Shared." : "Saved as a draft. Only you can see it."}</p>}
      <EntryView
        detail={detail}
        viewer={{ profileId: viewer.profileId, name: viewer.name, staffId: viewer.staffId }}
        backHref={fromCoaching ? "/my/coaching" : "/my/growth"}
        backLabel={fromCoaching ? "Supporting kaiako" : "My growth"}
        editHref={`${base}/edit`}
        basePath={base}
        today={nzTodayDateString()}
      />
    </div>
  );
}
