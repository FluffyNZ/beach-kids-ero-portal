import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon } from "@/components/icons";
import { PayParityDesk } from "@/components/staff/pay-parity-desk";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getPayParityHome } from "@/lib/data/pay-parity-home";
import { PayParityEmailList } from "@/components/staff/pay-parity-emails";

export const metadata = { title: "Pay parity" };
export const dynamic = "force-dynamic";

// Staff → Pay parity (0119): admin logins only, like pay rates. The
// database refuses anyone else as well.
export default async function PayParityPage({ searchParams }: { searchParams?: { open?: string } }) {
  const me = await getCurrentProfile();
  const crumbs = (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/70">
      <Link href="/staff" className="rounded hover:text-charcoal hover:underline">
        Staff
      </Link>
      <ChevronRightIcon className="h-3.5 w-3.5" />
      <span aria-current="page" className="font-medium text-charcoal">
        Pay parity
      </span>
    </nav>
  );
  if (me?.role !== "admin") {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {crumbs}
        <p className="card p-5 text-sm text-charcoal/70" data-pp-refused>
          Only an admin login can see pay parity.
        </p>
      </div>
    );
  }
  const home = await getPayParityHome();
  const view = home.view!;
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      {crumbs}
      <PageHeader title="Pay parity" description="Each qualified teacher's step and hours towards the next one, from approved starting figures and Smartly pay history." />
      {!view.ready ? (
        <p className="card p-5 text-sm text-charcoal/70" data-pp-not-ready>
          Pay parity needs the latest database update (migration 0119) to be run in Supabase first.
        </p>
      ) : (
        <>
          <PayParityDesk view={view} openId={searchParams?.open ?? null} />
          <div id="emails">
            <PayParityEmailList choices={home.choices} />
          </div>
        </>
      )}
    </div>
  );
}
