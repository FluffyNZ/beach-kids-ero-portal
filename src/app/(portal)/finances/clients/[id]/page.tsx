import Link from "next/link";
import { getFamilyNoFeeWeeks } from "@/lib/data/holiday-fees";
import { notFound } from "next/navigation";
import { FinancePage, FigureStrip } from "@/components/finances/finance-page";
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
import { DEFAULT_PREFERENCES, describeExpectedPayment } from "@/lib/billing/preferences";
import { invoicePaymentLines } from "@/lib/finance-history";
import { DELIVERY_LABEL, deliveryState } from "@/lib/invoices/workflow";
import { ApplyCreditButton } from "@/components/finances/apply-credit-button";
import { formatNzDateTime } from "@/lib/nz-time";
import { loadStoredStatements } from "@/lib/data/familyboost";
import { quarterByKey } from "@/lib/familyboost/quarters";
import { welcomeStatusFor } from "@/lib/data/onboarding";
import { WELCOME_STATUS_LABEL } from "@/lib/onboarding/welcome";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Family account" };

export const dynamic = "force-dynamic";

export default async function FamilyAccountPage({ params }: { params: { id: string } }) {
  const [d, fbStatements] = await Promise.all([getFamilyAccountDetail(params.id), loadStoredStatements(createClient(), null, params.id)]);
  if (!d) notFound();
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
          <Link href={`/finances/statements?family=${account.id}`} className="btn-primary">
            Prepare statement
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

      <FigureStrip
        figures={[
          {
            // The same balance as Statements and the account summary on invoices: unpaid invoices less any credit held.
            label: balances.net < 0 ? "In credit" : "Account balance",
            value: formatCurrency(Math.abs(balances.net)),
            scope: `As of ${fmtDate(today)}`,
            detail: balances.unpaidCount ? `${plural(balances.unpaidCount, "unpaid invoice")} (${formatCurrency(balances.outstanding)})` : "Nothing outstanding",
          },
          { label: "Overdue", value: formatCurrency(balances.overdue), scope: balances.overdueCount ? `${plural(balances.overdueCount, "invoice")} past due · part of the balance` : "Nothing past due", emphasis: balances.overdue > 0 ? "action" : undefined },
          {
            label: "Upcoming",
            value: formatCurrency(d.upcoming.total),
            scope: d.upcoming.count ? `${plural(d.upcoming.count, "invoice")} approved, not sent · not owed yet` : "Nothing approved to send",
            detail: d.upcoming.nextSend ? `Scheduled ${formatNzDateTime(d.upcoming.nextSend)}` : undefined,
          },
          {
            label: "Credit held",
            value: formatCurrency(balances.credit),
            scope: balances.credit > 0 ? "Goes on their unpaid invoices when the next one is issued" : "No credit on the account",
          },
        ]}
      />
      <FigureStrip
        figures={[
          {
            label: "Weekly fees",
            value: d.latestInvoice ? formatCurrency(d.latestInvoice.total) : "—",
            scope: d.latestInvoice ? `Latest invoice ${d.latestInvoice.number} · week of ${fmtWeek(d.latestInvoice.weekStart)}` : "No invoices issued yet",
          },
          {
            label: "Expected payment",
            value: prefs.expectedAmount !== null ? formatCurrency(prefs.expectedAmount) : "Not set",
            scope: prefs.expectedAmount !== null ? describeExpectedPayment(prefs) : "Set it in Billing & payment settings",
          },
          {
            label: "Next expected payment",
            value: d.nextExpectedPayment ? fmtDate(d.nextExpectedPayment) : "—",
            scope: d.nextExpectedPayment ? "From their payment settings · never assumed paid" : "No payment day set",
          },
          {
            label: "Last payment",
            value: lastPayment ? formatCurrency(lastPayment.amount) : "None recorded",
            scope: lastPayment ? fmtDate(lastPayment.date) : "No payments recorded in Earlydesk",
          },
        ]}
      />
      {balances.credit > 0 && balances.unpaidCount > 0 && d.creditCanApply && <ApplyCreditButton billPayerId={account.id} credit={balances.credit} />}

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
                        <span className="block text-xs text-charcoal/70">{bal === null ? (inv.status === "draft" ? "Not owed until sent" : "Not owed") : `Balance ${formatCurrency(bal)}`}</span>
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
    </FinancePage>
  );
}
