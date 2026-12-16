import { FinancePage } from "@/components/finances/finance-page";
import { FundingPeriods } from "@/components/finances/funding-periods";
import { getFundingData } from "@/lib/data/funding";

export const metadata = { title: "Funding" };

export const dynamic = "force-dynamic";

// Ministry of Education funding periods and the deposits that paid them.
// Amounts come from the Xero bank feed or the funding notice, never assumed.
export default async function FundingPage() {
  const data = await getFundingData();
  return (
    <FinancePage title="Funding" description="Ministry of Education funding periods: when each was paid, the deposit that paid it, and what it was made up of.">
      {data.state === "not_authorised" ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Funding is read from the bank account, which also carries other payments, so only admin logins can see it.
        </p>
      ) : data.state === "needs_update" ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          Funding needs database update 0128 applied in Supabase first.
        </p>
      ) : (
        <FundingPeriods periods={data.periods} today={data.today} />
      )}
    </FinancePage>
  );
}
