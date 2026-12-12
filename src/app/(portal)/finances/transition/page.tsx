import Link from "next/link";
import { FinancePage, FigureStrip } from "@/components/finances/finance-page";
import { StatusPill } from "@/components/ui/status-pill";
import { TransitionApply } from "@/components/finances/transition-apply";
import { getTransitionPreview, getTransitionRuns } from "@/lib/data/finance-transition";
import { isManagementLogin } from "@/lib/data/profiles";
import { fmtDate, fmtDateTime, fmtWeek, plural } from "@/lib/finance-format";
import { TRANSITION_DUE_DAYS, TRANSITION_RULES, transitionPlan } from "@/lib/finance-transition";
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
          <span className="font-normal text-charcoal/70">
            {c.roomName ? ` · ${c.roomName}` : ""}
            {c.isFixed ? " · fixed weekly fee" : ""}
          </span>
        </span>
        <span className="tabular-nums text-charcoal">{c.status === "not_started" ? "Not charged" : c.status === "needs_checking" ? "Needs checking" : money(c.parentPays)}</span>
      </div>
      {c.included && c.status !== "needs_checking" && (
        <p className="text-xs text-charcoal/70">
          Fee {money(c.feeTotal)}
          {c.winz > 0 ? ` − ${money(c.winz)} WINZ` : ""}
          {c.fundedHours > 0 ? ` · ${c.fundedHours} h 20 Hours ECE` : ""}
          {c.status === "estimate" ? " · estimate" : ""}
        </p>
      )}
      {c.winzOnFile > c.winz + 0.004 && c.included && <p className="text-xs text-status-action">{money(c.winzOnFile)} WINZ on file — more than the fee.</p>}
      {[...(c.status === "needs_checking" || c.status === "not_started" ? c.notes : []), ...c.differences.map((d) => d.text)].map((n) => (
        <p key={n} className="text-xs text-charcoal/80">
          {n}
        </p>
      ))}
      {c.ownPays !== null && <p className="text-xs text-charcoal/80">On booked hours in that week&apos;s own circumstances it would be {money(c.ownPays)}.</p>}
    </li>
  );
}

function WeekCell({ w, same }: { w: FamilyWeek; same: boolean }) {
  return (
    <td className="px-3 py-2.5 text-right align-top">
      <span className="font-medium tabular-nums">{money(w.familyPays)}</span>
      <span className="block text-xs tabular-nums text-charcoal/70">
        fee {money(w.feeTotal)}
        {w.winz > 0 ? ` · WINZ ${money(w.winz)}` : ""}
      </span>
      {w.existing && (
        <span className="block text-xs text-charcoal/70">
          {w.existing.number} ({w.existing.status})
        </span>
      )}
      {!w.existing && !w.isReference && (w.blocked.length > 0 || w.decisions.length > 0) && (
        <span className="block text-xs text-status-action">{w.decisions.length ? "your decision first" : "to confirm first"}</span>
      )}
      {!w.existing && w.isReference && <span className="block text-xs text-charcoal/70">not drafted yet</span>}
      {!same && !w.isReference && <span className="block text-xs font-medium text-status-action">differs</span>}
    </td>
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
        {f.weeks.map((w) => (
          <div key={w.week} className="rounded-xl border border-charcoal/10 bg-white px-3 py-2">
            <p className="text-xs font-semibold text-charcoal">
              Week of {fmtWeek(w.week)}
              {w.isReference ? " (reference — not yet owed)" : " (copy)"}
            </p>
            <ul className="divide-y divide-charcoal/10">
              {w.children.map((c) => (
                <ChildLine key={c.childId} c={c} />
              ))}
              {w.children.length === 0 && <li className="py-1.5 text-charcoal/70">No children charged.</li>}
            </ul>
            <p className="border-t border-charcoal/20 pt-1.5 text-right font-semibold tabular-nums">{money(w.familyPays)}</p>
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
 * works out a comparison; the one thing that changes anything is the
 * approve and confirm step at the bottom (TransitionApply). */
export default async function TransitionPreviewPage() {
  if (!(await isManagementLogin())) {
    return (
      <FinancePage title="Starting balances" description="Starting Fees in Earlydesk.">
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">This needs a manager or admin login.</p>
      </FinancePage>
    );
  }
  const [{ preview: p, closuresComplete, agreementsReady, bank }, { ready, runs }] = await Promise.all([getTransitionPreview(), getTransitionRuns()]);
  const plan = transitionPlan(p);
  const t = p.totals;
  const copied = t.weeks.filter((w) => !w.isReference);
  const cols = 6 + t.weeks.length;

  return (
    <FinancePage title="Starting balances" description={`Starting Fees, Invoices and Statements in Earlydesk from ${fmtDate(p.startDate)}.`}>
      <div role="note" className="rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-transition-readonly>
        <p className="font-semibold">This is a comparison. Opening this page changes nothing.</p>
        <p className="mt-0.5">
          The weeks of {p.historicalWeeks.map((w) => fmtWeek(w)).join(" and ")} are identical copies of the week of {fmtWeek(p.referenceWeek)}, worked out live by the same calculation as Fees. No invoice is created until you approve and confirm at the bottom of the page. Nothing is emailed, no payment is matched for you, and Xero isn&apos;t touched.
        </p>
        <details className="mt-1">
          <summary className="cursor-pointer font-medium">How this one-off setup works</summary>
          <ul className="mt-1 list-disc pl-5">
            {TRANSITION_RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      </div>

      {(!closuresComplete || !agreementsReady) && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {!closuresComplete && <p>Centre closures couldn&apos;t be loaded. Refresh before relying on these figures.</p>}
          {!agreementsReady && <p>Fee arrangements couldn&apos;t be loaded.</p>}
        </div>
      )}

      <section aria-labelledby="tr-compare" className="rounded-2xl border border-charcoal/10 bg-white" data-transition-compare>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
          <h2 id="tr-compare" className="text-base font-semibold text-charcoal">
            The three weeks side by side
          </h2>
          <StatusPill tone={t.identical ? "ready" : "action"}>{t.identical ? "All three weeks are identical" : "The weeks differ — see the family rows marked “differs”"}</StatusPill>
        </div>
        <div className="overflow-x-auto px-2 pb-3 pt-2">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="px-3 py-2">Description</th>
                {t.weeks.map((w) => (
                  <th key={w.week} scope="col" className="px-3 py-2 text-right">
                    {fmtWeek(w.week)}
                    <span className="block font-normal">{w.isReference ? "master reference" : "copy"}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              <tr>
                <th scope="row" className="px-3 py-2 text-left font-medium">Family accounts</th>
                {t.weeks.map((w) => (
                  <td key={w.week} className="px-3 py-2 text-right tabular-nums">{w.families}</td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="px-3 py-2 text-left font-medium">Families pay</th>
                {t.weeks.map((w) => (
                  <td key={w.week} className="px-3 py-2 text-right tabular-nums">{money(w.familiesPay)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  WINZ subsidies <span className="font-normal text-charcoal/70">(applied to fees)</span>
                </th>
                {t.weeks.map((w) => (
                  <td key={w.week} className="px-3 py-2 text-right tabular-nums">{money(w.winz)}</td>
                ))}
              </tr>
              <tr className="font-semibold">
                <th scope="row" className="px-3 py-2 text-left">Total fees</th>
                {t.weeks.map((w) => (
                  <td key={w.week} className="px-3 py-2 text-right tabular-nums">
                    {money(w.feeTotal)}
                    <span className="block text-xs font-normal text-charcoal/70">{w.reconciles ? "= families pay + WINZ" : "doesn't add up — tell Claude"}</span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        {t.winzUnused > 0 && (
          <p className="border-t border-charcoal/10 px-5 py-2 text-sm text-charcoal" data-transition-winz>
            <span className="font-medium">WINZ:</span> {money(t.winzUnused)} more WINZ is on children&apos;s records each week than the fees it covers (their subsidy is bigger than their fee). It isn&apos;t counted above, so the three figures add up. The children are listed under “WINZ on file is more than the fee” below.
          </p>
        )}
      </section>

      <FigureStrip
        figures={[
          { label: "Owing now", value: money(t.outstandingNow), scope: "Unpaid sent invoices today, all families", detail: t.overdueNow > 0 ? `${money(t.overdueNow)} overdue` : "Nothing overdue" },
          { label: "Historical to remove", value: money(t.historicalToRemove), scope: `Owing from weeks before ${fmtDate(p.startDate)}`, detail: `Opening balance for every family: ${money(0)}` },
          {
            label: "Historical invoices to create",
            value: money(plan.createTotal),
            scope: copied.map((w) => `${fmtDate(w.week)}: ${money(plan.create.filter((c) => c.week === w.week).reduce((s, c) => s + c.totalDue, 0))}`).join(" · "),
            detail: `${plural(plan.create.length, "invoice")} ready, not emailed${plan.waiting.length ? ` · ${plan.waiting.length} waiting` : ""}`,
          },
          { label: "Proposed balance", value: money(t.proposedBalance), scope: "Owing across all families once every copied week is invoiced, before payments are matched", detail: t.credit > 0 ? `${money(t.credit)} in credits to review` : "No credits recorded" },
        ]}
      />

      {p.attention.length > 0 && (
        <section aria-labelledby="tr-attention" className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4" data-transition-attention>
          <h2 id="tr-attention" className="text-base font-semibold text-charcoal">
            For your review
          </h2>
          <div className="mt-2 flex flex-col gap-3">
            {p.attention.map((a) => (
              <details key={a.topic} open={a.items.length <= 8 || /decision/.test(a.topic)} className="text-sm">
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
          <table className="w-full min-w-[1080px] text-sm" data-transition-table>
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="px-4 py-2.5">Family account</th>
                <th scope="col" className="px-3 py-2.5 text-right">Owing now</th>
                <th scope="col" className="px-3 py-2.5 text-right">Historical removed</th>
                <th scope="col" className="px-3 py-2.5 text-right">Opening {fmtDate(p.startDate)}</th>
                {t.weeks.map((w) => (
                  <th key={w.week} scope="col" className="px-3 py-2.5 text-right">
                    Week of {fmtDate(w.week)}
                    <span className="block font-normal">{w.isReference ? "reference, not yet owed" : "copy"}</span>
                  </th>
                ))}
                <th scope="col" className="px-3 py-2.5 text-right">Payments &amp; credits</th>
                <th scope="col" className="px-3 py-2.5 pr-4 text-right">Proposed balance</th>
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
                  <td key={w.week} className="px-3 py-2.5 text-right tabular-nums" data-week-total={w.week}>
                    {money(w.familiesPay)}
                  </td>
                ))}
                <td className="px-3 py-2.5 text-right tabular-nums">{money(t.paymentsRecorded + t.credit)}</td>
                <td className="px-3 py-2.5 pr-4 text-right tabular-nums">{money(t.proposedBalance)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="border-t border-charcoal/10 px-4 py-2 text-xs text-charcoal/70">
          Each week shows what the family pays, with the fee and WINZ underneath. Open a family for each child&apos;s breakdown. Proposed balance = opening + anything still owing from {fmtDate(p.startDate)} on + the two copied weeks. Credits are shown for review and not deducted.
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
              {plural(bank.beforeStart.count, "incoming line")} dated before {fmtDate(p.startDate)} ({bank.beforeStart.pending} still waiting) are left out of matching.
            </li>
            <li>
              Last successful load from Xero: {bank.lastSync ? fmtDateTime(bank.lastSync) : "none recorded"}. Nothing is matched or approved automatically — you approve each one in{" "}
              <Link href="/finances/payments" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                Match payments
              </Link>
              .
            </li>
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
            waiting: plan.waiting.map((w) => ({ familyName: w.familyName, week: w.week, why: w.decision ? ("decision" as const) : ("confirm" as const) })),
            dueDays: TRANSITION_DUE_DAYS,
          }}
        />
      )}
    </FinancePage>
  );
}

function FamilyRows({ f, cols }: { f: FamilyPreview; cols: number }) {
  const flagged = f.attention.length > 0 || f.weeks.some((w) => w.children.some((c) => c.differences.length > 0 || (w.isReference && c.winzOnFile > c.winz + 0.004)));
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
          <WeekCell key={w.week} w={w} same={f.identical} />
        ))}
        <td className="px-3 py-2.5 text-right tabular-nums">
          {money(f.paymentsRecorded)}
          {f.credit > 0 && <span className="block text-xs text-charcoal/70">{money(f.credit)} credit to review</span>}
        </td>
        <td className="px-3 py-2.5 pr-4 text-right font-semibold tabular-nums">{money(f.proposedBalance)}</td>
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
