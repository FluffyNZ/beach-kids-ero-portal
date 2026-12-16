"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { FigureStrip } from "@/components/finances/finance-page";
import { IncomeSpendColumns, MonthlyTrend, SpendBars } from "@/components/finances/dashboard-charts";
import { fmtDate, fmtDateTime, fmtRange } from "@/lib/finance-format";
import { money } from "@/lib/fees/matching";
import { DASH_PERIODS } from "@/lib/expenses/dashboard";
import type { FundingDashboard as Data } from "@/lib/data/funding-dashboard";

type Ready = Extract<Data, { state: "ready" }>;

function Filters({ data }: { data: Ready }) {
  const router = useRouter();
  const [period, setPeriod] = useState<string>(data.period.key);
  const [from, setFrom] = useState(data.period.start);
  const [to, setTo] = useState(data.period.end);
  const go = (next: { period?: string; gst?: string; from?: string; to?: string }) => {
    const p = next.period ?? period;
    const q = new URLSearchParams({ period: p, gst: next.gst ?? data.gst });
    if (p === "custom") {
      q.set("from", next.from ?? from);
      q.set("to", next.to ?? to);
    }
    router.push(`/finances/funding?${q.toString()}`);
  };
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        go({});
      }}
      data-dashboard-filters
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Dates</span>
        <select
          className="input"
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value);
            if (e.target.value !== "custom") go({ period: e.target.value });
          }}
          data-period
        >
          {DASH_PERIODS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {period === "custom" && (
        <>
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">From</span>
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} data-from />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">To</span>
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} data-to />
          </label>
          <button type="submit" className="btn-secondary" data-show>
            Show
          </button>
        </>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="label">Spending shown</span>
        <select className="input" value={data.gst} onChange={(e) => go({ gst: e.target.value })} data-gst>
          <option value="incl">As paid (including GST)</option>
          <option value="excl">Excluding GST</option>
        </select>
      </label>
    </form>
  );
}

function FundingPeriodPanel({ data }: { data: Ready }) {
  const fp = data.fundingPeriod;
  const pr = data.projection;
  const bal = data.balance;
  if (!fp) {
    return (
      <Panel title="This funding period" bodyClassName="px-5 pb-5">
        <p className="text-sm text-charcoal/70" data-no-period>
          No funding period includes today. Add one below to see the days to the next payment and the projection.
        </p>
      </Panel>
    );
  }
  return (
    <Panel title={`This funding period: ${fp.label}`} description="Worked out from today, whatever dates are chosen above." bodyClassName="px-5 pb-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3" data-funding-panel>
        <div className="flex flex-col gap-1" data-next-payment>
          <p className="text-sm font-medium text-charcoal">Next payment</p>
          {fp.nextPaymentDate ? (
            <>
              <p className="text-2xl font-semibold tracking-tight text-charcoal">{pr.state !== "no_period" && pr.daysToNext !== null ? `${pr.daysToNext} days` : "—"}</p>
              <p className="text-xs text-charcoal/70">Due {fmtDate(fp.nextPaymentDate)}, the first working day of the month.</p>
            </>
          ) : (
            <p className="text-sm text-charcoal/70">No next payment date set.</p>
          )}
        </div>
        <div className="flex flex-col gap-1" data-projection={pr.state}>
          <p className="text-sm font-medium text-charcoal">Projected at the next payment (estimate)</p>
          {pr.state === "ready" ? (
            <>
              <p className="text-2xl font-semibold tracking-tight text-charcoal">{money(pr.projected)}</p>
              <p className="text-xs text-charcoal/70">
                Since the deposit on {fmtDate(pr.from)}: {money(pr.incomeSoFar)} counted in, {money(pr.spendingSoFar)} approved spending. Then about {money(pr.weeklyIncome)} a week in (fees, WINZ, other income) and {money(pr.weeklySpending)} a week out, for {pr.weeksLeft} more weeks.
              </p>
              <p className="text-xs text-charcoal/70">Payments still awaiting review aren&apos;t included. Not a forecast of the bank balance.</p>
            </>
          ) : (
            <p className="text-sm text-charcoal/70">Confirm the funding deposit below to see this. Nothing is assumed about which deposit it was.</p>
          )}
        </div>
        <div className="flex flex-col gap-1" data-balance={bal.state}>
          <p className="text-sm font-medium text-charcoal">Estimated bank balance</p>
          {bal.state === "ready" ? (
            <>
              <p className="text-2xl font-semibold tracking-tight text-charcoal">{money(bal.balance)}</p>
              <p className="text-xs text-charcoal/70">
                Verified {money(bal.opening)} at the end of {fmtDate(bal.openingDate)}, plus {money(bal.moneyIn)} in and less {money(bal.moneyOut)} out since, from {data.bankAccountName ?? "the bank feed"}. Up to the last sync.
              </p>
            </>
          ) : bal.state === "feed_too_short" ? (
            <p className="text-sm text-charcoal/70">The bank feed starts {fmtDate(bal.feedStart)}, after the opening balance date ({fmtDate(bal.openingDate)}), so it can&apos;t be worked out. Record a later verified balance.</p>
          ) : (
            <p className="text-sm text-charcoal/70">Shown once a verified opening balance (from a bank statement) is recorded on the funding period below.</p>
          )}
        </div>
      </div>
    </Panel>
  );
}

export function FundingDashboard({ data }: { data: Ready }) {
  const dates = fmtRange(data.period.start, data.period.end);
  const s = data.spending;
  const b = data.income.bySource;
  const gstText = data.gst === "excl" ? "Excluding GST, from Xero's GST" : "As paid, including GST";
  const notes: string[] = [];
  if (data.feedStart && data.period.start < data.feedStart) notes.push(`The bank feed starts ${fmtDate(data.feedStart)}; money before then isn't included.`);
  if (data.gst === "excl" && s.gstUnknown) notes.push(`${s.gstUnknown} approved payment${s.gstUnknown === 1 ? " has" : "s have"} no GST in Xero (bank statement lines) and ${s.gstUnknown === 1 ? "is" : "are"} shown as paid.`);
  if (data.sameMoney) notes.push(`${data.sameMoney} income entr${data.sameMoney === 1 ? "y is" : "ies are"} the same money as a bank deposit and counted once.`);

  return (
    <section aria-label="Funding dashboard" className="flex flex-col gap-5" data-dashboard>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Filters data={data} />
        <p className="text-xs text-charcoal/70" data-dashboard-dates>
          {data.period.label}: {dates}
          {data.lastSync ? ` · bank feed synced ${fmtDateTime(data.lastSync)}` : " · not synced yet"}
        </p>
      </div>
      {notes.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-xl border border-charcoal/10 bg-charcoal/[0.03] px-4 py-2.5 text-xs text-charcoal/80" data-dashboard-notes>
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <FigureStrip
        figures={[
          { label: "Income received", value: money(data.income.total), scope: `Counted income, ${dates}`, detail: `Funding ${money(b.funding)} · fees ${money(b.fees)} · WINZ ${money(b.winz)} · other ${money(b.other)}` },
          { label: "Approved spending", value: money(s.approved), scope: `${s.approvedCount} payment${s.approvedCount === 1 ? "" : "s"} approved`, detail: gstText },
          { label: "Net movement", value: money(data.net), scope: "Counted income less approved spending", detail: data.net < 0 ? "More approved spending than counted income" : undefined },
          { label: "Bank movement", value: money(data.bank.net), scope: `In ${money(data.bank.moneyIn)} · out ${money(data.bank.moneyOut)}`, detail: "Everything in and out of the account, decided or not" },
        ]}
      />
      <FigureStrip
        figures={[
          { label: "Awaiting review", value: money(s.awaiting), scope: `${s.awaitingCount} payment${s.awaitingCount === 1 ? "" : "s"} out, not decided`, detail: "Not counted as spending yet", emphasis: s.awaitingCount ? "attention" : undefined },
          { label: "Excluded", value: money(s.excluded), scope: `${s.excludedCount} payment${s.excludedCount === 1 ? "" : "s"}`, detail: "Transfers, financing, drawings, tax, refunds" },
          { label: "Money in, not counted", value: money(data.notCounted.total), scope: `${data.notCounted.count} deposit${data.notCounted.count === 1 ? "" : "s"} not decided as income`, detail: "Loans, transfers and unmatched payments", emphasis: data.notCounted.count ? "attention" : undefined },
          { label: "Average weekly spending", value: money(data.weeklySpending), scope: "Approved spending per week", detail: gstText },
        ]}
      />
      <div className="-mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link href="/finances/match-expenses?view=awaiting" className="font-medium text-lilac-700 underline-offset-2 hover:underline" data-link-awaiting>
          Review spending in Match expenses
        </Link>
        <Link href="/finances/payments" className="font-medium text-lilac-700 underline-offset-2 hover:underline" data-link-payments>
          Decide money in, in Match payments
        </Link>
      </div>

      <FundingPeriodPanel data={data} />

      <Panel title={data.chart.unit === "week" ? "Income and spending, week by week" : "Income and spending, month by month"} description={`Counted income and approved spending, ${dates}. ${gstText}.`} bodyClassName="px-5 pb-5">
        <IncomeSpendColumns buckets={data.chart.buckets} unit={data.chart.unit} caption={`Income and approved spending, ${dates}`} />
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Spending by category" description={`Approved spending, ${dates}. Split payments count in each part's category.`} bodyClassName="px-5 pb-5">
          <SpendBars bars={data.byCategory} name="Spending by category" empty="No approved spending in these dates yet." />
        </Panel>
        <Panel title="Spending by room" description={`Approved spending, ${dates}. Centre is spending for the whole centre.`} bodyClassName="px-5 pb-5">
          {data.stage2Ready ? (
            <SpendBars bars={data.byRoom} name="Spending by room" empty="No approved spending in these dates yet." />
          ) : (
            <p className="text-sm text-charcoal/70">Rooms need database update 0129 applied first.</p>
          )}
        </Panel>
      </div>

      <Panel title="The last six months" description={`Counted income and approved spending by month. ${gstText}.`} bodyClassName="px-5 pb-5">
        <MonthlyTrend buckets={data.trend} caption="Income and approved spending by month, the last six months" />
      </Panel>

      {data.notCounted.count > 0 && (
        <Panel title="Money in, not counted" count={data.notCounted.count} description="Deposits nobody has decided are income. Loans and transfers belong here; family payments count once they're approved in Match payments." action={{ label: "Open Match payments", href: "/finances/payments" }} bodyClassName="px-5 pb-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-sm" data-not-counted>
              <caption className="sr-only">Money in, not counted, largest first</caption>
              <thead className="text-xs text-charcoal/70">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Date</th>
                  <th className="py-1.5 pr-3 font-medium">From</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Amount</th>
                  <th className="py-1.5 font-medium">Why it isn&apos;t counted</th>
                </tr>
              </thead>
              <tbody>
                {data.notCounted.rows.slice(0, 12).map((r) => (
                  <tr key={r.id} className="border-t border-charcoal/10">
                    <td className="whitespace-nowrap py-1.5 pr-3">{fmtDate(r.date)}</td>
                    <td className="py-1.5 pr-3">{r.payer ?? "—"}</td>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums">{money(r.amount)}</td>
                    <td className="py-1.5 text-charcoal/80">{r.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.notCounted.count > 12 && <p className="mt-2 text-xs text-charcoal/70">The 12 largest of {data.notCounted.count} are shown.</p>}
        </Panel>
      )}
    </section>
  );
}
