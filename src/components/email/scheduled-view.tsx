"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import { StatusPill } from "@/components/ui/status-pill";
import { ScheduleSendDialog } from "@/components/email/schedule-send";
import { changeSchedule, getScheduleState, type ChangeScheduleResult } from "@/lib/actions/email-schedule";
import type { ScheduledView } from "@/lib/data/email-hub";
import { formatNzDateTime } from "@/lib/nz-time";
import { fmtDateTime } from "@/lib/finance-format";

const copies = (n: number) => (n === 1 ? "1 private copy" : `${n} private copies`);

/** A scheduled email, read-only (Email redesign, stage 1). Shows exactly
 * what will send and when, and offers only three changes: Change time,
 * Return to Drafts, and Cancel schedule & edit. Until the server confirms
 * a change, the old schedule is what's shown, and what's in force. */
export function ScheduledEmailView({ view, editHref, justScheduled = false }: { view: ScheduledView; editHref: string; justScheduled?: boolean }) {
  const router = useRouter();
  const [at, setAt] = useState(view.at);
  const [state, setState] = useState(view.state);
  const sent = view.sent;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(justScheduled ? `Approved and scheduled. ${view.copies.length === 1 ? "It sends" : "They send"} ${formatNzDateTime(view.at)}.` : null);
  const [confirm, setConfirm] = useState<null | "drafts" | "edit">(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const n = view.copies.length;

  /** Calls the server; if the answer is lost, asks again where it really is
   * before saying anything worked. */
  async function run(call: () => Promise<ChangeScheduleResult>): Promise<ChangeScheduleResult> {
    try {
      return await call();
    } catch {
      const now = await getScheduleState(view.leadId).catch(() => null);
      if (!now) return { success: false, error: "We couldn't confirm the change. Reload the page to see whether it's still scheduled." };
      if (now.state === "none") return { success: true, at: null, label: null, count: n };
      if (now.state === "sending") setState("sending");
      setAt(now.at);
      return { success: false, error: `We couldn't confirm the change, so nothing has changed: it's still scheduled for ${formatNzDateTime(now.at)}.` };
    }
  }

  async function cancel(then: "drafts" | "edit") {
    setBusy(true);
    setError(null);
    const res = await run(() => changeSchedule({ leadId: view.leadId, expectedAt: at, action: "cancel" }));
    setBusy(false);
    if (!res.success) {
      setConfirm(null);
      if (res.reason === "sending") setState("sending");
      return setError(res.error);
    }
    if (then === "drafts") router.push("/email/drafts?notice=returned");
    else {
      router.push(editHref);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-4" data-scheduled-view data-state={state}>
      <section className="rounded-2xl border border-charcoal/10 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm text-charcoal/70">
              <StatusPill tone={state === "sending" ? "attention" : "ready"}>{state === "sending" ? "Sending now" : "Scheduled"}</StatusPill>
              {view.kind === "design" ? "Design email" : "Quick email"}
              {view.label ? ` · ${view.label}` : ""}
            </p>
            <h2 className="mt-2 text-lg font-semibold text-charcoal" data-scheduled-at={at}>
              Sends {formatNzDateTime(at)}
            </h2>
            <p className="text-sm text-charcoal/70">New Zealand time · {copies(n)}, each addressed only to that person</p>
          </div>
        </div>

        <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          <dt className="text-charcoal/70">From</dt>
          <dd className="break-all font-medium text-charcoal" data-scheduled-from>{view.from}</dd>
          <dt className="text-charcoal/70">Approved</dt>
          <dd className="text-charcoal">
            {view.scheduledBy ?? "Someone on the team"}
            {view.approvedAt ? ` · ${fmtDateTime(view.approvedAt)}` : ""}
          </dd>
          {view.attachments.length > 0 && (
            <>
              <dt className="text-charcoal/70">Attachments</dt>
              <dd className="text-charcoal">{view.attachments.map((a) => a.name).join(", ")}</dd>
            </>
          )}
        </dl>

        {state === "sending" ? (
          <p role="status" className="mt-4 rounded-xl border border-status-attention/40 bg-status-attentionBg/50 px-3 py-2 text-sm text-charcoal" data-scheduled-locked>
            It&apos;s sending now{sent ? ` (${sent} of ${n} sent)` : ""}, so it can&apos;t be changed. Each copy moves to Sent as it goes.{" "}
            <button type="button" className="font-medium underline" onClick={() => router.refresh()}>
              Check again
            </button>
          </p>
        ) : (
          <div className="mt-5 flex flex-wrap gap-2" data-scheduled-actions>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setTimeOpen(true)} data-change-time>
              Change time
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setConfirm("drafts")} data-return-drafts>
              Return to Drafts
            </button>
            <button type="button" className="btn-ghost min-h-[44px] text-status-action" disabled={busy} onClick={() => setConfirm("edit")} data-cancel-edit>
              Cancel schedule &amp; edit
            </button>
          </div>
        )}
        {note && (
          <p role="status" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal" data-scheduled-note>
            <span>{note}</span>
            <Link href="/email?view=scheduled" className="font-medium underline" data-view-in-scheduled>
              View in Scheduled
            </Link>
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-scheduled-error>
            {error}
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-charcoal/10 bg-white p-5 sm:p-6" aria-labelledby="scheduled-copies">
        <h3 id="scheduled-copies" className="text-base font-semibold text-charcoal">
          What each person gets
        </h3>
        <p className="mt-1 text-sm text-charcoal/70">Exactly as approved. Nobody sees anyone else&apos;s address.</p>
        <ul className="mt-3 divide-y divide-charcoal/10" data-scheduled-copies>
          {view.copies.map((c) => (
            <li key={c.id} data-scheduled-copy={c.id}>
              <details className="group py-2">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-charcoal">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-charcoal">{c.name || c.email}</span>
                    <span className="block truncate text-xs text-charcoal/70">{c.subject}</span>
                  </span>
                  <span className="shrink-0 text-xs text-charcoal/70">{c.status === "sent" ? "Sent" : c.status === "sending" ? "Sending" : "Waiting"}</span>
                </summary>
                <div className="mt-2 rounded-xl bg-canvas px-4 py-3 text-sm text-charcoal" data-copy-preview>
                  <p className="text-xs text-charcoal/70">To {c.email}</p>
                  <p className="mt-1 font-medium">{c.subject}</p>
                  <p className="mt-2 whitespace-pre-wrap break-words">{c.body}</p>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-sm">
        <Link href="/email?view=scheduled" className="font-medium text-charcoal underline">
          Back to Scheduled
        </Link>
      </p>

      {confirm && (
        <Modal open onClose={() => (busy ? undefined : setConfirm(null))} title={confirm === "drafts" ? "Return to Drafts?" : "Cancel the schedule and edit?"}>
          <div className="flex flex-col gap-4 text-sm text-charcoal" data-schedule-confirm={confirm}>
            <p>
              It won&apos;t send at {formatNzDateTime(at)}. All {copies(n)} come off the schedule together and stay as one draft.
              {confirm === "edit" ? " The draft opens so you can change it." : ""} Sending it later needs a fresh review and approval.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setConfirm(null)} data-keep-scheduled autoFocus>
                Keep scheduled
              </button>
              <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={() => void cancel(confirm)} data-confirm-cancel>
                {busy ? "Cancelling…" : confirm === "drafts" ? `Return ${n === 1 ? "it" : `all ${n}`} to Drafts` : "Cancel schedule & edit"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {timeOpen && (
        <ScheduleSendDialog
          title="Change time"
          timeOnly
          current={at}
          summary={
            <p>
              {copies(n)} · now {formatNzDateTime(at)}
            </p>
          }
          onSchedule={async (date, time) => {
            const res = await run(() => changeSchedule({ leadId: view.leadId, expectedAt: at, action: "reschedule", date, time }));
            if (!res.success) {
              if (res.reason === "sending") setState("sending");
              return { success: false, error: res.error };
            }
            if (!res.at || !res.label) {
              // The answer was lost and it's no longer scheduled: show where it really is.
              router.refresh();
              return { success: false, error: "It's no longer scheduled. Reloading…" };
            }
            return { success: true, at: res.at, label: res.label };
          }}
          onClose={(done) => {
            setTimeOpen(false);
            if (done) {
              setAt(done.at);
              setNote(`Now sends ${done.label}. The approved email is unchanged.`);
              router.refresh();
            }
          }}
        />
      )}
    </div>
  );
}
