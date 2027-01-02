import { FigureStrip } from "@/components/finances/finance-page";
import { FamilyBoostHistory } from "@/components/finances/familyboost-history";
import { FamilyBoostDesk } from "@/components/finances/familyboost-statements";
import { getHistoricalReview } from "@/lib/data/familyboost-historical";
import { FIRST_QUARTER, getFamilyBoostQuarter, quarterOptions } from "@/lib/data/familyboost";
import { isManagementLogin } from "@/lib/data/profiles";
import { blockersIn, deskRow, deskSummary } from "@/lib/familyboost/desk";
import { notLoaded } from "@/lib/familyboost/groups";
import { lastCompleted } from "@/lib/familyboost/quarters";
import { quarterName } from "@/lib/familyboost/season";
import { fmtDate } from "@/lib/finance-format";
import { formatCurrency, nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "FamilyBoost" };

export const dynamic = "force-dynamic";
// Each email is checked again just before it goes, so give a batch room.
export const maxDuration = 60;

const shortRange = (start: string, end: string) => {
  const d = (iso: string) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00Z`));
  return `${d(start)} – ${d(end)} ${end.slice(0, 4)}`;
};

export default async function FamilyBoostPage({ searchParams }: { searchParams: { quarter?: string; show?: string; q?: string } }) {
  const today = nzTodayDateString();
  const options = quarterOptions(today);
  // Default: the last finished quarter, or the first one Earlydesk prepares statements for.
  const chosen = options.find((o) => o.key === searchParams.quarter)?.key ?? options.find((o) => o.key === lastCompleted(today).key)?.key ?? FIRST_QUARTER;
  const [data, review, canEdit] = await Promise.all([getFamilyBoostQuarter(chosen), chosen === FIRST_QUARTER ? getHistoricalReview() : Promise.resolve(null), isManagementLogin()]);
  if (!data) return null;
  const now = new Date();
  const rows = data.rows.map((r) => deskRow(r, now));
  const first = data.quarter.key === FIRST_QUARTER;
  const weeks = review?.ready ? review.totals : null;
  const warning =
    notLoaded(data.loaded) ??
    (!data.storedReady ? "Approving and sending needs the 0108 update in Supabase first. You can still preview." : !data.loaded.preferences ? "Earlydesk couldn't check which families have FamilyBoost statements switched off, so emails are on hold. Refresh to try again." : null);

  return (
    <FamilyBoostDesk
      key={data.quarter.key}
      quarterKey={data.quarter.key}
      quarterTitle={quarterName(data.quarter)}
      quarters={options.map((o) => ({ key: o.key, label: shortRange(o.start, o.end) }))}
      rows={rows}
      summary={deskSummary(rows)}
      blockers={blockersIn(rows)}
      notYet={data.ended ? null : `This quarter is still going. You can preview statements now and approve them after ${fmtDate(data.quarter.end)}.`}
      warning={warning}
      canEdit={canEdit && data.storedReady}
      centre={data.centre}
      show={searchParams.show}
      search={searchParams.q}
      historyNote={
        !first
          ? null
          : !weeks
            ? { range: "1 Oct – 22 Nov 2026", text: "Needs the 0107 update in Supabase", done: false }
            : { range: "1 Oct – 22 Nov 2026", text: !weeks.weeks ? "Not worked out yet" : weeks.estimateWeeks ? `${weeks.estimateWeeks} of ${weeks.weeks} child-weeks still to confirm` : `All ${weeks.confirmedWeeks} child-weeks confirmed`, done: weeks.weeks > 0 && !weeks.estimateWeeks }
      }
      history={
        review?.ready ? (
          <>
            <p className="text-sm text-charcoal/80">For the October–December 2026 statements only. From 23 November, statements use Earlydesk&apos;s own invoices.</p>
            <FigureStrip
              figures={[
                { label: "Families", value: review.totals.families, scope: `${review.totals.children} children` },
                { label: "Net fees, 1 Oct – 22 Nov", value: formatCurrency(review.totals.net), scope: `${review.totals.weeks} weeks, after WINZ and discounts` },
                { label: "Confirmed", value: formatCurrency(review.totals.confirmedNet), scope: `${review.totals.confirmedWeeks} weeks` },
                { label: "To confirm", value: review.totals.estimateWeeks, scope: "Weeks still at Estimate", emphasis: review.totals.estimateWeeks > 0 ? "attention" : undefined },
              ]}
            />
            <FamilyBoostHistory families={review.families} canEdit={canEdit} />
          </>
        ) : (
          <p className="text-sm text-charcoal/80" data-hist-not-ready>The weeks before 23 November can&apos;t be included until the 0107 update has been run in Supabase.</p>
        )
      }
      calculation={
        <>
          <p>Net fees are what each family was charged for care in the quarter, after Work and Income subsidies and discounts. Each is taken off once.</p>
          <p>Issued invoices count, paid or not{first ? ", and so do confirmed weeks from before Earlydesk" : ""}. Drafts, voided invoices, payments, earlier balances, card fees and donations don&apos;t. A week set to no charge adds nothing.</p>
          <p>A week that crosses two quarters is split by the days each child was charged for. If one fee covers days on both sides, Earlydesk asks you to check the split first.</p>
          <p>Each family account has its own statement, so parents who pay separately each get theirs. Inland Revenue decides who can claim and how much.</p>
        </>
      }
    />
  );
}
