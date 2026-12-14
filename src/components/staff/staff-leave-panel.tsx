import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { LeaveBalances } from "@/components/staff/leave-balances";
import type { StaffLeaveView } from "@/lib/data/payroll";
import { fmtDays, fmtPayDate, fmtWeeks } from "@/lib/payroll/format";
import { MY_LEAVE_TYPE_LABEL, leaveDatesLabel } from "@/lib/my/day";
import { formatNzDateTime } from "@/lib/child-format";
import { formatTime } from "@/lib/utils";

/** Staff profile → Leave (admin only). Smartly balances as printed, what the
 * staff member sees in "My leave", approved roster leave (separately, never
 * subtracted) and every pay period imported. */
export function StaffLeavePanel({ view, firstName }: { view: StaffLeaveView; firstName: string }) {
  if (!view.ready) {
    return (
      <Panel title="Leave" bodyClassName="px-5 pb-5">
        <p className="text-sm text-charcoal/70">Leave balances from Smartly need the latest database update (migration 0113).</p>
      </Panel>
    );
  }
  const c = view.current;
  return (
    <div className="flex flex-col gap-5" data-staff-leave>
      <Panel
        title="Leave balances"
        description={view.link ? `Smartly code ${view.link.code}${view.link.position ? ` · ${view.link.position}` : ""}${view.link.tenure ? ` · ${view.link.tenure}` : ""} (payroll reference only)` : "Not linked to Smartly yet."}
        headerAction={
          <Link href="/staff/import" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
            Import from Smartly
          </Link>
        }
        bodyClassName="px-5 pb-5"
      >
        {!c ? (
          <p className="text-sm text-charcoal/70" data-leave-empty>
            {view.link ? "No balances imported yet." : "Balances appear here once this person is linked in an approved Smartly import."}
          </p>
        ) : (
          <LeaveBalances
            periodEnd={c.periodEnd}
            figures={c.figures}
            lastAnnual={view.lastAnnual}
            lastSick={view.lastSick}
            note={
              <p className="text-xs text-charcoal/70" data-leave-published={c.publishedAt ? "yes" : "no"}>
                {c.publishedAt ? `Visible to ${firstName} in My leave since ${formatNzDateTime(c.publishedAt)}.` : `Not published yet: ${firstName} can't see these figures until the import is published on the Import from Smartly page.`} Imported {c.importedAt ? formatNzDateTime(c.importedAt) : ""}. Earlydesk never changes Smartly.
              </p>
            }
          />
        )}
      </Panel>

      <Panel title="Approved leave coming up" description="From the roster. Shown separately: it's never taken off the Smartly balance here." bodyClassName="px-5 pb-5">
        {view.upcoming.length === 0 ? (
          <p className="text-sm text-charcoal/70">None booked.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 text-sm" data-leave-upcoming>
            {view.upcoming.map((l) => (
              <li key={l.id} className="flex justify-between gap-3 py-2">
                <span className="font-medium text-charcoal">{leaveDatesLabel(l.start, l.end)}</span>
                <span className="text-charcoal/70">
                  {MY_LEAVE_TYPE_LABEL[l.type] ?? "Leave"}
                  {l.startTime && l.endTime ? ` · ${formatTime(l.startTime)}–${formatTime(l.endTime)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {view.history.length > 0 && (
        <Panel title="Pay periods imported" description="Every set of Smartly figures, newest first. Corrections keep the earlier figures." bodyClassName="px-5 pb-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm" data-leave-history>
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-charcoal/60">
                  <th className="py-1 pr-3 font-semibold">Period end</th>
                  <th className="px-3 py-1 font-semibold">Annual balance</th>
                  <th className="px-3 py-1 font-semibold">Sick balance</th>
                  <th className="py-1 pl-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {view.history.map((h) => (
                  <tr key={h.id} className="border-t border-charcoal/10" data-leave-history-row={h.superseded ? "superseded" : "current"}>
                    <td className="py-1.5 pr-3 font-medium">{fmtPayDate(h.periodEnd)}</td>
                    <td className="px-3 py-1.5 tabular-nums">{h.figures.annual_reported ? fmtWeeks(h.figures.annual_balance_weeks) : "Not reported"}</td>
                    <td className="px-3 py-1.5 tabular-nums">{h.figures.sick_reported ? fmtDays(h.figures.sick_balance_days) : "Not reported"}</td>
                    <td className="py-1.5 pl-3">
                      {h.superseded ? <StatusPill tone="neutral">Corrected later</StatusPill> : h.publishedAt ? <StatusPill tone="ready">Published</StatusPill> : <StatusPill tone="attention">Not published</StatusPill>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
