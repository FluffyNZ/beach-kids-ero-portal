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
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" data-staff-leave>
      <Panel
        className="rounded-[1.25rem]"
        title="Leave balances"
        description={view.link ? `Smartly code ${view.link.code}${view.link.position ? ` · ${view.link.position}` : ""}${view.link.tenure ? ` · ${view.link.tenure}` : ""} (payroll reference only)` : "Not linked to Smartly yet."}
        headerAction={
          <span className="flex items-center gap-3">
            <span className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-semibold text-lilac-700">Smartly</span>
            <Link href="/staff/import" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
              Import from Smartly
            </Link>
          </span>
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

      <div className="flex flex-col gap-5">
      <Panel className="rounded-[1.25rem]" title="Approved leave coming up" description="From the roster. Shown separately from the Smartly balance: it's never taken off it here." bodyClassName="border-t border-charcoal/10">
        {view.upcoming.length === 0 ? (
          <p className="px-5 py-4 text-sm text-charcoal/70">None booked.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-charcoal/10 text-sm" data-leave-upcoming>
            {view.upcoming.map((l) => {
              const [, m, d] = l.start.split("-").map(Number);
              const month = new Intl.DateTimeFormat("en-NZ", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m - 1, 1)));
              return (
                <li key={l.id} className="flex items-center gap-4 px-5 py-3">
                  <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-lilac-50 text-lilac-700" aria-hidden="true">
                    <span className="text-[0.65rem] font-semibold uppercase tracking-wide">{month}</span>
                    <span className="text-lg font-semibold leading-none">{d}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-charcoal">{leaveDatesLabel(l.start, l.end)}</span>
                    <span className="block text-charcoal/70">
                      {MY_LEAVE_TYPE_LABEL[l.type] ?? "Leave"}
                      {l.startTime && l.endTime ? ` · ${formatTime(l.startTime)}–${formatTime(l.endTime)}` : ""}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {view.history.length > 0 && (
        <Panel className="rounded-[1.25rem]" title="Imported pay periods" description="Every set of Smartly figures, newest first. Corrections keep the earlier figures." bodyClassName="px-5 pb-5">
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
      <p className="flex items-start gap-1.5 text-sm text-charcoal/70 lg:col-span-2">
        If a balance is missing from a pay period it shows as &ldquo;Not reported&rdquo;, never zero. Earlydesk never changes Smartly.
      </p>
    </div>
  );
}
