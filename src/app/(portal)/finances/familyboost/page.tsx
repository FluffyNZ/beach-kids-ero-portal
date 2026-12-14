import { FinancePage, FigureStrip } from "@/components/finances/finance-page";
import { FamilyBoostHistory } from "@/components/finances/familyboost-history";
import { FamilyBoostStatements, type StatementRow } from "@/components/finances/familyboost-statements";
import { FamilyBoostSteps } from "@/components/finances/familyboost-steps";
import { getSeasonCounts } from "@/lib/data/familyboost-season";
import { quarterName, seasonSteps } from "@/lib/familyboost/season";
import { getHistoricalReview } from "@/lib/data/familyboost-historical";
import { FIRST_QUARTER, getFamilyBoostQuarter, quarterOptions } from "@/lib/data/familyboost";
import { isManagementLogin } from "@/lib/data/profiles";
import { HISTORICAL_PERIOD } from "@/lib/familyboost/historical";
import { quarterOf } from "@/lib/familyboost/quarters";
import { fmtDate } from "@/lib/finance-format";
import { formatCurrency, nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "FamilyBoost" };

export const dynamic = "force-dynamic";

export default async function FamilyBoostPage({ searchParams }: { searchParams: { quarter?: string } }) {
  const today = nzTodayDateString();
  const options = quarterOptions(today);
  // Default: the quarter that has just ended (statements are sent after it), or the first one.
  const lastEnded = options.find((o) => o.end < today)?.key;
  const chosen = options.find((o) => o.key === searchParams.quarter)?.key ?? lastEnded ?? options[options.length - 1]?.key ?? FIRST_QUARTER;
  const [data, review, canEdit] = await Promise.all([getFamilyBoostQuarter(chosen), chosen === FIRST_QUARTER ? getHistoricalReview() : Promise.resolve(null), isManagementLogin()]);
  if (!data) return null;
  const counts = await getSeasonCounts(data.quarter).catch(() => null);
  const steps = counts ? seasonSteps(data.quarter, counts, data.ended) : null;
  const rows: StatementRow[] = data.rows.map((r) => {
    const f = r.current ?? r.stored!.snapshot.statement;
    return {
      billPayerId: r.billPayerId,
      family: f.caregiver.name,
      email: f.caregiver.email,
      children: f.children.map((c) => ({ name: c.childName, fees: c.fees, subsidies: c.subsidies, net: c.net, weeks: c.weeks })),
      fees: f.fees,
      subsidies: f.subsidies,
      net: f.net,
      status: r.current ? r.current.status : "no_fees",
      issues: (r.current?.issues ?? []).map((i) => ({ level: i.level, text: i.text })),
      stored: r.stored && r.stored.status !== "superseded"
        ? { number: r.stored.number, status: r.stored.status, issued: r.stored.issuedDate, scheduledFor: r.stored.scheduledFor, sentAt: r.stored.sentAt, sentTo: r.stored.sentToEmail, lastError: r.stored.lastSendError, replaces: r.stored.snapshot.replacesNumber, net: r.stored.net }
        : null,
      changed: r.changed,
      history: r.history.map((h) => ({ id: h.id, number: h.number, sentAt: h.sentAt })),
    };
  });
  const current = quarterOf(today).key === data.quarter.key;

  return (
    <FinancePage title="FamilyBoost" description="Quarterly FamilyBoost statements families can upload to myIR.">
      <FigureStrip
        figures={[
          { label: "Eligible families", value: data.totals.eligible, scope: `${data.quarter.label}` },
          { label: "Total eligible childcare fees", value: formatCurrency(data.totals.net), scope: "After subsidies and discounts" },
          { label: "Ready to send", value: data.totals.ready, scope: data.ended ? "Ready or approved, not sent yet" : `Can be sent after ${fmtDate(data.quarter.end)}` },
          { label: "Needs review", value: data.totals.review, scope: "Something to sort out first", emphasis: data.totals.review > 0 ? "attention" : undefined },
          { label: "Statements sent", value: data.totals.sent, scope: data.storedReady ? "Emailed to families this quarter" : "Needs the 0108 update" },
        ]}
      />
      <p className="text-sm text-charcoal/70" data-fb-intro>
        {current ? `This quarter is still going: statements show what's been charged so far and can be sent once it ends on ${fmtDate(data.quarter.end)}. ` : ""}
        Worked out from fees actually charged (issued invoices{data.quarter.key === FIRST_QUARTER ? " and confirmed weeks before Earlydesk" : ""}), after WINZ and discounts. Payments, earlier balances, card fees and donations are never included.
        {data.totals.optedOut ? ` ${data.totals.optedOut} famil${data.totals.optedOut === 1 ? "y has" : "ies have"} FamilyBoost statements turned off in their settings.` : ""}
      </p>
      {steps && <FamilyBoostSteps title={`${quarterName(data.quarter)} statements: step by step`} steps={steps} />}
      <FamilyBoostStatements quarterKey={data.quarter.key} quarters={options.map((o) => ({ key: o.key, label: o.label }))} rows={rows} ended={data.ended} endLabel={fmtDate(data.quarter.end)} storedReady={data.storedReady} />

      {data.quarter.key === FIRST_QUARTER && (
        <>
          <section className="mt-4 flex flex-col gap-1" id="before-earlydesk">
            <h2 className="text-base font-semibold text-charcoal">Fees before Earlydesk</h2>
            <p className="text-sm text-charcoal/70">
              {fmtDate(HISTORICAL_PERIOD.from)} – {fmtDate(HISTORICAL_PERIOD.to)}, for the October–December 2026 statements. From 23 November, statements use Earlydesk&apos;s invoices.
            </p>
          </section>
          {!review || !review.ready ? (
            <div className="rounded-2xl border border-status-attention/40 bg-status-attentionBg px-5 py-4 text-sm text-charcoal" data-hist-not-ready>
              This needs the <strong>0107</strong> update in Supabase (<code>supabase/migrations/0107_familyboost_historical_fees.sql</code>). Until then, the weeks before 23 November can&apos;t be included.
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
        </>
      )}
    </FinancePage>
  );
}
