"use client";
// Weekly invoicing workflow pieces used on Invoices: the overview cards,
// the bar of actions for ticked invoices, the schedule form, and the
// delivery status shown on each invoice.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import {
  approveAndScheduleInvoices,
  approveInvoices,
  cancelInvoiceSchedules,
  returnInvoicesToDraft,
  scheduleInvoices,
  sendInvoicesNow,
  issueInvoicesWithoutEmail,
  type BulkInvoiceResult,
} from "@/lib/actions/invoice-workflow";
import {
  DELIVERY_LABEL,
  cannotApprove,
  cannotReturnToDraft,
  cannotSchedule,
  cannotIssue,
  cannotSend,
  cannotUnschedule,
  deliveryState,
  isScheduleLate,
  type DeliveryState,
  type InvoiceOverview,
  type InvoiceTab,
} from "@/lib/invoices/workflow";
import { formatNzDateTime, nzParts } from "@/lib/nz-time";
import { formatCurrency, cn } from "@/lib/utils";
import { fmtDateTime } from "@/lib/finance-format";
import type { Invoice } from "@/lib/types";

export const DELIVERY_TONE: Record<DeliveryState, PillTone> = {
  draft: "neutral",
  approved: "attention",
  scheduled: "attention",
  sending: "attention",
  failed: "action",
  sent: "ready",
  void: "neutral",
};

/** Delivery status, with when/why underneath. */
export function DeliveryStatus({ invoice, now, stageOnly = false }: { invoice: Invoice; now: Date; /** Just the stage: the email is shown in its own column (p210). */ stageOnly?: boolean }) {
  const state = deliveryState(invoice, now);
  const late = isScheduleLate(invoice, now);
  return (
    <div className="flex flex-col items-start gap-0.5" data-delivery={state}>
      <StatusPill tone={late ? "action" : DELIVERY_TONE[state]}>{late ? "Scheduled — late" : DELIVERY_LABEL[state]}</StatusPill>
      {state === "scheduled" && invoice.scheduled_for && <span className="text-xs text-charcoal/70">{formatNzDateTime(invoice.scheduled_for)}</span>}
      {state === "sent" && invoice.sent_at && <span className="text-xs text-charcoal/70">{stageOnly || invoice.sent_to_email ? fmtDateTime(invoice.sent_at) : "Issued, not emailed"}</span>}
      {state === "failed" && !stageOnly && <span className="max-w-[14rem] truncate text-xs text-status-action" title={invoice.last_send_error ?? ""}>{invoice.last_send_error}</span>}
      {state === "draft" && invoice.hold_reason && <span className="text-xs text-charcoal/70">Fee to check</span>}
      {(state === "draft" || state === "approved") && !stageOnly && !invoice.bill_payer_email && <span className="text-xs text-charcoal/70">No email address</span>}
    </div>
  );
}

/** Was an email sent with it? Kept apart from the stage: an invoice can be issued without one (p210). */
export function EmailStatus({ invoice, now }: { invoice: Invoice; now: Date }) {
  const state = deliveryState(invoice, now);
  const off = (invoice as { bill_payer_emails_off?: boolean }).bill_payer_emails_off;
  let main = "Nothing sent";
  let sub: string | null = null;
  let warn = false;
  if (state === "void") main = "—";
  else if (state === "sent") {
    main = invoice.sent_to_email ? "Emailed" : "No email sent";
    sub = invoice.sent_to_email ? invoice.sent_to_email : "Issued without email";
  } else if (state === "failed") {
    main = "Didn't send";
    sub = invoice.last_send_error ?? null;
    warn = true;
  } else if (!invoice.bill_payer_email) sub = "No email address";
  else if (off) sub = "Their invoice emails are off";
  else if (state === "scheduled" || state === "sending") sub = "Will be emailed";
  return (
    <div className="flex flex-col items-start gap-0.5" data-email={state === "sent" ? (invoice.sent_to_email ? "emailed" : "none") : state === "failed" ? "failed" : "not_yet"}>
      <span className={warn ? "font-medium text-status-action" : "text-charcoal"}>{main}</span>
      {sub && <span className="max-w-[14rem] truncate text-xs text-charcoal/70" title={sub}>{sub}</span>}
    </div>
  );
}

/** The five figures across the top of Invoices; each opens its tab. */
export function InvoiceOverviewCards({ overview, onOpen, active }: { overview: InvoiceOverview; onOpen: (tab: InvoiceTab) => void; active: InvoiceTab }) {
  const cards: Array<{ tab: InvoiceTab; label: string; value: number; detail: string; flag?: boolean }> = [
    { tab: "drafts", label: "Drafts awaiting approval", value: overview.drafts.count, detail: overview.drafts.count ? formatCurrency(overview.drafts.total) : "None waiting" },
    { tab: "approved", label: "Approved, not scheduled", value: overview.approved.count, detail: overview.approved.count ? formatCurrency(overview.approved.total) : "None waiting" },
    {
      tab: "scheduled",
      label: "Scheduled",
      value: overview.scheduled.count,
      detail: overview.scheduled.late
        ? `${overview.scheduled.late} late — check the scheduler`
        : overview.scheduled.next
        ? `Next: ${formatNzDateTime(overview.scheduled.next)}`
        : "Nothing scheduled",
      flag: overview.scheduled.late > 0,
    },
    { tab: "sent", label: "Issued", value: overview.sent.count, detail: "Email and payment shown per invoice" },
    { tab: "failed", label: "Failed delivery", value: overview.failed.count, detail: overview.failed.count ? "Retry or reschedule" : "None", flag: overview.failed.count > 0 },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-5" data-invoice-overview>
      {cards.map((c) => (
        <button
          key={c.tab}
          type="button"
          onClick={() => onOpen(c.tab)}
          aria-pressed={active === c.tab}
          data-overview={c.tab}
          className={cn(
            "flex flex-col items-start gap-0.5 rounded-2xl border bg-white px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
            active === c.tab ? "border-lilac-600 bg-lilac-50" : "border-charcoal/10 hover:bg-lilac-50"
          )}
        >
          <span className="flex items-center gap-2 text-sm font-medium text-charcoal">
            {c.flag && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-action" />}
            {c.label}
          </span>
          <span className="text-2xl font-semibold tabular-nums text-charcoal">{c.value}</span>
          <span className={cn("text-xs", c.flag ? "font-medium text-status-action" : "text-charcoal/70")}>{c.detail}</span>
        </button>
      ))}
    </div>
  );
}

/** Tomorrow at 7:00am, New Zealand time. */
export function defaultScheduleTime(now: Date = new Date()): { date: string; time: string } {
  return { date: nzParts(new Date(now.getTime() + 86_400_000)).date, time: "07:00" };
}

export function ScheduleFields({ date, time, onChange, idPrefix }: { date: string; time: string; onChange: (v: { date: string; time: string }) => void; idPrefix: string }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${idPrefix}-date`} className="text-sm font-medium text-charcoal">
          Date
        </label>
        <input id={`${idPrefix}-date`} type="date" className="input w-auto py-1.5" value={date} onChange={(e) => onChange({ date: e.target.value, time })} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${idPrefix}-time`} className="text-sm font-medium text-charcoal">
          Time
        </label>
        <input id={`${idPrefix}-time`} type="time" step={300} className="input w-auto py-1.5" value={time} onChange={(e) => onChange({ date, time: e.target.value })} />
      </div>
      <p className="pb-2 text-xs text-charcoal/70">New Zealand time. Sent within 5 minutes of this time, even if nobody is logged in.</p>
    </div>
  );
}

type Action = "approve" | "approveSchedule" | "send" | "issue" | "schedule" | "unschedule" | "draft";
const ACTION_LABEL: Record<Action, string> = {
  approve: "Approve",
  approveSchedule: "Approve & schedule…",
  send: "Send now…",
  issue: "Issue without emailing…",
  schedule: "Schedule…",
  unschedule: "Cancel schedule",
  draft: "Return to draft",
};

/** What each ticked invoice can have done to it. */
export function eligible(invoices: Invoice[], now: Date): Record<Action, Invoice[]> {
  return {
    approve: invoices.filter((i) => !cannotApprove(i, now)),
    approveSchedule: invoices.filter((i) => !cannotApprove(i, now) || !cannotSchedule(i, now)),
    send: invoices.filter((i) => !cannotSend(i, now)),
    issue: invoices.filter((i) => !cannotIssue(i, now)),
    schedule: invoices.filter((i) => !cannotSchedule(i, now)),
    unschedule: invoices.filter((i) => !cannotUnschedule(i, now)),
    draft: invoices.filter((i) => !cannotReturnToDraft(i, now)),
  };
}

/** The bar shown when invoices are ticked: what can be done to them. */
export function BulkInvoiceBar({
  selected,
  now,
  onDone,
  onClear,
}: {
  selected: Invoice[];
  now: Date;
  onDone: (r: BulkInvoiceResult) => void;
  onClear: () => void;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<Action | null>(null);
  const [when, setWhen] = useState(defaultScheduleTime(now));
  const can = eligible(selected, now);
  const total = selected.reduce((s, i) => s + i.total_due, 0);

  async function go(action: Action) {
    if (busy.current) return;
    const ids = can[action].map((i) => i.id);
    if (!ids.length) return;
    busy.current = true;
    setSaving(true);
    try {
      const r =
        action === "approve"
          ? await approveInvoices(ids)
          : action === "approveSchedule"
          ? await approveAndScheduleInvoices(ids, when.date, when.time)
          : action === "send"
          ? await sendInvoicesNow(ids)
          : action === "issue"
          ? await issueInvoicesWithoutEmail(ids)
          : action === "schedule"
          ? await scheduleInvoices(ids, when.date, when.time)
          : action === "unschedule"
          ? await cancelInvoiceSchedules(ids)
          : await returnInvoicesToDraft(ids);
      onDone(r);
      // A schedule time that was refused keeps the form open to fix it.
      if (r.done.length || r.queued?.length || !(action === "schedule" || action === "approveSchedule")) setMode(null);
      router.refresh();
    } catch (err) {
      onDone({ ok: false, message: err instanceof Error ? err.message : "Something went wrong — nothing was changed.", done: [], skipped: [], failed: [] });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const buttons: Action[] = ["approve", "approveSchedule", "send", "issue", "schedule", "unschedule", "draft"];
  const shown = buttons.filter((a) => can[a].length > 0);
  const sendList = can.send;

  return (
    <div className="flex flex-col gap-3 border-b border-charcoal/10 bg-lilac-50 px-4 py-3 sm:px-5" data-invoice-bulk-bar>
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-2 text-sm font-medium text-charcoal" data-bulk-count>
          {selected.length} ticked · {formatCurrency(total)}
        </p>
        {mode === null &&
          shown.map((a) => (
            <button
              key={a}
              type="button"
              data-bulk-action={a}
              disabled={saving}
              className={a === "approveSchedule" || a === "send" ? "btn-primary px-3 py-1.5" : "btn-secondary px-3 py-1.5"}
              onClick={() => (a === "approve" || a === "unschedule" || a === "draft" ? go(a) : setMode(a))}
            >
              {saving ? "Saving…" : `${ACTION_LABEL[a]}${can[a].length !== selected.length ? ` (${can[a].length})` : ""}`}
            </button>
          ))}
        {mode === null && shown.length === 0 && <p className="text-sm text-charcoal/70">Nothing can be done to these together — open one to see why.</p>}
        <button type="button" className="btn-ghost px-2 py-1.5 text-sm" onClick={onClear} disabled={saving}>
          Clear
        </button>
      </div>

      {(mode === "schedule" || mode === "approveSchedule") && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 bg-white p-3" data-schedule-form>
          <p className="text-sm text-charcoal">
            {mode === "approveSchedule"
              ? `Approve and schedule ${can.approveSchedule.length} ${can.approveSchedule.length === 1 ? "invoice" : "invoices"} (${formatCurrency(can.approveSchedule.reduce((s, i) => s + i.total_due, 0))}) to email to families at:`
              : `Schedule ${can.schedule.length} approved ${can.schedule.length === 1 ? "invoice" : "invoices"} to email to families at:`}
          </p>
          <ScheduleFields date={when.date} time={when.time} onChange={setWhen} idPrefix="bulk-schedule" />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setMode(null)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="btn-primary" data-confirm-schedule onClick={() => go(mode)} disabled={saving}>
              {saving ? "Saving…" : mode === "approveSchedule" ? `Approve & schedule ${can.approveSchedule.length}` : `Schedule ${can.schedule.length}`}
            </button>
          </div>
        </div>
      )}

      {mode === "issue" && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 bg-white p-3" data-confirm-issue-panel>
          <p className="text-sm font-medium text-charcoal">
            Issue {can.issue.length} {can.issue.length === 1 ? "invoice" : "invoices"} ({formatCurrency(can.issue.reduce((s, i) => s + i.total_due, 0))}) without emailing {can.issue.length === 1 ? "it" : "them"}?
          </p>
          <ul className="max-h-40 overflow-y-auto text-sm text-charcoal/80">
            {can.issue.map((i) => (
              <li key={i.id}>
                {i.invoice_number} · {i.bill_payer_name} · {formatCurrency(i.total_due)}
              </li>
            ))}
          </ul>
          <p className="text-xs text-charcoal/70">They count as owed from now and appear on the family&apos;s account and statements. Nothing is emailed. Any credit the family holds is put towards them.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setMode(null)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="btn-primary" data-confirm-issue onClick={() => go("issue")} disabled={saving}>
              {saving ? "Issuing…" : `Issue ${can.issue.length} without emailing`}
            </button>
          </div>
        </div>
      )}

      {mode === "send" && (
        <div className="flex flex-col gap-3 rounded-xl border border-charcoal/10 bg-white p-3" data-confirm-send-panel>
          <p className="text-sm font-medium text-charcoal">
            Email {sendList.length} {sendList.length === 1 ? "invoice" : "invoices"} ({formatCurrency(sendList.reduce((s, i) => s + i.total_due, 0))}) to {sendList.length === 1 ? "this family" : "these families"} now?
          </p>
          <ul className="max-h-40 overflow-y-auto text-sm text-charcoal/80">
            {sendList.map((i) => (
              <li key={i.id}>
                {i.invoice_number} · {i.bill_payer_name} · {i.bill_payer_email} · {formatCurrency(i.total_due)}
              </li>
            ))}
          </ul>
          <p className="text-xs text-charcoal/70">Each is sent once. They then count as owed. Any the email service refuses are listed under Failed.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setMode(null)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="btn-primary" data-confirm-send onClick={() => go("send")} disabled={saving}>
              {saving ? "Sending…" : `Send ${sendList.length} now`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The result of the last action, with each skipped or failed invoice and why. */
export function BulkResultNotice({ result, onClose }: { result: BulkInvoiceResult; onClose: () => void }) {
  const problems = [...result.failed.map((f) => ({ ...f, kind: "Failed" })), ...result.skipped.map((s) => ({ ...s, kind: "Skipped" }))];
  return (
    <div
      role={result.ok ? "status" : "alert"}
      data-bulk-result
      className={cn("mx-4 mt-3 rounded-xl px-3 py-2 text-sm text-charcoal sm:mx-5", result.ok ? "bg-status-readyBg" : "border border-status-action/40 bg-status-actionBg")}
    >
      <div className="flex items-start justify-between gap-3">
        <p>{result.message}</p>
        <button type="button" className="text-xs font-medium underline-offset-4 hover:underline" onClick={onClose}>
          Dismiss
        </button>
      </div>
      {problems.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-xs text-charcoal/80">
          {problems.slice(0, 20).map((p) => (
            <li key={`${p.kind}-${p.id}`}>
              {p.kind}: {p.number} — {p.reason}
            </li>
          ))}
          {problems.length > 20 && <li>…and {problems.length - 20} more.</li>}
        </ul>
      )}
    </div>
  );
}
