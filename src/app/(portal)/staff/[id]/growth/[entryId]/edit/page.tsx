import { notFound } from "next/navigation";
import { getEditableEntry, getGrowthViewer } from "@/lib/data/growth";
import { WorkFormPage } from "@/components/growth/edit-work";
import { GrowthNotice } from "@/components/growth/bits";
import { nzTodayDateString } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit work" };

export default async function StaffGrowthEditPage({ params }: { params: { id: string; entryId: string } }) {
  const viewer = await getGrowthViewer();
  if (!viewer) notFound();
  const e = await getEditableEntry(params.entryId, viewer);
  if (!e || e.staff.id !== params.id) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <GrowthNotice tone="denied" title="This work can't be edited" body="Only the person who added it can change it, and only while its cycle is open and it isn't archived." />
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-2xl rounded-[1.25rem] border border-charcoal/10 bg-white px-5 pt-5 sm:px-6">
      <h1 className="mb-4 text-xl font-semibold text-charcoal">Edit work</h1>
      <WorkFormPage mode="lead" staff={e.staff} me={{ profileId: viewer.profileId, name: viewer.name }} cycles={e.cycles} goals={e.goals} people={e.people} today={nzTodayDateString()} existing={e.existing} doneBase={`/staff/${params.id}/growth`} cancelHref={`/staff/${params.id}/growth/${params.entryId}`} />
    </div>
  );
}
