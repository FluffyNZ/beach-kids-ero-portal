import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon } from "@/components/icons";
import { PayrollImport } from "@/components/staff/payroll-import";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getPayrollImports } from "@/lib/data/payroll";
import { nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Import from Smartly" };
export const dynamic = "force-dynamic";

// Staff → Import from Smartly (0113): admin logins only, like pay details.
export default async function StaffImportPage() {
  const me = await getCurrentProfile();
  const crumbs = (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/70">
      <Link href="/staff" className="rounded hover:text-charcoal hover:underline">
        Staff
      </Link>
      <ChevronRightIcon className="h-3.5 w-3.5" />
      <span aria-current="page" className="font-medium text-charcoal">
        Import from Smartly
      </span>
    </nav>
  );
  if (me?.role !== "admin") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {crumbs}
        <p className="card p-5 text-sm text-charcoal/70" data-import-refused>
          Only an admin login can import payroll information.
        </p>
      </div>
    );
  }
  const data = await getPayrollImports();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      {crumbs}
      <PageHeader
        title="Import from Smartly"
        description={data.employer ? `Payroll employer: ${data.employer}. Smartly is the source: Earlydesk never writes to it.` : "Smartly is the payroll source: Earlydesk never writes to it."}
      />
      {!data.ready ? (
        <p className="card p-5 text-sm text-charcoal/70" data-import-not-ready>
          Smartly imports need the latest database update (migration 0113) to be run in Supabase first.
        </p>
      ) : (
        <PayrollImport imports={data.imports} employer={data.employer} csvColumns={data.csvColumns} today={nzTodayDateString()} />
      )}
    </div>
  );
}
