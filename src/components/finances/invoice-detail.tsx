"use client";

import { useEffect, useRef, useState } from "react";
import { waivedView } from "@/lib/fees/pause";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { markInvoicePaid, voidInvoice } from "@/lib/actions/invoices";
import { undoInvoiceWriteOff, writeOffInvoiceBalance } from "@/lib/actions/invoice-write-off";
import { newRequestKey } from "@/components/finances/holiday-fees";
import {
  approveInvoices,
  approveAndScheduleInvoices,
  cancelInvoiceSchedules,
  returnInvoicesToDraft,
  scheduleInvoices,
  sendInvoiceTest,
  sendInvoicesNow,
  issueInvoicesWithoutEmail,
  updateDraftInvoice,
  type BulkInvoiceResult,
} from "@/lib/actions/invoice-workflow";
import { DeliveryStatus, ScheduleFields, defaultScheduleTime } from "@/components/finances/invoice-workflow-ui";
import {
  cannotApprove,
  cannotEdit,
  cannotReturnToDraft,
  cannotSchedule,
  cannotIssue,
  cannotSend,
  cannotUnschedule,
  deliveryState,
  editedLine, lineWinzOnFile,
  isScheduleLate,
  WRITE_OFF_MAX,
} from "@/lib/invoices/workflow";
import { formatNzDateTime } from "@/lib/nz-time";
import { RecalculateDraftButton } from "@/components/finances/recalculate-draft-button";
import { formatCurrency, cn } from "@/lib/utils";
import {
  INVOICE_STATE_LABEL,
  INVOICE_STATE_TONE,
  fmtDate,
  fmtDateTime,
  fmtWeek,
  invoiceBalance,
  invoiceState,
  nzDateOf,
  paymentMethodLabel,
  sentAsTest,
} from "@/lib/finance-format";
import type { Invoice } from "@/lib/types";


type Confirm = null | "send" | "issue" | "pay" | "void" | "unpay" | "schedule" | "approveSchedule" | "writeOff" | "undoWriteOff";
type Result = { kind: "success" | "error"; message: string } | null;

function HistoryItem({ when, title, detail }: { when: string; title: string; detail?: string }) {
  return (
    <li className="relative pl-5">
      <span aria-hidden="true" className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-lilac-600" />
      <p className="text-sm font-medium text-charcoal">{title}</p>
      <p className="text-xs text-charcoal/70">
        {when}
        {detail ? ` · ${detail}` : ""}
      </p>
    </li>
  );
}

/** The body of an open invoice: breakdown, payment history and status. */
export function InvoiceDetailBody({
  invoice,
  today,
  result,
  now = new Date(),
  workflowReady = true,
  testAddresses = [],
  onResult,
}: {
  invoice: Invoice;
  today: string;
  result: Result;
  now?: Date;
  workflowReady?: boolean;
  testAddresses?: string[];
  onResult?: (r: Result) => void;
}) {
  const state = invoiceState(invoice, today);
  const balance = invoiceBalance(invoice);
  const delivery = deliveryState(invoice, now);
  const issued = invoice.status === "sent" || invoice.status === "paid";
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    setEditing(false);
    setTesting(false);
  }, [invoice.id]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-charcoal/70">Delivery</span>
          <DeliveryStatus invoice={invoice} now={now} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-charcoal/70">Payment</span>
          {issued ? (
            <StatusPill tone={INVOICE_STATE_TONE[state]}>{INVOICE_STATE_LABEL[state]}</StatusPill>
          ) : (
            <span className="py-1 text-xs text-charcoal/70">{invoice.status === "void" ? "Void" : "Not owed until sent"}</span>
          )}
        </div>
        {sentAsTest(invoice) && invoice.status === "sent" && <StatusPill tone="attention">Sent as a test</StatusPill>}
      </div>

      {delivery === "failed" && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-delivery-failed>
          <p className="font-semibold">Not delivered — the email service didn&apos;t accept it</p>
          <p className="mt-0.5 break-words">{invoice.last_send_error}</p>
          <p className="mt-0.5 text-charcoal/80">The family hasn&apos;t been sent this invoice and doesn&apos;t owe it yet. Fix the cause (often the email address), then Retry or schedule it again.</p>
        </div>
      )}
      {isScheduleLate(invoice, now) && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-schedule-late>
          <p className="font-semibold">Scheduled for {invoice.scheduled_for ? formatNzDateTime(invoice.scheduled_for) : "earlier"} but not sent yet</p>
          <p className="mt-0.5">The Supabase scheduler (0099) may not be set up. Use Send now, or check the scheduler.</p>
        </div>
      )}
      {delivery === "scheduled" && !isScheduleLate(invoice, now) && invoice.scheduled_for && (
        <p className="rounded-xl bg-lilac-50 px-3 py-2 text-sm text-charcoal" data-scheduled-note>
          Will be emailed to {invoice.bill_payer_email} on {formatNzDateTime(invoice.scheduled_for)} (NZ time), even if nobody is logged in.
        </p>
      )}
      {delivery === "draft" && workflowReady && invoice.status === "draft" && !invoice.hold_reason && (
        <p className="rounded-xl bg-canvas px-3 py-2 text-sm text-charcoal/80">Check the invoice, then approve it. Only approved invoices can be sent or scheduled.</p>
      )}

      {invoice.status === "draft" && invoice.hold_reason && (
        <div role="alert" className="rounded-xl border border-status-attention/50 bg-status-attentionBg px-3 py-2 text-sm text-charcoal" data-invoice-hold>
          <p className="font-semibold">Flagged — can&apos;t be sent yet</p>
          <p className="mt-0.5">{invoice.hold_reason}</p>
          {/estimate/.test(invoice.hold_reason) && (
            <p className="mt-0.5 text-charcoal/80">The amount uses suggested 20 Hours ECE. Confirm it on the child&apos;s Invoices tab — this draft then recalculates by itself.</p>
          )}
          <p className="mt-0.5 text-charcoal/80">These children aren&apos;t on the invoice yet. Check their fee, then recalculate this draft.</p>
        </div>
      )}

      {result && (
        <p
          role={result.kind === "error" ? "alert" : "status"}
          className={cn(
            "rounded-xl px-3 py-2 text-sm text-charcoal",
            result.kind === "error" ? "border border-status-action/40 bg-status-actionBg" : "bg-status-readyBg"
          )}
        >
          {result.message}
        </p>
      )}

      <dl className="grid grid-cols-[8.5rem_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-charcoal/70">Family account</dt>
        <dd>
          <Link href={`/finances/clients/${invoice.bill_payer_id}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            {invoice.bill_payer_name}
          </Link>
          <span className="block text-xs text-charcoal/70">{invoice.bill_payer_email ?? "No email on file"}</span>
        </dd>
        <dt className="text-charcoal/70">Billing week</dt>
        <dd className="text-charcoal">{fmtWeek(invoice.week_start_date)}</dd>
        <dt className="text-charcoal/70">Issue date</dt>
        <dd className="text-charcoal">{fmtDate(invoice.issued_date)}</dd>
        <dt className="text-charcoal/70">Due date</dt>
        <dd className="text-charcoal">{fmtDate(invoice.due_date)}</dd>
      </dl>

      {invoice.status !== "void" && (
        <div className="flex flex-wrap gap-2">
          <a href={`/finances/invoices/${invoice.id}/email-preview`} target="_blank" rel="noreferrer" className="btn-secondary px-3 py-1.5" data-preview-email>
            Preview email
          </a>
          <a href={`/finances/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer" className="btn-secondary px-3 py-1.5" data-preview-pdf>
            Preview PDF
          </a>
          <button type="button" className="btn-secondary px-3 py-1.5" data-open-test aria-expanded={testing} onClick={() => setTesting((v) => !v)}>
            Send test…
          </button>
          {!cannotEdit(invoice, now) && !editing && (
            <button type="button" className="btn-secondary px-3 py-1.5" data-edit-draft onClick={() => setEditing(true)}>
              Edit draft
            </button>
          )}
        </div>
      )}

      {testing && (
        <div className="rounded-xl border border-charcoal/10 p-3">
          <TestSend invoice={invoice} addresses={testAddresses} onResult={onResult ?? (() => undefined)} />
        </div>
      )}

      {editing && <DraftEditor invoice={invoice} onClose={() => setEditing(false)} onResult={onResult ?? (() => undefined)} />}

      {invoice.notes && invoice.status !== "void" && !editing && (
        <div className="rounded-xl border border-charcoal/10 px-3 py-2 text-sm">
          <p className="text-xs font-medium text-charcoal/70">Note on the invoice</p>
          <p className="whitespace-pre-line text-charcoal">{invoice.notes}</p>
        </div>
      )}

      <section aria-labelledby="inv-breakdown">
        <h3 id="inv-breakdown" className="mb-2 text-sm font-semibold text-charcoal">
          Breakdown
        </h3>
        <div className="overflow-x-auto rounded-xl border border-charcoal/10">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="px-3 py-2">Child</th>
                <th scope="col" className="px-3 py-2 text-right">Fee</th>
                <th scope="col" className="px-3 py-2 text-right">WINZ</th>
                <th scope="col" className="px-3 py-2 text-right">Family pays</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              {invoice.line_items.map((li) => (
                <tr key={li.id}>
                  <th scope="row" className="px-3 py-2 text-left font-medium text-charcoal">
                    {li.child_name}
                    <span className="block text-xs font-normal text-charcoal/70">
                      {li.room_name ?? "No room"}
                      {li.is_estimated && !waivedView(li) ? " · booked hours" : ""}
                    </span>
                    {waivedView(li) && (
                      <span className="block text-xs font-medium text-lilac-700" data-line-waived={li.child_name}>
                        {waivedView(li)!.text}
                        {waivedView(li)!.usual > 0 ? ` · usual fee ${formatCurrency(waivedView(li)!.usual)} waived` : ""}
                      </span>
                    )}
                  </th>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatCurrency(li.fee_total)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{li.winz_payment > 0 ? `−${formatCurrency(li.winz_payment)}` : "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">{formatCurrency(li.parent_pays)}</td>
                </tr>
              ))}
              {invoice.line_items.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-3 text-charcoal/70">
                    No line items on this invoice.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="border-t border-charcoal/20">
              <tr>
                <th scope="row" colSpan={3} className="px-3 py-2 text-left font-semibold">
                  Amount
                </th>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(invoice.total_due)}</td>
              </tr>
              <tr>
                <th scope="row" colSpan={3} className="px-3 py-2 text-left font-semibold">
                  Balance
                </th>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {balance === null ? (invoice.status === "void" ? "Void" : "Not yet owed") : formatCurrency(balance)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section aria-labelledby="inv-history">
        <h3 id="inv-history" className="mb-2 text-sm font-semibold text-charcoal">
          History
        </h3>
        <ol className="flex flex-col gap-3 border-l border-charcoal/10 pl-0">
          <HistoryItem when={fmtDateTime(invoice.created_at)} title="Drafted" />
          {invoice.approved_at && <HistoryItem when={fmtDateTime(invoice.approved_at)} title={invoice.posted_automatically_at ? "Approved and posted automatically" : "Approved"} detail={invoice.posted_automatically_at ? "Automatic payment family: fees unchanged from their last invoice" : undefined} />}
          {invoice.scheduled_for && invoice.status === "draft" && <HistoryItem when={formatNzDateTime(invoice.scheduled_for)} title="Scheduled to send" />}
          {invoice.last_send_error && invoice.last_send_attempt_at && (
            <HistoryItem when={fmtDateTime(invoice.last_send_attempt_at)} title="Delivery failed" detail={`attempt ${Math.max(1, invoice.send_attempts ?? 1)}`} />
          )}
          {invoice.sent_at && (
            <HistoryItem
              when={fmtDateTime(invoice.sent_at)}
              title={sentAsTest(invoice) ? "Sent as a test" : invoice.sent_to_email ? "Emailed to family" : "Issued without emailing"}
              detail={invoice.sent_to_email ?? (invoice.transition_run_id ? "Created at the Earlydesk start (Starting balances)" : invoice.bill_payer_emails_off ? "Invoice emails are off for this family" : undefined)}
            />
          )}
          {(invoice.allocations ?? []).map((a) => (
            <HistoryItem key={a.id} when={fmtDate(a.date)} title={`Payment of ${formatCurrency(a.amount)}`} detail={a.method === "card" ? "Card payment through Stripe (confirmed by Stripe)" : "Bank payment matched in Fees → Match payments"} />
          ))}
          {invoice.status === "paid" && invoice.total_due - (invoice.paid_amount ?? 0) > 0.004 && (
            <HistoryItem
              when={invoice.paid_at ? fmtDate(nzDateOf(invoice.paid_at)) : "Date not recorded"}
              title={`Payment of ${formatCurrency(Math.round((invoice.total_due - (invoice.paid_amount ?? 0)) * 100) / 100)}`}
              detail={paymentMethodLabel(invoice)}
            />
          )}
          {invoice.status === "void" && <HistoryItem when="Date not recorded" title="Voided" detail={invoice.notes ?? undefined} />}
        </ol>
        {invoice.status === "sent" && !(invoice.allocations ?? []).length && <p className="mt-3 text-sm text-charcoal/70">No payment recorded yet.</p>}
        {invoice.status === "sent" && (invoice.allocations ?? []).length > 0 && (
          <p className="mt-3 text-sm text-charcoal/70">Part paid — {formatCurrency(balance ?? 0)} still owed.</p>
        )}
      </section>
    </div>
  );
}

/** Edit a draft: due date, a note shown to the family, and each child's fee. */
function DraftEditor({ invoice, onClose, onResult }: { invoice: Invoice; onClose: () => void; onResult: (r: Result) => void }) {
  const router = useRouter();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState(invoice.due_date ?? "");
  const [notes, setNotes] = useState(invoice.notes ?? "");
  const [fees, setFees] = useState<Record<string, string>>(() => Object.fromEntries(invoice.line_items.map((l) => [l.id, l.fee_total.toFixed(2)])));
  const preview = invoice.line_items.reduce((s, l) => s + editedLine(Number(fees[l.id] || 0), lineWinzOnFile(l)).parent_pays, 0);

  async function save() {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const r = await updateDraftInvoice({ id: invoice.id, dueDate, notes, lines: invoice.line_items.map((l) => ({ id: l.id, fee: Number(fees[l.id]) })) });
      if (!r.success) setError(r.error);
      else {
        onResult({ kind: "success", message: r.reapprove ? `Saved. ${invoice.invoice_number} changed after it was approved, so it's a draft again — approve it before sending.` : `Saved ${invoice.invoice_number}.` });
        onClose();
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save — nothing was changed.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-lilac-200 bg-lilac-50 p-3" data-draft-editor>
      <p className="text-sm font-semibold text-charcoal">Edit draft</p>
      {invoice.approved_at && <p className="text-xs text-charcoal/80">This invoice is approved{invoice.scheduled_for ? " and scheduled" : ""}. Saving a change makes it a draft again, to approve before it&apos;s sent.</p>}
      <div className="flex flex-col gap-1">
        <label htmlFor="edit-due" className="text-sm font-medium text-charcoal">
          Due date
        </label>
        <input id="edit-due" type="date" className="input w-auto py-1.5" value={dueDate} min={invoice.issued_date} onChange={(e) => setDueDate(e.target.value)} />
      </div>
      {invoice.line_items.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-charcoal">Fee for each child (before WINZ)</legend>
          {invoice.line_items.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
              <label htmlFor={`fee-${l.id}`} className="min-w-[9rem] text-charcoal">
                {l.child_name}
              </label>
              <input
                id={`fee-${l.id}`}
                data-edit-fee={l.child_name}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                className="input w-28 py-1.5 text-right tabular-nums"
                value={fees[l.id]}
                onChange={(e) => setFees({ ...fees, [l.id]: e.target.value })}
              />
              {lineWinzOnFile(l) > 0 && (
                <span className="text-xs text-charcoal/70" data-edit-winz={l.child_name}>
                  − {formatCurrency(editedLine(Number(fees[l.id] || 0), lineWinzOnFile(l)).winz_payment)} WINZ applied
                  {editedLine(Number(fees[l.id] || 0), lineWinzOnFile(l)).winz_payment < lineWinzOnFile(l) - 0.004 ? ` (${formatCurrency(lineWinzOnFile(l))} on file; never more than the fee)` : ""}
                </span>
              )}
            </div>
          ))}
          <p className="text-xs text-charcoal/70">
            Family pays {formatCurrency(Math.round(preview * 100) / 100)} (was {formatCurrency(invoice.total_due)}).
          </p>
        </fieldset>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor="edit-notes" className="text-sm font-medium text-charcoal">
          Note to the family <span className="font-normal text-charcoal/70">(optional — shown on the email and PDF)</span>
        </label>
        <textarea id="edit-notes" rows={3} maxLength={600} className="input py-1.5" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-status-action">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="button" className="btn-primary" data-save-draft onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save draft"}
        </button>
      </div>
    </div>
  );
}

/** Send exactly what the family would get (email + PDF) to an authorised test address. Changes nothing. */
function TestSend({ invoice, addresses, onResult }: { invoice: Invoice; addresses: string[]; onResult: (r: Result) => void }) {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [to, setTo] = useState(addresses[0] ?? "");
  useEffect(() => setTo(addresses[0] ?? ""), [addresses]);

  async function send() {
    if (busy.current || !to) return;
    busy.current = true;
    setSaving(true);
    onResult(null);
    try {
      const r = await sendInvoiceTest(invoice.id, to);
      onResult(
        r.success
          ? { kind: "success", message: `Test sent to ${r.to}: the same email and PDF ${invoice.bill_payer_name} would get (subject starts “[Test]”). Nothing about ${invoice.invoice_number} changed.` }
          : { kind: "error", message: r.error }
      );
    } catch (err) {
      onResult({ kind: "error", message: err instanceof Error ? err.message : "The test wasn't sent." });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (!addresses.length) return <p className="text-sm text-charcoal/70">No authorised test address — add your email to your Earlydesk account.</p>;
  return (
    <div className="flex flex-col gap-2" data-test-send>
      <label htmlFor="test-email" className="text-sm font-medium text-charcoal">
        Send a test to
      </label>
      <div className="flex gap-2">
        <select id="test-email" className="input py-1.5" value={to} onChange={(e) => setTo(e.target.value)}>
          {addresses.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <button type="button" className="btn-secondary shrink-0 px-3 py-1.5" data-send-test onClick={send} disabled={saving}>
          {saving ? "Sending…" : "Send test"}
        </button>
      </div>
      <p className="text-xs text-charcoal/70">The exact email and PDF the family would get, sent only to this address. The invoice, the family&apos;s balance and statements don&apos;t change.</p>
    </div>
  );
}

function summarise(r: BulkInvoiceResult, success: string): Result {
  if (r.done.length || r.queued?.length) return { kind: r.failed.length ? "error" : "success", message: r.done[0]?.reason ? `${success} ${r.done[0].reason}` : success };
  const why = r.failed[0]?.reason ?? r.skipped[0]?.reason ?? r.message;
  return { kind: "error", message: why };
}

/** Actions for an open invoice, by where it is in the workflow. Sending
 * asks for confirmation first; every action runs once (repeat clicks are
 * ignored while saving) and reports what happened. */
export function InvoiceActions({
  invoice,
  today,
  now = new Date(),
  workflowReady = true,
  onResult,
}: {
  invoice: Invoice;
  today: string;
  now?: Date;
  workflowReady?: boolean;
  onResult: (r: Result) => void;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [more, setMore] = useState(false);
  const [when, setWhen] = useState(() => defaultScheduleTime(now));
  const [offReason, setOffReason] = useState("Small balance, not collected");
  const offKey = useRef(newRequestKey());
  const delivery = deliveryState(invoice, now);

  useEffect(() => {
    setConfirm(null);
    setMore(false);
  }, [invoice.id, invoice.status, delivery]);

  async function run(action: () => Promise<Result>) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    onResult(null);
    try {
      const r = await action();
      onResult(r);
      if (r?.kind === "success") setConfirm(null);
      router.refresh();
    } catch (err) {
      onResult({ kind: "error", message: err instanceof Error ? err.message : "Something went wrong — nothing was changed." });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  const plain = (fn: () => Promise<void>, message: string) => run(async () => (await fn(), { kind: "success", message }));
  const n = invoice.invoice_number;
  const amount = formatCurrency(invoiceBalance(invoice) ?? invoice.total_due);

  if (confirm) {
    const copy: Record<Exclude<Confirm, null>, { text: string; button: string; danger?: boolean; go: () => void; schedule?: boolean; reason?: boolean }> = {
      send: {
        text: `Email ${n} (${formatCurrency(invoice.total_due)}) to ${invoice.bill_payer_email} now? It's sent once, and then counts as owed.`,
        button: delivery === "failed" ? "Retry now" : "Send now",
        go: () => run(async () => summarise(await sendInvoicesNow([invoice.id]), `${n} was emailed to ${invoice.bill_payer_email}.`)),
      },
      issue: {
        text: `Issue ${n} (${formatCurrency(invoice.total_due)}) without emailing it? It counts as owed from now and shows on ${invoice.bill_payer_name}'s account and statements. Nothing is sent to the family.`,
        button: "Issue without emailing",
        go: () => run(async () => summarise(await issueInvoicesWithoutEmail([invoice.id]), `${n} was issued without an email.`)),
      },
      schedule: {
        text: `Email ${n} to ${invoice.bill_payer_email} at:`,
        button: delivery === "scheduled" ? "Reschedule" : "Schedule",
        schedule: true,
        go: () => run(async () => summarise(await scheduleInvoices([invoice.id], when.date, when.time), `${n} is scheduled.`)),
      },
      approveSchedule: {
        text: `Approve ${n} and email it to ${invoice.bill_payer_email} at:`,
        button: "Approve & schedule",
        schedule: true,
        go: () => run(async () => summarise(await approveAndScheduleInvoices([invoice.id], when.date, when.time), `${n} is approved and scheduled.`)),
      },
      pay: {
        text: `Record a payment of ${amount} for ${n}, dated today (${fmtDate(today)})? The invoice will be marked paid. To match a bank payment instead, use Fees → Match payments.`,
        button: "Record payment",
        go: () => plain(() => markInvoicePaid(invoice.id, true), `Payment of ${amount} recorded for ${n}.`),
      },
      void: {
        text: `Void ${n}? It stays in the invoice history but no longer counts as owed${invoice.scheduled_for && invoice.status === "draft" ? ", it won't be sent" : ""}, and the family's week can be invoiced again. This can't be undone.`,
        button: "Void invoice",
        danger: true,
        go: () => plain(() => voidInvoice(invoice.id), `${n} was voided.`),
      },
      writeOff: {
        text: `Write off the ${amount} left on ${n}? The invoice will read Paid and nobody is chased for it. It's recorded as written off, not as money received. The invoice and the payments on it stay as they are, and you can undo this.`,
        button: `Write off ${amount}`,
        reason: true,
        go: () =>
          run(async () => {
            const r = await writeOffInvoiceBalance({ invoiceId: invoice.id, expected: invoiceBalance(invoice) ?? 0, reason: offReason, requestKey: offKey.current });
            if (r.ok) offKey.current = newRequestKey();
            return r.ok ? { kind: "success", message: `${formatCurrency(r.amount)} written off on ${n}. It now reads Paid.` } : { kind: "error", message: r.error };
          }),
      },
      undoWriteOff: {
        text: `Undo the write-off on ${n}? ${formatCurrency(invoice.write_off?.amount ?? 0)} will count as owed again. The write-off stays in the history, marked as undone.`,
        button: "Undo write-off",
        danger: true,
        go: () =>
          run(async () => {
            const r = await undoInvoiceWriteOff(invoice.write_off?.id ?? "");
            return r.ok ? { kind: "success", message: `The write-off was undone. ${n} is owed again.` } : { kind: "error", message: r.error };
          }),
      },
      unpay: {
        text: `Remove the recorded payment from ${n}? It will count as owed again${invoice.xero_transaction_id ? " and its Xero match will be cleared" : ""}.`,
        button: "Remove payment",
        danger: true,
        go: () => plain(() => markInvoicePaid(invoice.id, false), `The payment was removed — ${n} is unpaid again.`),
      },
    };
    const c = copy[confirm];
    return (
      <div className="flex flex-col gap-3" role="group" aria-label="Confirm action" data-confirm={confirm}>
        <p className="text-sm text-charcoal">{c.text}</p>
        {c.schedule && <ScheduleFields date={when.date} time={when.time} onChange={setWhen} idPrefix="one-schedule" />}
        {c.reason && (
          <div>
            <label htmlFor="write-off-reason" className="mb-1 block text-sm font-medium text-charcoal">Reason (kept on the family&apos;s history)</label>
            <input id="write-off-reason" className="input" maxLength={200} value={offReason} onChange={(e) => setOffReason(e.target.value)} data-write-off-reason />
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={saving} onClick={() => setConfirm(null)}>
            Cancel
          </button>
          <button type="button" autoFocus={!c.reason} className={c.danger ? "btn-danger" : "btn-primary"} disabled={saving || (c.reason && !offReason.trim())} onClick={c.go} data-confirm-go>
            {saving ? "Saving…" : c.button}
          </button>
        </div>
      </div>
    );
  }

  const isDraft = invoice.status === "draft";
  const canApprove = workflowReady && !cannotApprove(invoice, now);
  const canSend = workflowReady && !cannotSend(invoice, now);
  const canIssue = workflowReady && !cannotIssue(invoice, now);
  const canSchedule = workflowReady && !cannotSchedule(invoice, now);
  const canUnschedule = workflowReady && !cannotUnschedule(invoice, now);
  const canReturn = workflowReady && !cannotReturnToDraft(invoice, now);
  // 0162: a small balance left on an issued invoice can be written off (the server checks the login and the amount again).
  const left = invoiceBalance(invoice) ?? 0;
  const canWriteOff = invoice.status === "sent" && left > 0 && left <= WRITE_OFF_MAX;

  return (
    <div className="flex flex-col gap-3" data-invoice-actions={delivery}>
      {invoice.write_off && (
        <p className="rounded-xl bg-charcoal/[0.04] px-3 py-2 text-sm text-charcoal" data-written-off>
          <span className="font-medium">{formatCurrency(invoice.write_off.amount)} written off</span> on {fmtDate(invoice.write_off.date)} · {invoice.write_off.reason}. Not a payment received.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href={`/finances/invoices/${invoice.id}`} target="_blank" rel="noreferrer" className="btn-secondary">
          Printable invoice
        </a>
        <div className="flex flex-wrap justify-end gap-2">
          {isDraft && invoice.hold_reason && <RecalculateDraftButton invoiceId={invoice.id} className="btn-primary" />}
          {isDraft && !invoice.hold_reason && !invoice.bill_payer_email && (
            <Link href={`/finances/clients/${invoice.bill_payer_id}`} className="btn-primary">
              Add email to send
            </Link>
          )}
          {canApprove && (
            <>
              <button type="button" className="btn-secondary" data-act="approveSchedule" disabled={saving} onClick={() => setConfirm("approveSchedule")}>
                Approve & schedule…
              </button>
              <button
                type="button"
                className="btn-primary"
                data-act="approve"
                disabled={saving}
                onClick={() => run(async () => summarise(await approveInvoices([invoice.id]), `${n} is approved. Send it now or schedule it.`))}
              >
                {saving ? "Saving…" : "Approve"}
              </button>
            </>
          )}
          {canSchedule && (
            <button type="button" className="btn-secondary" data-act="schedule" disabled={saving} onClick={() => setConfirm("schedule")}>
              {delivery === "scheduled" ? "Reschedule…" : "Schedule…"}
            </button>
          )}
          {canIssue && (
            <button type="button" className="btn-secondary" data-act="issue" disabled={saving} onClick={() => setConfirm("issue")}>
              Issue without emailing…
            </button>
          )}
          {canSend && (
            <button type="button" className="btn-primary" data-act="send" disabled={saving} onClick={() => setConfirm("send")}>
              {delivery === "failed" ? "Retry now…" : "Send now…"}
            </button>
          )}
          {delivery === "sending" && <p className="text-sm text-charcoal/70">Sending now…</p>}
          {invoice.status === "sent" && (
            <button type="button" className="btn-primary" onClick={() => setConfirm("pay")}>
              Record payment
            </button>
          )}
        </div>
      </div>
      {invoice.status !== "void" && (
        <div>
          <button
            type="button"
            aria-expanded={more}
            data-more-actions
            onClick={() => setMore((v) => !v)}
            className="text-sm font-medium text-charcoal/70 underline-offset-4 hover:text-charcoal hover:underline"
          >
            {more ? "Hide other actions" : "Other actions"}
          </button>
          {more && (
            <div className="mt-2 flex flex-col gap-3 rounded-xl border border-charcoal/10 p-3">
              {canUnschedule && (
                <button
                  type="button"
                  className="btn-ghost justify-start px-0"
                  data-act="unschedule"
                  disabled={saving}
                  onClick={() => run(async () => summarise(await cancelInvoiceSchedules([invoice.id]), `${n} won't be sent at that time. It's still approved.`))}
                >
                  Cancel schedule (keep approved)
                </button>
              )}
              {canReturn && (
                <button
                  type="button"
                  className="btn-ghost justify-start px-0"
                  data-act="draft"
                  disabled={saving}
                  onClick={() => run(async () => summarise(await returnInvoicesToDraft([invoice.id]), `${n} is a draft again${invoice.scheduled_for ? " and won't be sent" : ""}.`))}
                >
                  Return to draft
                </button>
              )}
              {isDraft && !invoice.hold_reason && !cannotEdit(invoice, now) && (
                <div className="flex flex-col gap-1">
                  <span className="text-sm text-charcoal/80">Fees changed since this draft was made?</span>
                  <RecalculateDraftButton invoiceId={invoice.id} />
                </div>
              )}
              {canWriteOff && (
                <div className="flex flex-col gap-1">
                  <span className="text-sm text-charcoal/80">Only {amount} left and not worth chasing?</span>
                  <button type="button" className="btn-ghost justify-start px-0" data-act="write-off" onClick={() => setConfirm("writeOff")}>
                    Write off {amount}…
                  </button>
                </div>
              )}
              {invoice.status === "paid" && invoice.write_off && (
                <button type="button" className="btn-ghost justify-start px-0 text-status-action" data-act="undo-write-off" onClick={() => setConfirm("undoWriteOff")}>
                  Undo write-off…
                </button>
              )}
              {invoice.status === "paid" && !invoice.write_off && (
                <button type="button" className="btn-ghost justify-start px-0 text-status-action" onClick={() => setConfirm("unpay")}>
                  Remove recorded payment…
                </button>
              )}
              {(isDraft || invoice.status === "sent") && delivery !== "sending" && (
                <button type="button" className="btn-ghost justify-start px-0 text-status-action" onClick={() => setConfirm("void")}>
                  Void invoice…
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
