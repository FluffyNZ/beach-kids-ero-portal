import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { getSafetyData } from "@/lib/data/safety-checks";
import { getPoliceVetsDue } from "@/lib/data/police-vets";
import { SafetyOverview } from "@/components/staff/safety-overview";

export const metadata = { title: "Safety checking" };
export const dynamic = "force-dynamic";

// Staff → Safety checking: everyone's safety check status in one place
// (0134). Admin logins only.
export default async function SafetyCheckingPage({ searchParams }: { searchParams: { show?: string } }) {
  const [data, vetsDue] = await Promise.all([getSafetyData(), getPoliceVetsDue().catch(() => null)]);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title="Safety checking"
        description="Children's Act 2014 safety checks for every current staff member: when each was done and when the next is due."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/staff" className="btn-secondary">
              All staff
            </Link>
            {data.state === "ready" && (
              <Link href="/staff/safety-checking/register" className="btn-primary" data-safety-register>
                Register
              </Link>
            )}
          </div>
        }
      />
      {data.state === "not_authorised" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-safety-refused>
          Safety checking records are only available to admin logins.
        </p>
      )}
      {data.state === "needs_update" && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-safety-needs-update>
          Safety checking needs the latest database update (0134) before it can be used.
        </p>
      )}
      {data.state === "error" && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          Safety checking couldn&apos;t be loaded. Refresh the page to try again.
        </p>
      )}
      {vetsDue && vetsDue.length > 0 && (
        <section id="police-vets-due" aria-label="Police vet results due for destruction" className="scroll-mt-6 rounded-2xl border border-status-attention/40 bg-status-attentionBg px-5 py-4 text-sm text-charcoal" data-pv-due-list>
          <h2 className="text-base font-semibold">Police vet results due for secure destruction</h2>
          <p className="mt-1 text-charcoal/80">These people have left. Open each person&apos;s Police vet results and press Destroy; nothing is destroyed automatically.</p>
          <ul className="mt-2 flex flex-col gap-1">
            {vetsDue.map((d) => (
              <li key={d.staffId}>
                <Link href={`/staff/${d.staffId}?tab=documents#panel-police-vets`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  {d.name}
                </Link>
                <span className="text-charcoal/75"> · {d.count} {d.count === 1 ? "result" : "results"}{d.endDate ? ` · left ${d.endDate.split("-").reverse().join("/")}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.state === "ready" && <SafetyOverview people={data.people} former={data.former} initialShow={searchParams.show ?? ""} />}
    </div>
  );
}
