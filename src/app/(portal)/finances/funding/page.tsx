import { FinancePage } from "@/components/finances/finance-page";
import { FundingPeriods } from "@/components/finances/funding-periods";
import { FundingDashboard } from "@/components/finances/funding-dashboard";
import { getFundingData } from "@/lib/data/funding";
import { getFundingDashboard } from "@/lib/data/funding-dashboard";

export const metadata = { title: "Funding" };

export const dynamic = "force-dynamic";

// The funding dashboard (income counted, approved spending, the projection)
// and the Ministry of Education funding periods underneath. Amounts come from
// the Xero bank feed, decisions made in Earlydesk, or the funding notice —
// never assumed. Admin only.
export default async function FundingPage({ searchParams }: { searchParams: { period?: string; from?: string; to?: string; gst?: string } }) {
  const [data, dash] = await Promise.all([getFundingData(), getFundingDashboard(searchParams ?? {})]);
  return (
    <FinancePage title="Funding" description="Income counted, approved spending and where this funding period is heading. Only money someone has decided about counts.">
      {data.state === "not_authorised" ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Funding is read from the bank account, which also carries other payments, so only admin logins can see it.
        </p>
      ) : data.state === "needs_update" ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          Funding needs database update 0128 applied in Supabase first.
        </p>
      ) : (
        <>
          {dash.state === "ready" && <FundingDashboard data={dash} />}
          <section aria-labelledby="funding-periods" className="flex flex-col gap-3">
            <h2 id="funding-periods" className="text-lg font-semibold text-charcoal">
              Funding periods
            </h2>
            <FundingPeriods periods={data.periods} today={data.today} />
          </section>
        </>
      )}
    </FinancePage>
  );
}
