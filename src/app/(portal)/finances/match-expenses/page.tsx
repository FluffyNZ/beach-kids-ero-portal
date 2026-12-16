import { FinancePage } from "@/components/finances/finance-page";
import { ExpenseMatching } from "@/components/finances/expense-matching";
import { getMatchExpensesData } from "@/lib/data/expenses";

export const metadata = { title: "Match expenses" };

export const dynamic = "force-dynamic";

// Money going out of the bank account, read from Xero (and any bank
// statement imports). Nothing counts as centre spending until it's approved,
// and nothing is ever changed in Xero.
export default async function MatchExpensesPage({ searchParams }: { searchParams: { from?: string; to?: string; view?: string } }) {
  const data = await getMatchExpensesData({ from: searchParams.from, to: searchParams.to });
  return (
    <FinancePage
      title="Match expenses"
      description="Money going out of the bank account, read from Xero. Suggestions only: nothing counts as centre spending until you approve it, and nothing changes in Xero."
    >
      {data.state === "not_authorised" ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Only admin logins can see bank transactions and review expenses. The account also carries drawings and personal payments.
        </p>
      ) : data.state === "needs_update" ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          Match expenses needs database update 0128 applied in Supabase first.
        </p>
      ) : (
        <ExpenseMatching data={data} initialView={searchParams.view} />
      )}
    </FinancePage>
  );
}
