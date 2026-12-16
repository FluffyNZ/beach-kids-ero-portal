import Link from "next/link";
import { FinancePage } from "@/components/finances/finance-page";
import { Budgets } from "@/components/finances/budgets";
import { getBudgetsData } from "@/lib/data/budgets";

export const metadata = { title: "Budgets" };

export const dynamic = "force-dynamic";

// A budget per expense category for each funding period, against approved
// spending, with projections. Admin only. Nothing here changes spending or Xero.
export default async function BudgetsPage({ searchParams }: { searchParams: { period?: string } }) {
  const data = await getBudgetsData(searchParams?.period);
  return (
    <FinancePage title="Budgets" description="A budget for each spending category in each funding period, against what's been approved, and where it's heading.">
      {data.state === "not_authorised" ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Budgets are compared with the bank account's spending, so only admin logins can see them.
        </p>
      ) : data.state === "needs_update" ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          Budgets need database update {data.which} applied in Supabase first.
        </p>
      ) : data.state === "no_periods" ? (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Budgets are set per funding period.{" "}
          <Link href="/finances/funding" className="font-medium text-lilac-700 underline-offset-2 hover:underline">
            Add a funding period first
          </Link>
          .
        </p>
      ) : (
        <Budgets data={data} />
      )}
    </FinancePage>
  );
}
