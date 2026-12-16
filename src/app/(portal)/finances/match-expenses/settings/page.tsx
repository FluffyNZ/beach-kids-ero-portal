import Link from "next/link";
import { FinancePage } from "@/components/finances/finance-page";
import { ExpenseSettings } from "@/components/finances/expense-settings";
import { getExpenseSettingsData } from "@/lib/data/expenses";

export const metadata = { title: "Expense categories and rules" };

export const dynamic = "force-dynamic";

export default async function ExpenseSettingsPage() {
  const data = await getExpenseSettingsData();
  return (
    <FinancePage title="Categories and rules" description="The categories expenses are approved under, the payee rules that suggest them, and which suppliers show in Stock Orders.">
      <Link href="/finances/match-expenses" className="-mt-2 self-start text-sm font-medium text-lilac-700 underline-offset-2 hover:underline" data-back>
        ← Back to Match expenses
      </Link>
      {data.state === "not_authorised" ? (
        <p role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          Only admin logins can change expense categories and rules.
        </p>
      ) : data.state === "needs_update" ? (
        <p role="alert" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal">
          Match expenses needs database update 0128 applied in Supabase first.
        </p>
      ) : (
        <ExpenseSettings data={data} />
      )}
    </FinancePage>
  );
}
