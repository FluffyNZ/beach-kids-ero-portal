import Link from "next/link";
import { getHolidayState } from "@/lib/data/holiday-fees";
import { FeePauseBanner, HolidayFeesProvider } from "@/components/finances/holiday-fees";
import { FinancePage } from "@/components/finances/finance-page";
import { InvoiceBalanceFigures, InvoiceList } from "@/components/finances/invoice-list";
import { ExportInvoicesButton } from "@/components/finances/export-invoices-button";
import { getInvoicesList, invoiceWorkflowReady } from "@/lib/data/invoices";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { accountBalances } from "@/lib/finance-ledger";
import { formatCurrency, nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Invoices" };

export const dynamic = "force-dynamic";
// Send now emails invoices one at a time, so give it room.
export const maxDuration = 60;

export default async function InvoicesPage({ searchParams }: { searchParams: { status?: string; invoice?: string; clear?: string; week?: string } }) {
  const today = nzTodayDateString();
  const [invoices, workflowReady, testAddresses, holiday] = await Promise.all([
    getInvoicesList(),
    invoiceWorkflowReady(),
    getAuthorisedTestAddresses().catch(() => [] as string[]),
    getHolidayState(),
  ]);
  const balances = accountBalances(invoices, today);

  return (
    <FinancePage
      title="Invoices"
      description="Every invoice: its stage, whether an email went out, and what's been paid. Only issued invoices are owed."
      actions={
        <>
          <ExportInvoicesButton invoices={invoices} today={today} />
          <Link href="/finances/fees" className="btn-primary">
            Weekly fees
          </Link>
        </>
      }
    >
      <HolidayFeesProvider state={holiday} week={holiday.thisWeek}>
        <FeePauseBanner where="invoices" />
      </HolidayFeesProvider>
      <InvoiceBalanceFigures unpaid={balances.outstanding} unpaidCount={balances.unpaidCount} overdue={balances.overdue} overdueCount={balances.overdueCount} asOf={today} />

      <InvoiceList
        invoices={invoices}
        today={today}
        initialFilter={searchParams.status}
        initialInvoiceId={searchParams.invoice ?? null}
        workflowReady={workflowReady}
        testAddresses={testAddresses}
        nowIso={new Date().toISOString()}
        canClearDrafts={holiday.canManage}
        openClearDrafts={searchParams.clear === "1" && holiday.canManage}
        initialWeek={searchParams.week && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week) ? searchParams.week : null}
      />

      <p className="text-xs text-charcoal/70">
        Each invoice keeps the amounts it was drafted with. Drafts, approved and scheduled invoices aren&apos;t owed and don&apos;t appear on statements until they&apos;re issued.
      </p>
    </FinancePage>
  );
}
