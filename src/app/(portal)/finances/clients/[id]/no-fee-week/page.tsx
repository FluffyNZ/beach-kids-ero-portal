import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintPageButton } from "@/components/finances/print-page-button";
import { createClient } from "@/lib/supabase/server";
import { getFamilyCredits, getInvoicesList } from "@/lib/data/invoices";
import { getFamilyNoFeeWeeks } from "@/lib/data/holiday-fees";
import { getBillingSettings } from "@/lib/invoices/billing-settings";
import { accountBalances } from "@/lib/finance-ledger";
import { isMondayDate, pauseDate } from "@/lib/fees/pause";
import { periodOf } from "@/lib/email/weekly-invoice-email";
import { fmtDate } from "@/lib/finance-format";
import { formatCurrency, nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "No fees this week" };

export const dynamic = "force-dynamic";

// A printable summary of a week with no fees for a family: laid out like
// their invoice, but it isn't one. Nothing is owed on it, it has no invoice
// number, it is never emailed by itself and it has no payment button. Their
// account balance or credit is shown apart, unchanged.
export default async function NoFeeWeekPage({ params, searchParams }: { params: { id: string }; searchParams: { week?: string } }) {
  const week = searchParams.week ?? "";
  if (!isMondayDate(week)) notFound();
  const supabase = createClient();
  const { data: account } = await supabase.from("bill_payers").select("id, full_name").eq("id", params.id).maybeSingle();
  if (!account) notFound();
  const today = nzTodayDateString();
  const [weeks, invoices, credits, settings] = await Promise.all([getFamilyNoFeeWeeks(params.id, week, week, { withFees: true }), getInvoicesList({ billPayerId: params.id }), getFamilyCredits(params.id), getBillingSettings(supabase)]);
  const w = weeks[0];
  const balances = accountBalances(invoices, today, credits);
  const net = Math.round(balances.net * 100) / 100;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 print:max-w-none">
      <style>{`@media print { @page { size: A4 portrait; margin: 14mm; } }`}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/finances/clients/${params.id}`} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
          ← {(account as any).full_name}
        </Link>
        {w && <PrintPageButton label="Print or save as PDF" />}
      </div>
      {!w ? (
        <p className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4 text-sm text-charcoal" data-no-fee-none>
          This family has no no-fee record for the week of {pauseDate(week)}, or an invoice was issued for it.
        </p>
      ) : (
        <article className="flex flex-col gap-6 rounded-2xl border border-charcoal/10 bg-white p-6 text-charcoal sm:p-8 print:rounded-none print:border-0 print:p-0" aria-label="No-fee week summary" data-no-fee-summary>
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-charcoal/15 pb-4">
            <div>
              <p className="text-lg font-semibold">{settings.centreName}</p>
              <p className="text-sm text-charcoal/70">{settings.address}</p>
            </div>
            <div className="text-right">
              <p className="text-xl font-semibold tracking-tight">Weekly fees summary</p>
              <p className="text-sm text-charcoal/70">Not an invoice · Prepared {fmtDate(today)}</p>
            </div>
          </header>
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div>
              <p className="text-charcoal/70">For</p>
              <p className="text-base font-semibold">{(account as any).full_name}</p>
            </div>
            <div className="text-right">
              <p className="text-charcoal/70">Week</p>
              <p className="text-base font-semibold">{periodOf(week)}</p>
            </div>
          </div>
          <div className="rounded-2xl bg-lilac-50 px-5 py-5" data-no-fee-headline>
            <p className="text-sm font-medium text-lilac-700">{w.reason}</p>
            <p className="mt-1 flex flex-wrap items-baseline justify-between gap-x-6">
              <span className="text-lg font-semibold">{w.whole ? "No fees charged this week" : "No fees charged for the children below"}</span>
              <span className="text-3xl font-semibold tabular-nums tracking-tight">{formatCurrency(0)}</span>
            </p>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-charcoal text-left">
                <th scope="col" className="py-2 pr-2 font-semibold">Child</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">Usual fee</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">Waived</th>
                <th scope="col" className="py-2 pl-2 text-right font-semibold">This week</th>
              </tr>
            </thead>
            <tbody>
              {w.lines.map((l) => (
                <tr key={l.childId} className="border-b border-charcoal/20" data-no-fee-line={l.childName}>
                  <td className="py-2 pr-2">
                    {l.childName}
                    <span className="block text-xs text-charcoal/80">{(l.reason ?? "").trim() || "Fee waived"} · No charge</span>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{l.usualFee != null ? formatCurrency(l.usualFee) : "—"}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{l.usualFee != null && l.usualFee > 0 ? `−${formatCurrency(l.usualFee)}` : "—"}</td>
                  <td className="py-2 pl-2 text-right tabular-nums">{formatCurrency(0)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3} className="py-2 pr-2 text-right font-semibold">
                  New fees this week
                </th>
                <td className="py-2 pl-2 text-right font-bold tabular-nums">{formatCurrency(0)}</td>
              </tr>
            </tfoot>
          </table>
          <section className="rounded-xl border border-charcoal/15 px-4 py-3 text-sm" aria-label="Your account" data-no-fee-account>
            <p className="font-semibold">Your account, as at {fmtDate(today)}</p>
            <p className="mt-1 flex flex-wrap justify-between gap-x-6">
              <span>{net > 0 ? "Balance owing from earlier invoices" : net < 0 ? "Credit on your account" : "Balance"}</span>
              <span className="font-semibold tabular-nums">{formatCurrency(Math.abs(net))}</span>
            </p>
            <p className="mt-1 text-charcoal/80">
              {net > 0
                ? "This is separate from the week above. A week with no fees doesn't change what's owing on earlier invoices."
                : net < 0
                ? "Your credit hasn't been used for this week. It stays on your account for your next invoice."
                : "Nothing is owing."}
            </p>
          </section>
          <p className="text-xs text-charcoal/70">
            This summary is for your records. It isn&apos;t a request for payment. Questions? {settings.phone ? `Call or text ${settings.phone}` : ""}{settings.phone && settings.email ? " or " : ""}{settings.email ? `email ${settings.email}` : ""}.
          </p>
        </article>
      )}
    </div>
  );
}
