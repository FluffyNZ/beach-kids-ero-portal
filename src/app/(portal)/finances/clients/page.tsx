import { FinancePage, FigureStrip } from "@/components/finances/finance-page";
import { FamilyAccountsList, type FamilyFilter } from "@/components/finances/family-accounts-list";
import { AddFamilyAccountButton } from "@/components/finances/family-account-forms";
import { getFamilyAccounts } from "@/lib/data/finance-hub";
import { fmtDate } from "@/lib/finance-format";
import { addDays, addMonths, formatCurrency } from "@/lib/utils";
import { getFinancialYearRange } from "@/lib/data/finances";
import type { StatementPeriod } from "@/components/finances/family-bulk-actions";

// The same periods as Statements.
function periods(today: string): StatementPeriod[] {
  const monthStart = `${today.slice(0, 7)}-01`;
  const fy = getFinancialYearRange(new Date(`${today}T00:00:00Z`));
  return [
    { key: "this_month", label: "This month to date", from: monthStart, to: today },
    { key: "last_month", label: "Last month", from: addMonths(monthStart, -1), to: addDays(monthStart, -1) },
    { key: "last_3_months", label: "Last 3 months", from: addMonths(monthStart, -2), to: today },
    { key: "financial_year", label: "Financial year to date", from: fy.start, to: today },
  ];
}

export const metadata = { title: "Family accounts" };

export const dynamic = "force-dynamic";

const FILTERS: FamilyFilter[] = ["enrolled", "up_to_date", "balance", "overdue", "credit", "ap", "missed", "under", "check", "no_email", "all"];

export default async function FamilyAccountsPage({ searchParams }: { searchParams: { filter?: string } }) {
  const { today, rows } = await getFamilyAccounts();
  const enrolled = rows.filter((r) => r.children.length > 0);
  const outstanding = rows.reduce((s, r) => s + r.outstanding, 0);
  const overdue = rows.reduce((s, r) => s + r.overdue, 0);
  const credit = rows.reduce((s, r) => s + (r.credit ?? 0), 0);
  const noEmail = enrolled.filter((r) => !r.email).length;
  const initialFilter = FILTERS.includes(searchParams.filter as FamilyFilter) ? (searchParams.filter as FamilyFilter) : "enrolled";

  return (
    <FinancePage
      title="Family accounts"
      description="Find a family by payer, child or reference, and see what they owe."
      actions={<AddFamilyAccountButton />}
    >
      <FigureStrip
        figures={[
          { label: "With enrolled children", value: enrolled.length, scope: `${rows.length} family accounts on file` },
          { label: "Unpaid invoices", value: formatCurrency(outstanding), scope: `Issued and not yet paid, all family accounts, as of ${fmtDate(today)}` },
          { label: "Available credit", value: formatCurrency(credit), scope: "Paid in, not yet on an invoice. Never moved between families." },
          { label: "Overdue", value: formatCurrency(overdue), scope: "Part of unpaid invoices, past the due date", emphasis: overdue > 0 ? "action" : undefined },
          { label: "No email on file", value: noEmail, scope: "Family accounts with enrolled children", emphasis: noEmail > 0 ? "attention" : undefined },
        ]}
      />
      <FamilyAccountsList rows={rows} initialFilter={initialFilter} periods={periods(today)} />
    </FinancePage>
  );
}
