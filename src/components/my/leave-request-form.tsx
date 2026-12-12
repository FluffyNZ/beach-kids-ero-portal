"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestMyLeave } from "@/lib/actions/my-leave";
import { MAX_LEAVE_NOTE, MY_LEAVE_TYPES, checkLeaveRequest, leaveDatesLabel, weekdaysIn } from "@/lib/my/day";

/** Ask for leave. Nothing is approved here — it goes to a manager. */
export function LeaveRequestForm({ today }: { today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [type, setType] = useState<string>("annual");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const complete = Boolean(start && (end || start));
  const lastDay = end || start;
  const days = complete && lastDay >= start ? weekdaysIn(start, lastDay) : 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSent(null);
    const problem = checkLeaveRequest({ start, end: lastDay, type, today, note });
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await requestMyLeave({ start, end: lastDay, type, note });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSent(`Request sent for ${leaveDatesLabel(start, lastDay)}. Your manager will approve or decline it.`);
      setStart("");
      setEnd("");
      setNote("");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="card flex flex-col gap-4 p-4" aria-labelledby="leave-form-title" noValidate>
      <h2 id="leave-form-title" className="text-base font-semibold text-charcoal">
        Ask for leave
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="leave-type" className="label">
            Kind of leave
          </label>
          <select id="leave-type" className="input mt-1 min-h-[44px]" value={type} onChange={(e) => setType(e.target.value)}>
            {MY_LEAVE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="leave-start" className="label">
            First day
          </label>
          <input
            id="leave-start"
            type="date"
            className="input mt-1 min-h-[44px]"
            min={today}
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              if (end && e.target.value > end) setEnd(e.target.value);
            }}
            required
          />
        </div>
        <div>
          <label htmlFor="leave-end" className="label">
            Last day
          </label>
          <input id="leave-end" type="date" className="input mt-1 min-h-[44px]" min={start || today} value={end} onChange={(e) => setEnd(e.target.value)} aria-describedby="leave-end-hint" />
          <p id="leave-end-hint" className="mt-1 text-xs text-charcoal/70">
            Leave blank for one day.
          </p>
        </div>
      </div>
      <div>
        <label htmlFor="leave-note" className="label">
          Note for your manager <span className="font-normal text-charcoal/70">(optional)</span>
        </label>
        <textarea id="leave-note" className="input mt-1" rows={2} maxLength={MAX_LEAVE_NOTE} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {days > 0 && (
        <p className="text-sm text-charcoal/70">
          {leaveDatesLabel(start, lastDay)} — {days} {days === 1 ? "weekday" : "weekdays"}.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {error}
        </p>
      )}
      {sent && (
        <p role="status" className="rounded-lg bg-status-readyBg px-3 py-2 text-sm text-charcoal">
          {sent}
        </p>
      )}
      <div>
        <button type="submit" className="btn-primary min-h-[44px]" disabled={pending}>
          {pending ? "Sending…" : "Send request"}
        </button>
      </div>
    </form>
  );
}
