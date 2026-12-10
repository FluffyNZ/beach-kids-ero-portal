import { getChildrenList } from "@/lib/data/children";
import { getRosterRooms } from "@/lib/data/roster";
import { getStaffList } from "@/lib/data/staff";
import { NewRecordPageClient } from "@/components/accident-illness/new-record-page-client";
import { PageHeader } from "@/components/ui/page-header";
import { Breadcrumb } from "@/components/health-safety/hs-ui";

export const metadata = { title: "New accident & illness record" };

export const dynamic = "force-dynamic";

export default async function NewAccidentIllnessRecordPage() {
  const [allChildren, rooms, staff] = await Promise.all([
    // Both active and left children, and current and former staff — an old
    // paper form might well name someone who's since moved on, and they
    // still need to be findable and selectable here.
    getChildrenList(),
    getRosterRooms(),
    getStaffList(),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Breadcrumb
        items={[
          { href: "/records", label: "Health & Safety" },
          { href: "/records/accidents-illness", label: "Accidents & illness" },
          { label: "New record" },
        ]}
      />

      <PageHeader
        title="New Accident & Illness record"
        description="Upload a photo of a completed, signed form — or several at once for a stack of different incidents — and check what comes back, or fill one in by hand."
      />

      <NewRecordPageClient allChildren={allChildren} rooms={rooms} staff={staff} />
    </div>
  );
}
