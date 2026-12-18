import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { getRegistrationMoveList } from "@/lib/data/registration";
import { RegistrationMove } from "@/components/staff/registration-move";

export const metadata = { title: "Move registration details" };
export const dynamic = "force-dynamic";

// Staff → Move registration details (0140): what Earlydesk found in existing
// Qualifications notes and register documents, person by person. Only details
// that all agree are moved, and only when someone presses Move. Management logins.
export default async function RegistrationMovePage() {
  const data = await getRegistrationMoveList();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title="Move registration details"
        description="Teaching Council details found in existing Qualifications notes and register documents. Notes and documents stay as they are; nothing moved is marked verified."
        actions={<span className="flex flex-wrap gap-2"><Link href="/staff/registrations" className="btn-secondary" data-reg-move-back>Registrations</Link><Link href="/staff" className="btn-secondary">All staff</Link></span>}
      />
      {data.state === "not_authorised" && <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-reg-refused>This is only available to manager and admin logins.</p>}
      {data.state === "needs_update" && <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-reg-needs-update>Teaching Council registration records need the latest database update (0140).</p>}
      {data.state === "error" && <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">Couldn&apos;t load: {data.message}</p>}
      {data.state === "ready" && <RegistrationMove rows={data.rows} />}
    </div>
  );
}
