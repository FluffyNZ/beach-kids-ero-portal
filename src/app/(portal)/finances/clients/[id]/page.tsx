import Link from "next/link";
import { getFamilyNoFeeWeeks } from "@/lib/data/holiday-fees";
import { notFound } from "next/navigation";
import { FinancePage } from "@/components/finances/finance-page";
import { EditFamilyAccountButton } from "@/components/finances/family-account-forms";
import { StatementHistory } from "@/components/finances/statement-history";
import { Panel } from "@/components/ui/panel";
import { StatusPill } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { getFamilyAccountDetail } from "@/lib/data/finance-hub";
import { INVOICE_STATE_LABEL, INVOICE_STATE_TONE, fmtDate, fmtWeek, invoiceBalance, invoiceState, linkedChildrenSummary, plural, splitLinkedChildren } from "@/lib/finance-format";
import { addDays, formatCurrency, mondayOfDateString } from "@/lib/utils";
import { displayName } from "@/lib/name-format";
import { FamilyBillingSettings } from "@/components/finances/family-billing-settings";
import { DEFAULT_PREFERENCES } from "@/lib/billing/preferences";
import { invoicePaymentLines } from "@/lib/finance-history";
import { DELIVERY_LABEL, deliveryState } from "@/lib/invoices/workflow";
import { ApplyCreditButton } from "@/components/finances/apply-credit-button";
import { formatNzDateTime } from "@/lib/nz-time";
import { loadStoredStatements } from "@/lib/data/familyboost";
import { quarterByKey } from "@/lib/familyboost/quarters";
import { welcomeStatusFor } from "@/lib/data/onboarding";
import { WELCOME_STATUS_LABEL } from "@/lib/onboarding/welcome";
import { createClient } from "@/lib/supabase/server";
import { getFamilyFees } from "@/lib/data/family-fees";
import { cn } from "@/lib/utils";

export const metadata = { title: "Family account" };

export const dynamic = "force-dynamic";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "transactions", label: "Transactions" },
  { key: "agreements", label: "Fee agreements", short: "Agreements" },
  { key: "billing", label: "Billing settings", short: "Billing" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function FamilyAccountPage({ params, searchParams }: { params: { id: string }; searchParams?: { tab?: string } }) {
  const [d, fbStatements, fees] = await Promise.all([getFamilyAccountDetail(params.id), loadStoredStatements(createClient(), null, params.id), getFamilyFees(params.id)]);
  if (!d) notFound();
  const tab: Tab = TABS.find((t) => t.key === searchParams?.tab)?.key ?? "overview";
  const { account, balances, today } = d;
  // 0160: weeks in the last six months with no fees for this family (a pause, or a child's week made free).
  const noFeeWeeks = (await getFamilyNoFeeWeeks(params.id, addDays(mondayOfDateString(today), -26 * 7), addDays(mondayOfDateString(today), 7)).catch(() => [])).reverse();
  // The family's welcome email, if one has been started (draft, partly sent or sent).
  const welcome = await welcomeStatusFor({ familyId: params.id });
  // Current children first, then former ones — the summary counts this same list.
  const { current: enrolled, former } = splitLinkedChildren(d.children);
  const lastPayment = d.payments[0];
  const history = [...d.history].reverse();
  const paymentsMade = history.filter((h) => h.kind === "payment");
  const prefs = d.billing.prefs ?? { ...DEFAULT_PREFERENCES, paymentMethod: account.pays_by_automatic_payment ? ("automatic_payment" as const) : ("bank_transfer" as const) };

  return (
    <FinancePage
      title={account.full_name}
      description="Family account"
      actions={
        <>
          <EditFamilyAccountButton account={account} />
          {welcome ? (
            <Link href={`/children/welcome?email=${welcome.id}`} className="btn-secondary" data-family-welcome data-family-welcome-status={welcome.status}>
              Welcome email: {(WELCOME_STATUS_LABEL[welcome.status] ?? welcome.status).toLowerCase()}
            </Link>
          ) : (
            enrolled.length > 0 && (
              <Link href={`/children/welcome?family=${account.id}`} className="btn-secondary" data-family-welcome>
                Prepare welcome
              </Link>
            )
          )}
          <Link href={`/finances/statements?family=${account.id}`} className="btn-primary" data-account-statement>
            Statement
          </Link>
        </>
      }
    >
      <Link href="/finances/clients" className="-mt-3 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
        ← All family accounts
      </Link>

      {d.flags.length > 0 && (
        <section className="rounded-2xl border border-status-action/40 bg-status-actionBg px-5 py-4" aria-label="Needs checking" data-family-flags>
          <h2 className="text-sm font-semibold text-charcoal">Needs checking</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {d.flags.map((f) => (
              <li key={f.kind} className="text-sm text-charcoal" data-family-flag={f.kind}>
                <span className="font-medium">{f.title}.</span> {f.detail}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-charcoal/70">Only approved payments count, so nothing is assumed paid. Nothing has been changed or sent.</p>
        </section>
      )}

      {/* What the family owes right now, with unpaid invoices and credit shown separately (never netted silently). */}
      <section aria-label="Account summary" className="rounded-2xl border border-charcoal/10 bg-white" data-account-summary>
        <dl className="grid divide-y divide-charcoal/10 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4" data-figure={balances.net < 0 ? "credit-remaining" : "to-pay-now"}>
            <dt className="text-sm font-medium text-charcoal">{balances.net < 0 ? "Credit remaining" : "To pay now"}</dt>
            <dd className="text-3xl font-semibold tabular-nums tracking-tight text-charcoal">{formatCurrency(Math.abs(balances.net))}</dd>
            <dd className="text-xs text-charcoal/70">{balances.net < 0 ? "After their unpaid invoices are covered" : "Unpaid invoices less available credit"} · as of {fmtDate(today)}</dd>
          </div>
          <div className="px-5 py-4" data-figure="unpaid-invoices">
            <dt className="text-sm font-medium text-charcoal">Unpaid invoices</dt>
            <dd className="text-2xl font-semibold tabular-nums text-charcoal">{formatCurrency(balances.outstanding)}</dd>
            <dd className="text-xs text-charcoal/70">
              {balances.unpaidCount ? plural(balances.unpaidCount, "invoice") : "Nothing unpaid"}
              {balances.overdue > 0 ? ` · ${formatCurrency(balances.overdue)} past due` : ""}
            </dd>
          </div>
          <div className="px-5 py-4" data-figure="available-credit">
            <dt className="text-sm font-medium text-charcoal">Available family credit</dt>
            <dd className="text-2xl font-semibold tabular-nums text-charcoal">{balances.credit > 0 ? `−${formatCurrency(balances.credit)}` : formatCurrency(0)}</dd>
            <dd className="text-xs text-charcoal/70">{balances.credit > 0 ? "Paid in, not yet on an invoice" : "No credit on the account"}</dd>
          </div>
        </dl>
        <dl className="grid gap-x-6 gap-y-1 border-t border-charcoal/10 px-5 py-3 text-sm sm:grid-cols-3">
          <div className="flex justify-between gap-3 sm:block" data-figure="usual-weekly-fee">
            <dt className="text-charcoal/70">Usual weekly fee</dt>
            <dd className="font-medium tabular-nums text-charcoal">
              {fees.usualWeekly === null ? <><span aria-hidden="true">—</span><span className="sr-only">Not known yet</span></> : formatCurrency(fees.usualWeekly)}
              {fees.usualWeekly !== null && fees.estimate ? <span className="ml-1 text-xs font-normal text-charcoal/70">estimate</span> : null}
            </dd>
          </div>
          <div className="flex justify-between gap-3 sm:block" data-figure="next-expected-payment">
            <dt className="text-charcoal/70">Next expected payment</dt>
            <dd className="font-medium text-charcoal">
              {d.nextExpectedPayment ? fmtDate(d.nextExpectedPayment) : "No payment day set"}
              {d.nextExpectedPayment && prefs.expectedAmount !== null ? ` · ${formatCurrency(prefs.expectedAmount)}` : ""}
              {d.nextExpectedPayment ? <span className="ml-1 text-xs font-normal text-charcoal/70">expected, not received</span> : null}
            </dd>
          </div>
          <div className="flex justify-between gap-3 sm:block" data-figure="last-payment">
            <dt className="text-charcoal/70">Last payment</dt>
            <dd className="font-medium text-charcoal">{lastPayment ? `${formatCurrency(lastPayment.amount)} · ${fmtDate(lastPayment.date)}` : "None recorded"}</dd>
          </div>
        </dl>
      </section>

      {balances.credit > 0 && balances.unpaidCount > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border border-lilac-300 bg-lilac-50 px-5 py-4 text-sm text-charcoal sm:flex-row sm:items-center sm:justify-between" aria-label="Credit to review" data-reminder-hold>
          <div>
            <p className="font-semibold">Reminder on hold</p>
            <p className="mt-0.5">
              {balances.credit >= balances.outstanding - 0.005
                ? `The ${formatCurrency(balances.credit)} credit covers this balance, so no overdue reminder goes to this family.`
                : `They have ${formatCurrency(balances.credit)} credit against ${formatCurrency(balances.outstanding)} unpaid, so no overdue reminder goes out until the credit is reviewed.`}{" "}
              The credit stays where it is until someone puts it on an invoice.
            </p>
          </div>
          {d.creditCanApply && (
            <div className="shrink-0" data-review-credit>
              <ApplyCreditButton billPayerId={account.id} credit={balances.credit} />
            </div>
          )}
        </section>
      )}

      <nav aria-label="Family account sections" className="-mx-4 overflow-x-auto border-b border-charcoal/10 px-4 md:mx-0 md:px-0 print:hidden" data-account-tabs>
        <ul className="flex min-w-max gap-0 sm:gap-1">
          {TABS.map((t) => (
            <li key={t.key}>
              <Link
                href={`/finances/clients/${account.id}${t.key === "overview" ? "" : `?tab=${t.key}`}`}
                aria-current={tab === t.key ? "page" : undefined}
                data-account-tab={t.key}
                className={cn(
                  "-mb-px block whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal sm:px-3 sm:text-sm",
                  tab === t.key ? "border-lilac-600 text-charcoal" : "border-transparent text-charcoal/70 hover:border-charcoal/20 hover:text-charcoal"
                )}
              >
                {"short" in t ? (
                  <>
                    <span className="sm:hidden" aria-hidden="true">{t.short}</span>
                    <span className="sr-only sm:not-sr-only">{t.label}</span>
                  </>
                ) : (
                  t.label
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {tab === "overview" && (
        <>
      <Panel title="Account activity" description="The latest charges and payments. Drafts aren't charges until they're issued." headerAction={<Link href={`/finances/clients/${account.id}?tab=transactions`} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" data-view-history>View full history</Link>} bodyClassName="">
        {history.length === 0 ? (
          <EmptyState title="No charges or payments yet" description="Issued invoices and recorded payments appear here." />
        ) : (
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10" data-account-activity>
            {history.slice(0, 5).map((e) => (
              <li key={e.key} className="flex items-start justify-between gap-3 px-5 py-2.5 text-sm" data-activity-row={e.kind}>
                <span className="min-w-0">
                  <span className="block font-medium text-charcoal">
                    {e.invoiceId ? (
                      <Link href={`/finances/invoices?invoice=${e.invoiceId}`} className="hover:underline">
                        {e.title}
                      </Link>
                    ) : (
                      e.title
                    )}
                  </span>
                  <span className="block text-xs text-charcoal/70">
                    {fmtDate(e.date)}
                    {e.detail ? ` · ${e.detail}` : ""}
                  </span>
                </span>
                <span className="whitespace-nowrap text-right tabular-nums text-charcoal">
                  {e.kind === "payment" ? "−" : ""}
                  {formatCurrency(e.amount)}
                  <span className="block text-xs text-charcoal/70">{e.kind === "payment" ? "Payment" : "Charge"}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {d.upcoming.count > 0 && (
        <p className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-account-upcoming>
          <span className="font-medium">{plural(d.upcoming.count, "invoice")} approved, not issued:</span> {formatCurrency(d.upcoming.total)}. Not owed yet{d.upcoming.nextSend ? `; scheduled ${formatNzDateTime(d.upcoming.nextSend)}` : ""}.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Contact" bodyClassName="px-5 pb-5">
          <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-charcoal/70">Email</dt>
            <dd className="min-w-0 break-words text-charcoal">{account.email || <span className="text-charcoal/70">Not recorded — invoices can&apos;t be emailed</span>}</dd>
            <dt className="text-charcoal/70">Phone</dt>
            <dd className="text-charcoal">{account.phone || <span className="text-charcoal/70">Not recorded</span>}</dd>
            <dt className="text-charcoal/70">Address</dt>
            <dd className="text-charcoal">{account.address || <span className="text-charcoal/70">Not recorded</span>}</dd>
            {account.notes && (
              <>
                <dt className="text-charcoal/70">Notes</dt>
                <dd className="whitespace-pre-line text-charcoal">{account.notes}</dd>
              </>
            )}
          </dl>
        </Panel>
        <Panel
          title="Linked children"
          description={d.children.length > 0 ? linkedChildrenSummary(enrolled.length, former.length) : undefined}
          className="lg:col-span-2"
          bodyClassName="px-5 pb-5"
        >
          {d.children.length === 0 ? (
            <p className="text-sm text-charcoal/70">No children are linked to this family account.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {[...enrolled, ...former].map((c) => (
                <li key={c.id}>
                  <Link href={`/children/${c.id}`} className="inline-flex items-center gap-2 rounded-full border border-charcoal/15 px-3 py-1 text-sm text-charcoal hover:bg-lilac-50">
                    {displayName(c.full_name)}
                    {c.status !== "active" && <span className="text-xs text-charcoal/70">former</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {noFeeWeeks.length > 0 && (
        <Panel title="Weeks with no fees" count={noFeeWeeks.length} description="Nothing was charged. These aren't invoices and don't change the balance." bodyClassName="px-5 pb-5">
          <ul className="flex flex-col divide-y divide-charcoal/10 text-sm text-charcoal" data-family-no-fee-weeks>
            {noFeeWeeks.map((w) => (
              <li key={w.week} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2" data-family-no-fee-week={w.week}>
                <span>
                  <span className="font-medium">{fmtWeek(w.week)}</span> · {w.reason} · {w.whole ? "No fees charged this week" : "No charge"}
                  <span className="block text-xs text-charcoal/70">{w.lines.map((l) => l.childName).join(", ")}</span>
                </span>
                <span className="flex items-baseline gap-4">
                  <span className="tabular-nums">{formatCurrency(0)}</span>
                  <Link href={`/finances/clients/${account.id}/no-fee-week?week=${w.week}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                    View summary
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

        </>
      )}

      {tab === "transactions" && (
        <>
      <Panel title="Transaction history" description="Every charge and payment with the running balance, newest first. Drafts aren't charges until they're sent." bodyClassName="">
        {history.length === 0 ? (
          <EmptyState title="No charges or payments yet" description="Sent invoices and recorded payments appear here." />
        ) : (
          <div className="overflow-x-auto border-t border-charcoal/10" data-history>
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                  <th scope="col" className="px-5 py-2.5">Date</th>
                  <th scope="col" className="px-3 py-2.5">Details</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Charges</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Payments</th>
                  <th scope="col" className="px-3 py-2.5 pr-5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {history.map((e) => (
                  <tr key={e.key} data-history-row={e.kind}>
                    <td className="whitespace-nowrap px-5 py-2.5 align-top">{fmtDate(e.date)}</td>
                    <td className="px-3 py-2.5">
                      {e.invoiceId ? (
                        <Link href={`/finances/invoices?invoice=${e.invoiceId}`} className="font-medium text-charcoal hover:underline">
                          {e.title}
                        </Link>
                      ) : (
                        <span className="font-medium text-charcoal">{e.title}</span>
                      )}
                      {e.detail && <span className="block text-xs text-charcoal/70">{e.detail}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right align-top tabular-nums">{e.kind === "charge" ? formatCurrency(e.amount) : ""}</td>
                    <td className="px-3 py-2.5 text-right align-top tabular-nums">{e.kind === "payment" ? formatCurrency(e.amount) : ""}</td>
                    <td className="px-3 py-2.5 pr-5 text-right align-top font-medium tabular-nums">{e.balance < 0 ? `${formatCurrency(-e.balance)} credit` : formatCurrency(e.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Invoices" count={d.invoices.length} action={{ label: "Open in Invoices", href: "/finances/invoices" }} bodyClassName="">
          {d.invoices.length === 0 ? (
            <EmptyState title="No invoices" description="Draft one from Fees." />
          ) : (
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
              {d.invoices.map((inv) => {
                const st = invoiceState(inv, today);
                const bal = invoiceBalance(inv);
                return (
                  <li key={inv.id}>
                    <Link href={`/finances/invoices?invoice=${inv.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-lilac-50">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-charcoal">{inv.invoice_number}</span>
                        <span className="block text-xs text-charcoal/70">
                          Week of {fmtWeek(inv.week_start_date)} · due {fmtDate(inv.due_date)}
                        </span>
                        {invoicePaymentLines(inv).map((l) => (
                          <span key={l} className="block text-xs text-charcoal/70" data-invoice-paid-line>
                            Paid {l}
                          </span>
                        ))}
                      </span>
                      <span className="text-right">
                        <span className="block text-sm tabular-nums text-charcoal">{formatCurrency(inv.total_due)}</span>
                        <span className="block text-xs text-charcoal/70">{bal === null ? (inv.status === "draft" ? "Not owed until issued" : "Not owed") : `Balance ${formatCurrency(bal)}`}</span>
                      </span>
                      {/* Not sent yet: say where it is (draft, approved, scheduled, failed) — none of these are owed. */}
                      <StatusPill tone={INVOICE_STATE_TONE[st]}>{inv.status === "draft" ? DELIVERY_LABEL[deliveryState(inv)] : INVOICE_STATE_LABEL[st]}</StatusPill>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title="Payments" count={paymentsMade.length} description="Each payment, and the invoices it paid" bodyClassName="">
          {paymentsMade.length === 0 ? (
            <EmptyState title="No payments recorded" description="Payments appear here once they're approved in Match payments or paid by card." />
          ) : (
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10" data-payments>
              {paymentsMade.map((p) => (
                <li key={p.key} className="flex items-start justify-between gap-3 px-5 py-3">
                  <span>
                    <span className="block text-sm font-medium text-charcoal">
                      {fmtDate(p.date)} · {p.title}
                    </span>
                    <span className="block text-xs text-charcoal/70">{p.detail}</span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums">{formatCurrency(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <StatementHistory sends={d.statements} />

      {fbStatements && fbStatements.length > 0 && (
        <Panel title="FamilyBoost statements" description="Every quarterly statement approved for this family, including corrected versions" count={fbStatements.length}>
          <ul className="divide-y divide-charcoal/10" data-family-fb>
            {[...fbStatements].reverse().map((st) => (
              <li key={st.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5" data-family-fb-row={st.number}>
                <span className="text-sm text-charcoal">
                  <span className="font-medium">{st.number}</span> · {quarterByKey(st.quarterKey)?.label ?? st.quarterKey}
                  <span className="block text-xs text-charcoal/70">
                    {st.status === "superseded" ? "Replaced by a corrected statement" : st.status === "sent" ? `Sent ${st.sentAt ? formatNzDateTime(st.sentAt) : ""}${st.sentToEmail ? ` to ${st.sentToEmail}` : ""}` : st.lastSendError ? `Approved · not delivered: ${st.lastSendError}` : st.scheduledFor ? `Approved · scheduled for ${formatNzDateTime(st.scheduledFor)}` : "Approved, not sent yet"}
                    {st.snapshot.replacesNumber ? ` · replaces ${st.snapshot.replacesNumber}` : ""}
                  </span>
                </span>
                <span className="flex items-baseline gap-3 text-sm">
                  <span className="font-semibold tabular-nums">{formatCurrency(st.net)}</span>
                  <a className="font-medium text-lilac-700 hover:underline" target="_blank" rel="noreferrer" href={`/finances/familyboost/statement?quarter=${encodeURIComponent(st.quarterKey)}&family=${encodeURIComponent(account.id)}&statement=${st.id}`}>
                    PDF
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
        </>
      )}

      {tab === "agreements" && (
        <>
      <Panel title="Fee agreements" description="Each child's agreement as it stands for a usual week. Agreements live on the child, and are changed there." bodyClassName="">
        {!fees.ok ? (
          <p role="alert" className="border-t border-charcoal/10 px-5 py-4 text-sm text-charcoal">The fee agreements couldn&apos;t be loaded. Refresh the page.</p>
        ) : fees.children.length === 0 ? (
          <EmptyState title="No enrolled children" description="This family has no current children with fees." />
        ) : (
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10" data-family-agreements>
            {fees.children.map((c) => (
              <li key={c.childId} className="flex flex-col gap-2 px-5 py-3 text-sm text-charcoal sm:flex-row sm:items-start sm:justify-between" data-agreement-child={c.childName}>
                <div className="min-w-0">
                  <p className="font-semibold">{displayName(c.childName)}</p>
                  {c.status === "needs_checking" ? (
                    <p className="text-charcoal">Can&apos;t be worked out yet. {c.problems.join(" ")}</p>
                  ) : (
                    <ul className="mt-0.5 space-y-0.5 text-charcoal/80">
                      <li>{c.basis === "fixed" ? `Fixed weekly fee of ${formatCurrency(c.feeTotal ?? 0)}` : `Hourly at ${formatCurrency(c.hourlyRate)} · ${c.bookedHours} booked hours a week`}</li>
                      {c.basis === "hourly" && <li>20 Hours ECE: {c.ece === "confirmed" ? `${c.eceHours} signed hours a week` : c.ece === "not_using" ? "not used here" : c.ece === "suggested" ? `${c.eceHours} hours suggested, not checked against the signed form` : "doesn't apply yet"}</li>}
                      {c.siblingDiscount > 0 && <li>Sibling discount: −{formatCurrency(c.siblingDiscount)}</li>}
                      {c.otherDiscounts > 0 && <li>Agreed discount: −{formatCurrency(c.otherDiscounts)}</li>}
                      {c.winzOnFile > 0 && <li>WINZ subsidy on file: {formatCurrency(c.winzOnFile)} a week</li>}
                    </ul>
                  )}
                  <p className="mt-1">
                    <Link href={`/children/${c.childId}?tab=invoices#fee-settings`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                      Open {displayName(c.childName).split(" ")[0]}&apos;s fee agreement
                    </Link>
                  </p>
                </div>
                <p className="whitespace-nowrap text-left sm:text-right">
                  <span className="block text-base font-semibold tabular-nums">{c.usual === null ? "—" : formatCurrency(c.usual)}</span>
                  <span className="block text-xs text-charcoal/70">{c.usual === null ? "On hold" : c.status === "estimate" ? "Estimate · usual week" : "Family share · usual week"}</span>
                </p>
              </li>
            ))}
            <li className="flex items-baseline justify-between gap-3 bg-canvas/60 px-5 py-3 text-sm font-semibold text-charcoal" data-agreement-total>
              <span>Usual weekly fee</span>
              <span className="tabular-nums">{fees.usualWeekly === null ? "—" : formatCurrency(fees.usualWeekly)}</span>
            </li>
          </ul>
        )}
      </Panel>
      <p className="text-xs text-charcoal/70">A one-off change for a single week (an absence, a no-fee week, a pause) is made from Weekly fees and never changes an agreement or a booking.</p>
        </>
      )}

      {tab === "billing" && (
        <>
      <Panel title="Billing & payment settings" description="How this family pays, their bank reference, and which emails they get" bodyClassName="px-5 pb-5">
        <FamilyBillingSettings
          billPayerId={account.id}
          ready={d.billing.ready}
          saved={d.billing.prefs !== null}
          prefs={prefs}
          reference={d.reference}
          childOptions={[...enrolled, ...former].map((c) => ({ id: c.id, name: displayName(c.full_name), current: c.status === "active" }))}
        />
      </Panel>

        </>
      )}
    </FinancePage>
  );
}
