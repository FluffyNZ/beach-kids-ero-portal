"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { suggestedTimes } from "@/lib/email/schedule";
import { formatNzDateTime, nzParts } from "@/lib/nz-time";
import {
  changeWelcomeSchedule,
  getWelcomeScheduleState,
  previewWelcomeSchedule,
  scheduleWelcome,
  scheduledWelcomeCopies,
  type WelcomeScheduleCopy,
} from "@/lib/actions/welcome-schedule";
import { cn } from "@/lib/utils";

const copiesWord = (n: number) => (n === 1 ? "1 private copy" : `${n} private copies`);

/** Suggested times plus a custom New Zealand date and time. */
function TimePicker({ value, onChange, current }: { value: { date: string; time: string }; onChange: (v: { date: string; time: string }) => void; current?: string | null }) {
  const options = useMemo(() => suggestedTimes(new Date()), []);
  const [choice, setChoice] = useState<string>(current ? "custom" : options[0]?.key ?? "custom");
  useEffect(() => {
    if (choice !== "custom") {
      const o = options.find((x) => x.key === choice);
      if (o) onChange({ date: o.date, time: o.time });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice]);
  return (
    <fieldset className="flex flex-col gap-2" data-welcome-time>
      <legend className="mb-1 text-sm font-medium text-charcoal">When should it send?</legend>
      {options.map((o) => (
        <label key={o.key} className={cn("flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm", choice === o.key ? "border-charcoal bg-lilac-50" : "border-charcoal/15 hover:bg-lilac-50")} data-welcome-time-option={o.key}>
          <span className="flex items-center gap-2">
            <input type="radio" name="welcome-when" className="accent-charcoal" checked={choice === o.key} onChange={() => setChoice(o.key)} />
            <span className="font-medium">{o.label}</span>
          </span>
          <span className="text-charcoal/70">{formatNzDateTime(o.at)}</span>
        </label>
      ))}
      <label className={cn("flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm", choice === "custom" ? "border-charcoal bg-lilac-50" : "border-charcoal/15 hover:bg-lilac-50")} data-welcome-time-option="custom">
        <input type="radio" name="welcome-when" className="accent-charcoal" checked={choice === "custom"} onChange={() => setChoice("custom")} />
        <span className="font-medium">Pick date and time</span>
      </label>
      {choice === "custom" && (
        <div className="flex flex-wrap items-end gap-3 pl-1">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Date</span>
            <input type="date" className="input w-auto py-1.5" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} data-welcome-date />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Time</span>
            <input type="time" step={300} className="input w-auto py-1.5" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} data-welcome-clock />
          </label>
        </div>
      )}
      <p className="text-xs text-charcoal/70">New Zealand time (daylight saving included). Between 2 minutes and 60 days from now.</p>
    </fieldset>
  );
}

/** One copy at a time, exactly as that adult will see it. */
function CopyPreview({ copies, label }: { copies: Array<WelcomeScheduleCopy & { same?: boolean }>; label: string }) {
  const [key, setKey] = useState(copies[0]?.key ?? "");
  const c = copies.find((x) => x.key === key) ?? copies[0];
  if (!c) return null;
  return (
    <div className="flex flex-col gap-2" data-welcome-schedule-preview>
      {copies.length > 1 && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Previewing</span>
          <select className="input min-h-[44px] md:min-h-0" value={c.key} onChange={(e) => setKey(e.target.value)} data-welcome-schedule-as>
            {copies.map((x) => (
              <option key={x.key} value={x.key}>
                {x.name}&apos;s copy
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="text-xs text-charcoal/70">
        {c.name}&apos;s copy, as it will read {label} · Subject: <span data-welcome-schedule-subject>{c.subject}</span>
      </p>
      <iframe title={`${c.name}'s copy`} srcDoc={c.html} sandbox="allow-same-origin" className="h-[480px] w-full rounded-xl border border-charcoal/10 bg-white" />
    </div>
  );
}

/**
 * Schedule send for a welcome being prepared: pick a time, see each adult's
 * copy as it will read on that day, then Approve & schedule. A sign-in code
 * is never scheduled: with one on, there are two plain choices first.
 */
export function WelcomeSchedulePanel({
  codeOn,
  disabled,
  saveNow,
  onLeaveCodeOut,
  onSendNow,
  onClose,
}: {
  codeOn: boolean;
  disabled: boolean;
  /** Saves the draft exactly as on screen; gives back its id and version. */
  saveNow: () => Promise<{ id: string; version: number } | null>;
  onLeaveCodeOut: () => void;
  onSendNow: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const start = suggestedTimes(new Date())[0];
  const [when, setWhen] = useState<{ date: string; time: string }>(start ? { date: start.date, time: start.time } : { date: nzParts(new Date(Date.now() + 86_400_000)).date, time: "08:00" });
  const [step, setStep] = useState<"time" | "review">("time");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; version: number } | null>(null);
  const [preview, setPreview] = useState<Extract<Awaited<ReturnType<typeof previewWelcomeSchedule>>, { ok: true }> | null>(null);

  if (codeOn) {
    return (
      <div className="mt-3 rounded-xl border border-status-attention/40 bg-status-attentionBg/40 px-4 py-3 text-sm text-charcoal" data-welcome-schedule-code>
        <p className="font-semibold">A sign-in code can&apos;t be scheduled</p>
        <p className="mt-1">A code only ever goes straight away, to the adult it belongs to, and it&apos;s never kept. Choose one:</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-primary min-h-[44px]" onClick={onLeaveCodeOut} data-welcome-leave-code-out>
            Leave code out and schedule
          </button>
          <button type="button" className="btn-secondary min-h-[44px]" onClick={onSendNow} data-welcome-review-send-now>
            Review and send now
          </button>
          <button type="button" className="btn-ghost min-h-[44px]" onClick={onClose}>
            Not yet
          </button>
        </div>
        <p className="mt-2 text-xs text-charcoal/70">Leaving the code out refreshes the preview; you&apos;ll see each copy again before approving.</p>
      </div>
    );
  }

  async function review() {
    setBusy(true);
    setError(null);
    const s = await saveNow();
    if (!s) {
      setBusy(false);
      return;
    }
    setSaved(s);
    const p = await previewWelcomeSchedule({ emailId: s.id, date: when.date, time: when.time }).catch(() => ({ ok: false as const, error: "Couldn't build the preview. Try again." }));
    setBusy(false);
    if (!p.ok) return setError(p.error);
    setPreview(p);
    setStep("review");
  }

  async function approve() {
    if (!saved || !preview) return;
    setBusy(true);
    setError(null);
    const fingerprints = Object.fromEntries(preview.copies.map((c) => [c.key, c.fingerprint]));
    let res;
    try {
      res = await scheduleWelcome({ emailId: saved.id, version: saved.version, date: when.date, time: when.time, fingerprints });
    } catch {
      // The answer was lost: ask where it really is before saying anything.
      const now = await getWelcomeScheduleState(saved.id).catch(() => null);
      res = now?.state === "scheduled" ? { ok: true as const, at: now.at, label: formatNzDateTime(now.at), count: preview.copies.length } : { ok: false as const, error: "We couldn't confirm it was scheduled, and it isn't. Nothing will send. Try again." };
    }
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.replace(`/children/welcome?email=${saved.id}&scheduled=1`);
    router.refresh();
  }

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-xl bg-[#f5f3ee] px-4 py-3 text-sm text-charcoal" data-welcome-schedule data-step={step}>
      {step === "time" ? (
        <>
          <p className="font-semibold">Schedule send</p>
          <TimePicker value={when} onChange={setWhen} />
          <p className="text-xs text-charcoal/70">Next you&apos;ll see what each person gets on that day. Nothing is scheduled until you approve it.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={busy || disabled} onClick={() => void review()} data-welcome-schedule-review>
              {busy ? "Preparing…" : "Preview for this time"}
            </button>
            <button type="button" className="btn-ghost min-h-[44px]" disabled={busy} onClick={onClose}>
              Not yet
            </button>
          </div>
        </>
      ) : preview ? (
        <>
          <p className="font-semibold" data-welcome-schedule-when>
            Sends {preview.label}, New Zealand time · {copiesWord(preview.copies.length)}
          </p>
          <ul className="flex flex-col gap-1.5" data-welcome-schedule-copies>
            {preview.copies.map((c) => (
              <li key={c.key} data-welcome-schedule-copy={c.key}>
                <span className="font-medium">{c.name}</span> · {c.email}
                <span className="block text-xs text-charcoal/70">
                  About {c.about} · {c.fees ? "with weekly fees" : "no fees"}
                </span>
              </li>
            ))}
          </ul>
          {preview.warnings.length > 0 && (
            <ul className="rounded-lg border border-status-attention/40 bg-white px-3 py-2 text-sm" data-welcome-schedule-warnings>
              {preview.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          <CopyPreview copies={preview.copies} label={`on ${preview.label.split(",")[0]}`} />
          <p className="text-xs text-charcoal/70">
            It&apos;s checked again when it&apos;s due. If anything about the family has changed by then (a contact, booking, permission, first day or the handbook), it&apos;s held for you to review, not sent.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={() => void approve()} data-welcome-schedule-go>
              {busy ? "Scheduling…" : `Approve & schedule for ${preview.label}`}
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setStep("time")}>
              Change time
            </button>
            <button type="button" className="btn-ghost min-h-[44px]" disabled={busy} onClick={onClose}>
              Not yet
            </button>
          </div>
        </>
      ) : null}
      {error && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2" data-welcome-schedule-error>
          {error}
        </p>
      )}
    </div>
  );
}

/** A scheduled welcome: read-only, with its time, each copy as it will read
 * on the day, and Change time, Return to drafts or Cancel schedule & edit. */
export function ScheduledWelcomeView({ emailId, at: initialAt, count, approvedBy, justScheduled }: { emailId: string; at: string; count: number; approvedBy: string | null; justScheduled: boolean }) {
  const router = useRouter();
  const [at, setAt] = useState(initialAt);
  const [copies, setCopies] = useState<Array<WelcomeScheduleCopy & { same: boolean }> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(justScheduled ? `Approved and scheduled. ${count === 1 ? "It sends" : "They send"} ${formatNzDateTime(initialAt)}.` : null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [confirm, setConfirm] = useState<null | "drafts" | "edit">(null);
  const [moving, setMoving] = useState(false);
  const [when, setWhen] = useState(nzParts(initialAt));

  useEffect(() => {
    let live = true;
    scheduledWelcomeCopies(emailId)
      .then((r) => {
        if (!live) return;
        if (r.ok) {
          setCopies(r.copies);
          setProblem(r.problem);
        } else setError(r.error);
      })
      .catch(() => live && setError("Couldn't load the copies. Reload to try again."));
    return () => {
      live = false;
    };
  }, [emailId, at]);

  async function cancel(then: "drafts" | "edit") {
    setBusy(true);
    setError(null);
    let res;
    try {
      res = await changeWelcomeSchedule({ emailId, expectedAt: at, action: "cancel" });
    } catch {
      const now = await getWelcomeScheduleState(emailId).catch(() => null);
      res = now?.state === "draft" ? { ok: true as const, at: "", label: "", count } : { ok: false as const, error: now?.state === "scheduled" ? `We couldn't confirm the change, so nothing has changed: it's still scheduled for ${formatNzDateTime(now.at)}.` : "We couldn't confirm the change. Reload to see where it is." };
    }
    setBusy(false);
    setConfirm(null);
    if (!res.ok) {
      if (res.reason === "sending") setLocked(true);
      return setError(res.error);
    }
    if (then === "drafts") router.push("/email/drafts?notice=returned");
    else {
      router.replace(`/children/welcome?email=${emailId}`);
      router.refresh();
    }
  }

  async function move() {
    setBusy(true);
    setError(null);
    const res = await changeWelcomeSchedule({ emailId, expectedAt: at, action: "reschedule", date: when.date, time: when.time }).catch(() => ({ ok: false as const, error: "We couldn't confirm the change. Reload to see when it sends.", reason: undefined }));
    setBusy(false);
    if (!res.ok) {
      if (res.reason === "sending") setLocked(true);
      return setError(res.error);
    }
    setAt(res.at);
    setMoving(false);
    setNote(`Now sends ${res.label}. The approved copies are unchanged.`);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4" data-welcome-scheduled>
      <section className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-lilac-700">Scheduled</p>
        <h2 className="mt-1 text-lg font-semibold text-charcoal" data-welcome-scheduled-at={at}>
          Sends {formatNzDateTime(at)}
        </h2>
        <p className="text-sm text-charcoal/70">
          New Zealand time · {copiesWord(count)}, each addressed only to that person{approvedBy ? ` · approved by ${approvedBy}` : ""}
        </p>
        {note && (
          <p role="status" className="mt-3 flex flex-wrap items-center gap-x-3 rounded-xl bg-status-readyBg px-3 py-2 text-sm text-charcoal" data-welcome-scheduled-note>
            <span>{note}</span>
            <Link href="/email/scheduled" className="font-medium underline" data-view-in-scheduled>
              View in Scheduled
            </Link>
          </p>
        )}
        {problem && (
          <p className="mt-3 rounded-xl border border-status-attention/40 bg-status-attentionBg/50 px-3 py-2 text-sm text-charcoal" data-welcome-scheduled-problem>
            {problem}
          </p>
        )}
        {locked ? (
          <p className="mt-3 rounded-xl border border-status-attention/40 bg-status-attentionBg/50 px-3 py-2 text-sm text-charcoal" data-welcome-scheduled-locked>
            It&apos;s sending now, so it can&apos;t be changed.{" "}
            <button type="button" className="font-medium underline" onClick={() => router.refresh()}>
              Check again
            </button>
          </p>
        ) : moving ? (
          <div className="mt-3 flex flex-col gap-3">
            <TimePicker value={when} onChange={setWhen} current={at} />
            <p className="text-xs text-charcoal/70">Only the time changes, if every copy reads the same on the new day. If it would change (a visit, &ldquo;before your first day&rdquo; or fees), you&apos;ll be asked to review it instead.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={() => void move()} data-welcome-move-go>
                {busy ? "Changing…" : "Send at this time instead"}
              </button>
              <button type="button" className="btn-ghost min-h-[44px]" disabled={busy} onClick={() => setMoving(false)}>
                Keep current time
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2" data-welcome-scheduled-actions>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setMoving(true)} data-welcome-change-time>
              Change time
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setConfirm("drafts")} data-welcome-return-drafts>
              Return to drafts
            </button>
            <button type="button" className="btn-ghost min-h-[44px] text-status-action" disabled={busy} onClick={() => setConfirm("edit")} data-welcome-cancel-edit>
              Cancel schedule &amp; edit
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-welcome-scheduled-error>
            {error}
          </p>
        )}
      </section>
      <section className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4">
        <h3 className="text-sm font-semibold text-charcoal">What each person gets</h3>
        {copies === null ? (
          <p className="mt-2 text-sm text-charcoal/70">Building each copy as it will read on the day…</p>
        ) : copies.length === 0 ? null : (
          <>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm" data-welcome-scheduled-copies>
              {copies.map((c) => (
                <li key={c.key} data-welcome-scheduled-copy={c.key} data-same={c.same ? "1" : "0"}>
                  <span className="font-medium">{c.name}</span> · {c.email}
                  <span className="block text-xs text-charcoal/70">
                    About {c.about} · {c.fees ? "with weekly fees" : "no fees"}
                    {c.same ? "" : " · differs from what was approved"}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <CopyPreview copies={copies} label={`on ${formatNzDateTime(at).split(",")[0]}`} />
            </div>
          </>
        )}
      </section>
      {confirm && (
        <Modal open onClose={() => (busy ? undefined : setConfirm(null))} title={confirm === "drafts" ? "Return to drafts?" : "Cancel the schedule and edit?"}>
          <div className="flex flex-col gap-4 text-sm text-charcoal" data-welcome-confirm-cancel={confirm}>
            <p>
              It won&apos;t send at {formatNzDateTime(at)}. All {copiesWord(count)} come off the schedule together and it becomes a draft again.
              {confirm === "edit" ? " The draft opens so you can change it." : ""} Sending it later needs a fresh review and approval.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setConfirm(null)} autoFocus data-welcome-keep-scheduled>
                Keep scheduled
              </button>
              <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={() => void cancel(confirm)} data-welcome-confirm-go>
                {busy ? "Cancelling…" : confirm === "drafts" ? "Return to drafts" : "Cancel schedule & edit"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
