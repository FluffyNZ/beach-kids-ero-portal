import Link from "next/link";
import { FinancePage } from "@/components/finances/finance-page";
import { ReviewDrafts, type ReviewRow } from "@/components/finances/review-drafts";
import { getFeeReview } from "@/lib/data/finance-hub";
import { getInvoicesList } from "@/lib/data/invoices";
import { weeklyRow } from "@/lib/fees/weekly-view";
import { fmtWeek, plural } from "@/lib/finance-format";
import { mondayOfDateString, nzTodayDateString } from "@/lib/utils";

export const metadata = { title: "Review drafts" };
export const dynamic = "force-dynamic";
// Issuing emails invoices one at a time, so give it room.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_WEEKS = 8;

/** Review and approve the week's drafts (p210): only the selected service week, and only drafts with nothing in the way. "All weeks" is an explicit choice. */
export default async function ReviewDraftsPage({ searchParams }: { searchParams: { week?: string; ids?: string; all?: string } }) {
  const thisWeek = mondayOfDateString(nzTodayDateString());
  const week = searchParams.week && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week) ? mondayOfDateString(searchParams.week) : thisWeek;
  const allWeeks = searchParams.all === "1";
  const asked = (searchParams.ids ?? "").split(",").filter((id) => UUID.test(id));

  // Which service weeks are in view: the one selected, or (only when asked) every week that has an unsent draft.
  let weeks = [week];
  let moreWeeks = 0;
  if (allWeeks) {
    const drafts = await getInvoicesList({ status: "draft" });
    const found = Array.from(new Set(drafts.map((d) => d.week_start_date))).sort().reverse();
    moreWeeks = Math.max(0, found.length - MAX_WEEKS);
    weeks = found.slice(0, MAX_WEEKS);
    if (!weeks.length) weeks = [week];
  }
  const reviews = await Promise.all(weeks.map((w) => getFeeReview(w)));

  const rows: ReviewRow[] = [];
  const excluded = { checks: 0, issued: 0, noCharge: 0, scheduled: 0 };
  const hidden: string[] = [];
  for (const data of reviews) {
    const noApproving = data.feeStateComplete === false || !data.closures.complete;
    for (const r of data.rows) {
      const v = weeklyRow(r, data.today, data.weekStart);
      const inv = r.week;
      // Ready to approve (a plain, verified draft) or already approved and waiting to be issued.
      const stage = v.readyToApprove ? "draft" : v.group === "ready" && v.stage === "approved" ? "approved" : null;
      if (stage && inv && r.billPayerId && !noApproving) {
        if (asked.length && !asked.includes(inv.id)) continue;
        rows.push({
          id: inv.id,
          number: inv.number,
          week: data.weekStart,
          stage,
          billPayerId: r.billPayerId,
          familyName: r.familyName,
          children: r.children.map((c) => c.full_name.split(" ")[0]).join(", "),
          total: inv.total,
          email: !r.email ? "none" : r.emailsOff ? "off" : "email",
          emailTo: r.email,
          credit: r.credit ?? 0,
        });
        continue;
      }
      if (inv && asked.includes(inv.id)) hidden.push(`${inv.number} (${r.familyName}): ${noApproving ? "this week's fees couldn't be verified" : v.reason.toLowerCase()}`);
      if (v.group === "needs_review" || noApproving) excluded.checks += 1;
      else if (v.group === "issued") excluded.issued += 1;
      else if (v.group === "no_charge") excluded.noCharge += 1;
      else if (v.stage === "scheduled") excluded.scheduled += 1;
    }
  }
  rows.sort((a, b) => b.week.localeCompare(a.week) || a.familyName.localeCompare(b.familyName));
  const toApprove = rows.filter((r) => r.stage === "draft").length;

  return (
    <FinancePage
      title={toApprove ? `Review ${plural(toApprove, "draft")}` : rows.length ? "Ready to issue" : "Review drafts"}
      description={allWeeks ? `All weeks with unsent drafts${moreWeeks ? ` (the ${MAX_WEEKS} most recent; ${moreWeeks} older ${moreWeeks === 1 ? "week isn't" : "weeks aren't"} shown)` : ""}` : `Service week ${fmtWeek(week)}`}
      actions={
        allWeeks ? (
          <Link href={`/finances/fees/review?week=${week}`} className="btn-secondary" data-review-one-week>
            Back to {fmtWeek(week)} only
          </Link>
        ) : (
          <Link href={`/finances/fees/review?week=${week}&all=1`} className="btn-secondary" data-review-all-weeks>
            View all weeks
          </Link>
        )
      }
    >
      <ReviewDrafts key={`${week}|${allWeeks}|${asked.join(",")}`} rows={rows} week={week} allWeeks={allWeeks} excluded={excluded} hidden={hidden} />
    </FinancePage>
  );
}
