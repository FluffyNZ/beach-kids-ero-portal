import Link from "next/link";
import { FinancePage } from "@/components/finances/finance-page";
import { Panel } from "@/components/ui/panel";
import { PrintPageButton } from "@/components/finances/print-page-button";
import { FeePauseBanner, HolidayFeesProvider } from "@/components/finances/holiday-fees";
import { getHolidayReport } from "@/lib/data/holiday-fees";
import { BLOCK_LABEL, BLOCK_NEXT } from "@/lib/fees/holiday";
import { pauseDate, pauseLabel } from "@/lib/fees/pause";
import { fmtWeek, plural } from "@/lib/finance-format";
import { formatNzDateTime } from "@/lib/nz-time";
import { formatCurrency } from "@/lib/utils";

export const metadata = { title: "Holiday fees report" };

export const dynamic = "force-dynamic";

const ACTION: Record<string, string> = {
  pause_started: "Fees paused",
  pause_resumed: "Fees switched back on",
  no_fee_week: "No fees this week",
  no_fee_withdrawn: "No-fee week withdrawn",
  draft_cleared: "Draft cleared",
  draft_line_waived: "Draft line set to no charge",
  draft_line_restored: "Draft line charged again",
  draft_retired: "Draft cleared (nothing left to charge)",
};
const totalOf = (v: any) => (v && typeof v === "object" && (v.total_due ?? v.total) != null && Number.isFinite(Number(v.total_due ?? v.total)) ? formatCurrency(Number(v.total_due ?? v.total)) : null);

// Read-only: what the pause and no-fee weeks cover, and everything that
// needs a person to look at it. Nothing on this page changes anything.
export default async function HolidayFeesReportPage() {
  const r = await getHolidayReport();
  const clearable = r.unsent.filter((u) => !u.block);
  const locked = r.unsent.filter((u) => u.block);
  const flagged = clearable.filter((u) => u.flags.length);

  return (
    <FinancePage
      title="Holiday fees report"
      description="Paused weeks, no-fee weeks, and anything that needs checking. This page is read-only."
      actions={
        <>
          <Link href="/finances/fees" className="btn-secondary print:hidden">
            Back to Fees
          </Link>
          <PrintPageButton />
        </>
      }
    >
      <HolidayFeesProvider state={r.state} week={r.state.thisWeek}>
        <FeePauseBanner where="invoices" />
      </HolidayFeesProvider>
      {!r.state.ready && (
        <p role="note" className="rounded-xl bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-report-missing>
          Holiday fees need the 0160 database update. Until it&apos;s run, fees are billed as usual and nothing here applies.
        </p>
      )}

      <Panel title="Pauses" count={r.pauses.length} bodyClassName="px-5 pb-5">
        {r.pauses.length === 0 ? (
          <p className="text-sm text-charcoal/70">Weekly fees have never been paused.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm text-charcoal" data-report-pauses>
            {r.pauses.map(({ pause, weeks }) => (
              <li key={pause.id} className="rounded-xl bg-canvas px-3 py-2">
                <p className="font-medium">{pauseLabel(pause)}</p>
                <p className="text-charcoal/80">
                  {weeks.length === 0 ? "Covers no weeks (cancelled)." : `${plural(weeks.length, "week")} so far: ${weeks.map((w) => pauseDate(w)).join(", ")}`}
                  {pause.created_by_name ? ` · started by ${pause.created_by_name}` : ""}
                  {pause.created_at ? ` on ${formatNzDateTime(pause.created_at)}` : ""}
                </p>
                {pause.internal_note && <p className="text-charcoal/80">Private note: {pause.internal_note}</p>}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Issued invoices in paused weeks" count={r.issued.length} description="Already sent to the family. Never changed automatically: each one is yours to review." bodyClassName="px-5 pb-5">
        {r.issued.length === 0 ? (
          <p className="text-sm text-charcoal/70">None. No family has been charged for a paused week.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm text-charcoal" data-report-issued>
            {r.issued.map((i) => (
              <li key={i.id} className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2">
                <Link href={`/finances/invoices?invoice=${i.id}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  {i.number}
                </Link>{" "}
                · {i.familyName} · {fmtWeek(i.week)} · {formatCurrency(i.total)} · {i.owing > 0 ? `${formatCurrency(i.owing)} owing` : "paid"}
                <span className="block text-charcoal/80">Proposed: {i.proposal}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="Unsent invoices in paused weeks"
        count={r.unsent.length}
        description="Not owed and can't be sent while fees are paused."
        action={r.unsent.length ? { label: "Clear drafts", href: "/finances/invoices?status=drafts&clear=1" } : undefined}
        bodyClassName="px-5 pb-5"
      >
        {r.unsent.length === 0 ? (
          <p className="text-sm text-charcoal/70">None.</p>
        ) : (
          <div className="flex flex-col gap-3 text-sm text-charcoal" data-report-unsent>
            <p>
              {plural(clearable.length, "draft")} can be cleared ({formatCurrency(clearable.reduce((s, u) => s + u.total, 0))})
              {flagged.length ? `, ${flagged.length} of them with something to note` : ""}
              {locked.length ? `; ${locked.length} ${locked.length === 1 ? "needs" : "need"} a step first` : ""}.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                    <th scope="col" className="py-2 pr-3">Invoice</th>
                    <th scope="col" className="px-3 py-2">Family account</th>
                    <th scope="col" className="px-3 py-2">Week</th>
                    <th scope="col" className="px-3 py-2 text-right">Amount</th>
                    <th scope="col" className="py-2 pl-3">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-charcoal/10">
                  {r.unsent.map((u) => (
                    <tr key={u.id} data-report-unsent-row={u.number}>
                      <th scope="row" className="whitespace-nowrap py-2 pr-3 text-left">
                        <Link href={`/finances/invoices?invoice=${u.id}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                          {u.number}
                        </Link>
                      </th>
                      <td className="px-3 py-2">
                        {u.familyName}
                        <span className="block text-xs text-charcoal/70">{u.children.join(", ")}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{fmtWeek(u.week)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(u.total)}</td>
                      <td className="py-2 pl-3">
                        {u.block ? (
                          <>
                            <span className="font-medium">{BLOCK_LABEL[u.block]}</span>
                            <span className="block text-xs text-charcoal/80">{BLOCK_NEXT[u.block]}</span>
                          </>
                        ) : (
                          "Draft: can be cleared"
                        )}
                        {u.flags.map((f) => (
                          <span key={f} className="block text-xs text-charcoal/80">
                            {f}
                          </span>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="No-fee weeks that an invoice still charges" count={r.waiverConflicts.length} description="A child's week was made free, but their family's invoice for that week still has a fee for them." bodyClassName="px-5 pb-5">
        {r.waiverConflicts.length === 0 ? (
          <p className="text-sm text-charcoal/70">None.</p>
        ) : (
          <ul className="flex flex-col gap-1.5 text-sm text-charcoal" data-report-conflicts>
            {r.waiverConflicts.map((c) => (
              <li key={`${c.invoiceId}-${c.childName}`}>
                <Link href={`/finances/invoices?invoice=${c.invoiceId}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  {c.number}
                </Link>{" "}
                · {c.familyName} · {c.childName} · {fmtWeek(c.week)} · still charges {formatCurrency(c.amount)} · {c.state}
                <span className="block text-charcoal/80">{c.state === "Issued" ? "Issued invoices aren't changed here. Review it with the family." : "Return it to draft if needed, then recalculate it before it's sent."}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="No-fee weeks for individual children" count={r.waivers.length} description="Still in place. Withdraw one from Fees → No fees this week, or the child's Invoices tab." bodyClassName="px-5 pb-5">
        {r.waivers.length === 0 ? (
          <p className="text-sm text-charcoal/70">None.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 text-sm text-charcoal" data-report-waivers>
            {r.waivers.map((w) => (
              <li key={w.id} className="py-2">
                <Link href={`/children/${w.childId}?tab=invoices`} className="font-medium hover:underline">
                  {w.childName}
                </Link>{" "}
                · {fmtWeek(w.week)} · {w.reason ?? "Fee waived"}
                <span className="block text-xs text-charcoal/70">
                  {w.by ? `By ${w.by} · ` : ""}
                  {formatNzDateTime(w.at)}
                  {w.note ? ` · Private note: ${w.note}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="What was changed, and by whom" count={r.log.length} description="Newest first. This record can't be edited or deleted." bodyClassName="px-5 pb-5">
        {!r.logAvailable ? (
          <p className="text-sm text-charcoal/70">Recorded once the 0160 database update is in place.</p>
        ) : r.log.length === 0 ? (
          <p className="text-sm text-charcoal/70">Nothing yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 text-sm text-charcoal" data-report-log>
            {r.log.map((l) => (
              <li key={l.id} className="py-2" data-log-action={l.action}>
                <span className="font-medium">{ACTION[l.action] ?? l.action}</span>
                {l.week ? ` · ${fmtWeek(l.week)}` : ""}
                {l.invoiceNumber ? ` · ${l.invoiceNumber}` : ""}
                {l.childName ? ` · ${l.childName}` : ""}
                {l.familyName ? ` · ${l.familyName}` : ""}
                {totalOf(l.before) && totalOf(l.after) && totalOf(l.before) !== totalOf(l.after) ? ` · ${totalOf(l.before)} → ${totalOf(l.after)}` : totalOf(l.before) && !totalOf(l.after) ? ` · was ${totalOf(l.before)}` : ""}
                <span className="block text-xs text-charcoal/70">
                  {formatNzDateTime(l.at)}
                  {l.who ? ` · ${l.who}` : ""}
                  {l.reason ? ` · ${l.reason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </FinancePage>
  );
}
