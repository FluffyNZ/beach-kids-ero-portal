import { redirect } from "next/navigation";
import { getMyContext, getMyLeave, type MyLeaveRow } from "@/lib/data/my";
import { LeaveRequestForm } from "@/components/my/leave-request-form";
import { WithdrawLeaveButton } from "@/components/my/withdraw-leave-button";
import { StatusPill } from "@/components/ui/status-pill";
import { MY_LEAVE_STATUS, MY_LEAVE_TYPE_LABEL, leaveDatesLabel, weekdaysIn } from "@/lib/my/day";
import { formatTime, nzTodayDateString } from "@/lib/utils";
import { getMyLeaveBalances } from "@/lib/data/payroll";
import { LeaveBalances } from "@/components/staff/leave-balances";

export const metadata = { title: "Leave" };
export const dynamic = "force-dynamic";

function LeaveItem({ row, canWithdraw }: { row: MyLeaveRow; canWithdraw: boolean }) {
  const status = MY_LEAVE_STATUS[row.status] ?? { label: row.status, tone: "neutral" as const };
  const dates = leaveDatesLabel(row.start, row.end);
  const days = weekdaysIn(row.start, row.end);
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3">
      <span className="min-w-0 flex-1 text-sm text-charcoal">
        <span className="block text-base font-semibold">{dates}</span>
        <span className="block text-charcoal/70">
          {MY_LEAVE_TYPE_LABEL[row.type] ?? "Leave"}
          {row.startTime && row.endTime ? ` · ${formatTime(row.startTime)}–${formatTime(row.endTime)}` : ` · ${days} ${days === 1 ? "weekday" : "weekdays"}`}
        </span>
        {row.note && <span className="mt-1 block whitespace-pre-line text-charcoal/80">{row.note}</span>}
      </span>
      <span className="flex flex-col items-end gap-2">
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
        {canWithdraw && row.status === "requested" && <WithdrawLeaveButton id={row.id} label={dates} />}
      </span>
    </li>
  );
}

export default async function MyLeavePage() {
  const me = await getMyContext();
  if (!me) redirect("/login");
  if (me.state !== "ok") return null;
  const today = nzTodayDateString();

  if (!me.staff) {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Leave</h1>
        <p className="card p-4 text-sm text-charcoal/70">
          This is where a kaiako sees their own leave and asks for more. Your login isn&apos;t linked to a staff record, so there&apos;s nothing of your own to show. Staff leave is managed in Roster → Leave &amp; availability.
        </p>
      </div>
    );
  }

  const [leave, balances] = await Promise.all([getMyLeave(), getMyLeaveBalances().catch(() => ({ ready: false, current: null }))]);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal">Leave</h1>
        <p className="mt-0.5 text-sm text-charcoal/70">Ask for leave here. Your manager approves or declines it, and you&apos;ll see the answer on this page.</p>
      </div>

      {balances.ready && (
        <section aria-labelledby="my-balances-title" className="card p-4" data-my-balances>
          <h2 id="my-balances-title" className="mb-2 text-base font-semibold text-charcoal">
            Your leave balances
          </h2>
          {balances.current ? (
            <LeaveBalances
              compact
              periodEnd={balances.current.periodEnd}
              figures={balances.current.figures}
              note={<p className="text-xs text-charcoal/70">From payroll (Smartly). Leave you&apos;ve booked since then isn&apos;t taken off here. Ask the office if something looks wrong.</p>}
            />
          ) : (
            <p className="text-sm text-charcoal/70" data-my-balances-empty>
              Your leave balances will show here once the office publishes them from payroll.
            </p>
          )}
        </section>
      )}

      <LeaveRequestForm today={today} />

      <section aria-labelledby="upcoming-title" className="flex flex-col gap-2">
        <h2 id="upcoming-title" className="text-lg font-semibold text-charcoal">
          Coming up
        </h2>
        {leave.upcoming.length === 0 ? (
          <p className="card p-4 text-sm text-charcoal/70">No leave requested from today on.</p>
        ) : (
          <ul className="card divide-y divide-charcoal/10 overflow-hidden">
            {leave.upcoming.map((row) => (
              <LeaveItem key={row.id} row={row} canWithdraw />
            ))}
          </ul>
        )}
      </section>

      {leave.past.length > 0 && (
        <section aria-labelledby="past-title" className="flex flex-col gap-2">
          <h2 id="past-title" className="text-lg font-semibold text-charcoal">
            Earlier and withdrawn
          </h2>
          <ul className="card divide-y divide-charcoal/10 overflow-hidden">
            {leave.past.map((row) => (
              <LeaveItem key={row.id} row={row} canWithdraw={false} />
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-charcoal/70">Sick leave is recorded by your manager. Earlydesk doesn&apos;t hold leave balances yet — ask your manager for yours.</p>
    </div>
  );
}
