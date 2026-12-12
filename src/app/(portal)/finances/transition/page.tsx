import Link from "next/link";
import { FinancePage, FigureStrip } from "@/components/finances/finance-page";
import { StatusPill } from "@/components/ui/status-pill";
import { getTransitionPreview, getTransitionRuns } from "@/lib/data/finance-transition";
import { TransitionApply } from "@/components/finances/transition-apply";
import { TRANSITION_DUE_DAYS, TRANSITION_RULES, transitionPlan } from "@/lib/finance-transition";
import { isManagementLogin } from "@/lib/data/profiles";
import { fmtDate, fmtDateTime, fmtWeek, plural } from "@/lib/finance-format";
import { formatCurrency } from "@/lib/utils";
import type { ChildWeek, FamilyPreview, FamilyWeek } from "@/lib/finance-transition";

export const metadata = { title: "Starting balances" };

export const dynamic = "force-dynamic";

const money = (n: number) => formatCurrency(n);

function ChildLine({ c }: { c: ChildWeek }) {
  return (
    <li className="py-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-medium text-charcoal">
          {c.childName}
          <span className="font-normal text-charcoal/70">{c.roomName ? ` · ${c.roomName}` : ""}{c.isFixed ? " · fixed weekly fee" : ""}</span>
        </span>
        <span className="tabular-nums text-charcoal">
          {c.status === "not_started" ? "Not charged" : c.status === "needs_checking" ? "Needs checking" : money(c.parentPays)}
          {c.winz > 0 && c.included ? <span className="text-charcoal/70"> after {money(c.winz)} WINZ</span> : null}
          {c.status === "estimate" ? <span className="text-charcoal/70"> (estimate)</span> : null}
        </span>
      </div>
      {c.notes.map((n) => (
        <p key={n} className="text-xs text-charcoal/80">
          {n}
        </p>
      ))}
      {c.alternative && (
        <p className="text-xs text-charcoal/80">
          {c.alternative.label}: {c.alternative.parentPays === null ? "can't be worked out" : money(c.alternative.parentPays)}.
        </p>
      )}
    </li>
  );
}

function WeekCell({ w }: { w: FamilyWeek }) {
  if (w.existing) {
    return (
      <span className="text-charcoal/70">
        {w.existing.number} ({w.existing.status})
      </span>
    );
  }
  return (
    <>
      <span className="font-medium tabular-nums">{money(w.proposed)}</span>
      {w.blocked.length > 0 && <span className="block text-xs text-status-action">to confirm first</span>}
      {w.blocked.length === 0 && Math.abs(w.proposed - w.reference) > 0.004 && <span className="block text-xs text-charcoal/70">ref. {money(w.reference)}</span>}
    </>
  );
}

function FamilyDetail({ f }: { f: FamilyPreview }) {
  return (
    <div className="flex flex-col gap-3 bg-canvas/60 px-4 py-3 text-sm">
      {f.attention.length > 0 && (
        <ul className="list-disc pl-5 text-charcoal">
          {f.attention.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        {[...f.weeks.map((w) => ({ title: `Week of ${fmtWeek(w.week)}`, children: w.children, total: w.calculated })), { title: `Week of ${fmtWeek(f.current.week)} (current — not yet owed)`, children: f.current.children, total: f.current.amount }].map((w) => (
          <div key={w.title} className="rounded-xl border border-charcoal/10 bg-white px-3 py-2">
            <p className="text-xs font-semibold text-charcoal">{w.title}</p>
            <ul className="divide-y divide-charcoal/10">
              {w.children.map((c) => (
                <ChildLine key={c.childId} c={c} />
              ))}
              {w.children.length === 0 && <li className="py-1.5 text-charcoal/70">No children charged.</li>}
            </ul>
            <p className="border-t border-charcoal/20 pt-1.5 text-right font-semibold tabular-nums">{money(w.total)}</p>
          </div>
        ))}
      </div>
      {f.historicalInvoices.length > 0 && (
        <p className="text-charcoal">
          From before the start date: {f.historicalInvoices.map((h) => `${h.number} (week of ${fmtDate(h.week)}, ${h.status}${h.balance ? `, ${money(h.balance)} owing` : ""})`).join("; ")}.
        </p>
      )}
    </div>
  );
}

/** Starting Fees in Earlydesk from a clean date. Opening the page only
 * works out a preview; the one thing that changes anything is the approve
 * and confirm step at the bottom (TransitionApply). */
export default async function TransitionPreviewPage() {
  if (!(await isManagementLogin())) {
    return (
      <FinancePage title="Starting balances" description="Preview of starting Fees in Earlydesk.">
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">This needs a manager or admin login.</p>
      </FinancePage>
    );
  }
  const [{ preview: p, closuresComplete, agreementsReady, bank }, { ready, runs }] = await Promise.all([getTransitionPreview(), getTransitionRuns()]);
  const plan = transitionPlan(p);
  const t = p.totals;
  const cols = 8 + p.historicalWeeks.length;

  return (
    <FinancePage
      title="Starting balances"
      description={`Preview of starting Fees, Invoices and Statements in Earlydesk from ${fmtDate(p.startDate)}.`}
    >
      <div role="note" className="rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-transition-readonly>
        <p className="font-semibold">This is a preview. Opening this page changes nothing.</p>
        <p className="mt-0.5">
          It&apos;s worked out live from Earlydesk each time you open it. The weeks of {p.historicalWeeks.map((w) => fmtWeek(w)).join(" and ")} use the fee arrangements of the week of {fmtWeek(p.referenceWeek)} (bookings, rates, 20 Hours ECE, discounts, fixed fees), adjusted only for start dates and closures in each week. Nothing is created until you approve and confirm at the bottom of the page. No invoices or statements are emailed, and Xero isn&apos;t touched.
        </p>
        <details className="mt-1">
          <summary className="cursor-pointer font-medium">Rules agreed on 13 December 2026</summary>
          <ul className="mt-1 list-disc pl-5">
            {TRANSITION_RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      </div>

      {(!closuresComplete || !agreementsReady) && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {!closuresComplete && <p>Centre closures couldn&apos;t be loaded, so these figures may include closed days. Refresh before relying on them.</p>}
          {!agreementsReady && <p>Fee arrangements couldn&apos;t be loaded.</p>}
        </div>
      )}

      <FigureStrip
        figures={[
          { label: "Owing now", value: money(t.outstandingNow), scope: "Unpaid sent invoices today, all families", detail: t.overdueNow > 0 ? `${money(t.overdueNow)} overdue` : "Nothing overdue" },
          { label: "Historical to remove", value: money(t.historicalToRemove), scope: `Owing from weeks before ${fmtDate(p.startDate)}`, detail: `Opening balance for every family: ${money(0)}` },
          {
            label: "Charges to create",
            value: money(t.weeks.reduce((s, w) => s + w.proposed, 0)),
            scope: t.weeks.map((w) => `${fmtDate(w.week)}: ${money(w.proposed)}`).join(" · "),
            detail: `${plural(t.weeks.reduce((s, w) => s + w.invoices, 0), "invoice")}, not emailed`,
          },
          { label: "Proposed balance", value: money(t.proposedBalance), scope: "Owing across all families after the change, before any payments are matched", detail: t.credit > 0 ? `${money(t.credit)} in credits to review` : "No credits recorded" },
        ]}
      />

      {p.attention.length > 0 && (
        <section aria-labelledby="tr-attention" className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-transition-attention>
          <h2 id="tr-attention" className="text-base font-semibold text-charcoal">
            Needs your attention
          </h2>
          <div className="mt-2 flex flex-col gap-3">
            {p.attention.map((a) => (
              <details key={a.topic} open={a.items.length <= 8} className="text-sm">
                <summary className="cursor-pointer font-medium text-charcoal">
                  {a.topic} <span className="font-normal text-charcoal/70">({a.items.length})</span>
                </summary>
                <ul className="mt-1 list-disc pl-5 text-charcoal/90">
                  {a.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </section>
      )}

      <section aria-label="By family account" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] text-sm" data-transition-table>
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="px-4 py-2.5">Family account</th>
                <th scope="col" className="px-3 py-2.5 text-right">Owing now</th>
                <th scope="col" className="px-3 py-2.5 text-right">Historical removed</th>
                <th scope="col" className="px-3 py-2.5 text-right">Opening {fmtDate(p.startDate)}</th>
                {p.historicalWeeks.map((w) => (
                  <th key={w} scope="col" className="px-3 py-2.5 text-right">
                    Week of {fmtDate(w)}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2.5 text-right">Payments recorded</th>
                <th scope="col" className="px-3 py-2.5 text-right">Credits (review)</th>
                <th scope="col" className="px-3 py-2.5 text-right">Proposed balance</th>
                <th scope="col" className="px-3 py-2.5 pr-4 text-right">Week of {fmtDate(p.referenceWeek)} (not yet owed)</th>
              </tr>
            </thead>
            <tbody>
              {p.families.map((f) => (
                <FamilyRows key={f.key} f={f} cols={cols} />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-charcoal/20 font-semibold" data-transition-total>
                <th scope="row" className="px-4 py-2.5 text-left">
                  Centre total <span className="font-normal text-charcoal/70">({plural(t.families, "family account")})</span>
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums">{money(t.outstandingNow)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{money(t.historicalToRemove)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{money(0)}</td>
                {t.weeks.map((w) => (
                  <td key={w.week} className="px-3 py-2.5 text-right tabular-nums">
                    {money(w.proposed)}
                  </td>
                ))}
                <td className="px-3 py-2.5 text-right tabular-nums">{money(t.paymentsRecorded)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{money(t.credit)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{money(t.proposedBalance)}</td>
                <td className="px-3 py-2.5 pr-4 text-right tabular-nums">{money(t.current)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="border-t border-charcoal/10 px-4 py-2 text-xs text-charcoal/70">
          Open a family to see each child&apos;s charge and anything that differs. Proposed balance = opening + anything still owing from {fmtDate(p.startDate)} on + the new charges. Credits are shown for review and not deducted.
        </p>
      </section>

      <section aria-labelledby="tr-bank" className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4 text-sm text-charcoal" data-transition-bank>
        <h2 id="tr-bank" className="text-base font-semibold">
          Payments from Xero
        </h2>
        {bank.loaded ? (
          <ul className="mt-1 list-disc pl-5">
            <li>
              {plural(bank.sinceStart.count, "incoming bank line")} dated {fmtDate(p.startDate)} or later are loaded in Earlydesk
              {bank.sinceStart.to ? ` (latest ${fmtDate(bank.sinceStart.to)})` : ""}: {bank.sinceStart.pending} waiting for you, {bank.sinceStart.approved} already approved, {bank.sinceStart.notFees} marked not fees. Not all of them are fees.
            </li>
            <li>{money(t.paymentsRecorded)} of payments are already recorded against invoices from the start date on, so nothing can be counted twice.</li>
            <li>
              {plural(bank.beforeStart.count, "incoming line")} dated before {fmtDate(p.startDate)} ({bank.beforeStart.pending} still waiting) would be left out of matching.
            </li>
            <li>Last successful load from Xero: {bank.lastSync ? fmtDateTime(bank.lastSync) : "none recorded"}. Nothing is matched or approved automatically — you approve each one in <Link href="/finances/payments" className="font-medium text-lilac-700 underline-offset-4 hover:underline">Match payments</Link>.</li>
          </ul>
        ) : (
          <p className="mt-1">Bank lines couldn&apos;t be loaded.</p>
        )}
      </section>

      {closuresComplete && agreementsReady && (
        <TransitionApply
          ready={ready}
          runs={runs}
          summary={{
            fingerprint: plan.fingerprint,
            weeks: p.historicalWeeks.map((week) => {
              const list = plan.create.filter((c) => c.week === week);
              return { week, count: list.length, total: Math.round(list.reduce((s, c) => s + c.totalDue, 0) * 100) / 100 };
            }),
            createCount: plan.create.length,
            createTotal: plan.createTotal,
            setAsideCount: plan.setAside.length,
            setAsideTotal: plan.setAsideTotal,
            leftAlone: plan.leftAlone.map((l) => `${l.number} (${l.familyName})`),
            waiting: plan.waiting.map((w) => ({ familyName: w.familyName, week: w.week })),
            dueDays: TRANSITION_DUE_DAYS,
          }}
        />
      )}
    </FinancePage>
  );
}

function FamilyRows({ f, cols }: { f: FamilyPreview; cols: number }) {
  const flagged = f.attention.length > 0 || f.weeks.some((w) => w.children.some((c) => c.notes.length > 0));
  return (
    <>
      <tr className="border-b border-charcoal/10 align-top" data-transition-family={f.familyName}>
        <th scope="row" className="px-4 py-2.5 text-left font-medium text-charcoal">
          {f.billPayerId ? (
            <Link href={`/finances/clients/${f.billPayerId}`} className="hover:underline">
              {f.familyName}
            </Link>
          ) : (
            <span className="italic">{f.familyName}</span>
          )}
          <span className="block text-xs font-normal text-charcoal/70">{f.children.join(", ") || "No active children"}</span>
          {flagged && (
            <StatusPill tone="attention" className="mt-1">
              Check
            </StatusPill>
          )}
        </th>
        <td className="px-3 py-2.5 text-right tabular-nums">{money(f.outstandingNow)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums">{f.historicalToRemove > 0 ? `−${money(f.historicalToRemove)}` : money(0)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums">{money(f.opening)}</td>
        {f.weeks.map((w) => (
          <td key={w.week} className="px-3 py-2.5 text-right">
            <WeekCell w={w} />
          </td>
        ))}
        <td className="px-3 py-2.5 text-right tabular-nums">{money(f.paymentsRecorded)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums">{f.credit > 0 ? money(f.credit) : "—"}</td>
        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{money(f.proposedBalance)}</td>
        <td className="px-3 py-2.5 pr-4 text-right tabular-nums">
          {money(f.current.amount)}
          <span className="block text-xs text-charcoal/70">{f.current.existing ? `${f.current.existing.number} (${f.current.existing.status})` : "not drafted yet"}</span>
        </td>
      </tr>
      <tr className="border-b border-charcoal/10">
        <td colSpan={cols} className="p-0">
          <details>
            <summary className="cursor-pointer px-4 py-1.5 text-xs font-medium text-lilac-700">Children and details</summary>
            <FamilyDetail f={f} />
          </details>
        </td>
      </tr>
    </>
  );
}
