import { FinancePage, FigureStrip } from "@/components/finances/finance-page";
import { FamilyBoostHistory } from "@/components/finances/familyboost-history";
import { getHistoricalReview } from "@/lib/data/familyboost-historical";
import { isManagementLogin } from "@/lib/data/profiles";
import { HISTORICAL_PERIOD } from "@/lib/familyboost/historical";
import { fmtDate } from "@/lib/finance-format";
import { formatCurrency } from "@/lib/utils";

export const metadata = { title: "FamilyBoost" };

export const dynamic = "force-dynamic";

export default async function FamilyBoostPage() {
  const [review, canEdit] = await Promise.all([getHistoricalReview(), isManagementLogin()]);
  return (
    <FinancePage title="FamilyBoost" description="Quarterly FamilyBoost statements families can upload to myIR.">
      <section className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-charcoal">Fees before Earlydesk</h2>
        <p className="text-sm text-charcoal/70">
          {fmtDate(HISTORICAL_PERIOD.from)} – {fmtDate(HISTORICAL_PERIOD.to)}, for the October–December 2026 statements. From 23 November, statements use Earlydesk&apos;s invoices.
        </p>
      </section>
      {!review.ready ? (
        <div className="rounded-2xl border border-status-attention/40 bg-status-attentionBg px-5 py-4 text-sm text-charcoal" data-hist-not-ready>
          This needs the <strong>0107</strong> update in Supabase (<code>supabase/migrations/0107_familyboost_historical_fees.sql</code>). Nothing else is affected until then.
        </div>
      ) : (
        <>
          <FigureStrip
            figures={[
              { label: "Families", value: review.totals.families, scope: `${review.totals.children} current children` },
              { label: "Net fees, 1 Oct – 22 Nov", value: formatCurrency(review.totals.net), scope: `${review.totals.weeks} weeks, after WINZ and discounts` },
              { label: "Confirmed", value: formatCurrency(review.totals.confirmedNet), scope: `${review.totals.confirmedWeeks} weeks` },
              { label: "To review", value: review.totals.estimateWeeks, scope: "Weeks still at Estimate", emphasis: review.totals.estimateWeeks > 0 ? "attention" : undefined },
            ]}
          />
          <FamilyBoostHistory families={review.families} canEdit={canEdit} />
        </>
      )}
    </FinancePage>
  );
}
