import Link from "next/link";
import { notFound } from "next/navigation";
import { getAccidentIllnessRecordById } from "@/lib/data/accident-illness";
import { getChildrenList } from "@/lib/data/children";
import { getRosterRooms } from "@/lib/data/roster";
import { getStaffList } from "@/lib/data/staff";
import { RecordForm } from "@/components/accident-illness/record-form";
import { EvidencePhoto } from "@/components/accident-illness/evidence-photo";
import { PageHeader } from "@/components/ui/page-header";
import { Breadcrumb } from "@/components/health-safety/hs-ui";
import { formatShortDate } from "@/lib/utils";

export const metadata = { title: "Accident & illness record" };

export const dynamic = "force-dynamic";

export default async function AccidentIllnessRecordPage({ params }: { params: { id: string } }) {
  const [record, allChildren, rooms, staff] = await Promise.all([
    getAccidentIllnessRecordById(params.id),
    getChildrenList(),
    getRosterRooms(),
    getStaffList(),
  ]);

  if (!record) notFound();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Breadcrumb
        items={[
          { href: "/records", label: "Health & Safety" },
          { href: "/records/accidents-illness", label: "Accidents & illness" },
          { label: record.child_name },
        ]}
      />

      <PageHeader
        title={record.child_name}
        description={`Accident & illness record · ${formatShortDate(record.incident_date)}`}
        actions={
          <Link href={`/children/${record.child_id}`} className="btn-secondary">
            View child profile
          </Link>
        }
      />

      <section aria-labelledby="ai-form-photo" className="card p-4 sm:p-5">
        <h2 id="ai-form-photo" className="mb-3 text-base font-semibold text-charcoal">
          Signed paper form
        </h2>
        <EvidencePhoto recordId={record.id} photoUrl={record.evidencePhotoUrl} />
      </section>

      <section aria-labelledby="ai-details" className="card p-4 sm:p-5">
        <h2 id="ai-details" className="mb-3 text-base font-semibold text-charcoal">
          Record details
        </h2>
        <RecordForm record={record} allChildren={allChildren} rooms={rooms} staff={staff} />
      </section>
    </div>
  );
}
