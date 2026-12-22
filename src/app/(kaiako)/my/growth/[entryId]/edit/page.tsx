import { getEditableEntry, getGrowthViewer } from "@/lib/data/growth";
import { WorkFormPage } from "@/components/growth/edit-work";
import { GrowthNotice } from "@/components/growth/bits";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Edit work" };
export const dynamic = "force-dynamic";

export default async function MyGrowthEditPage({ params }: { params: { entryId: string } }) {
  const viewer = await getGrowthViewer();
  const e = viewer ? await getEditableEntry(params.entryId, viewer) : null;
  if (!viewer || !e) return <GrowthNotice tone="denied" title="This work can't be edited" body="Only the person who added it can change it, and only while its cycle is open and it isn't archived." />;
  const self = e.staff.id === viewer.staffId;
  return (
    <div className="-mt-5 sm:mt-0 sm:rounded-2xl sm:border sm:border-charcoal/10 sm:bg-white sm:px-6">
      <WorkFormPage
        mode={self ? "self" : "lead"}
        observation={!self && e.existing.workType === "observation"}
        staff={e.staff}
        me={{ profileId: viewer.profileId, name: viewer.name }}
        cycles={e.cycles}
        goals={e.goals}
        people={e.people}
        today={nzTodayDateString()}
        existing={e.existing}
        doneBase="/my/growth"
        cancelHref={`/my/growth/${params.entryId}`}
      />
    </div>
  );
}
