"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeOnCall, saveOnCall } from "@/lib/actions/on-call";
import { onCallProblem, type OnCall } from "@/lib/on-call";
import { checkShift, describeAvailability, type DayAvailability } from "@/lib/staff-availability";
import type { RosterShift, StaffLeave } from "@/lib/types";

/** Put someone on call for a day, or change or remove it. Opened from the
 * roster's On call row (choose the person) or the On call tab of their cell. */
export function OnCallForm({
  date,
  person,
  staff = [],
  existing,
  onCallIds,
  shifts,
  leave,
  closed,
  availabilityOf,
  onCallIn,
  onDone,
}: {
  date: string;
  /** Set when it's for one person; otherwise they're chosen from `staff`. */
  person: { id: string; full_name: string } | null;
  staff?: { id: string; full_name: string }[];
  existing: OnCall | null;
  /** People already on call that day. */
  onCallIds: string[];
  shifts: RosterShift[];
  leave: StaffLeave[];
  closed: boolean;
  availabilityOf: (staffId: string) => DayAvailability | null;
  /** Add the shift they're coming in for. Null once they have one. */
  onCallIn: (() => void) | null;
  onDone: () => void;
}) {
  const router = useRouter();
  const [staffId, setStaffId] = useState(person?.id ?? "");
  const [allDay, setAllDay] = useState(!existing?.start_time);
  const [start, setStart] = useState(existing?.start_time?.slice(0, 5) ?? "07:30");
  const [end, setEnd] = useState(existing?.end_time?.slice(0, 5) ?? "12:00");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const chosen = person ?? staff.find((p) => p.id === staffId) ?? null;
  const first = chosen?.full_name.split(" ")[0] ?? "";
  const times = { start: allDay ? null : start, end: allDay ? null : end };
  // Someone called in has a shift then already, so that isn't a problem to report while looking at it.
  const problem = chosen && !(existing && !onCallIn) ? onCallProblem({ staffId: chosen.id, name: first, date, ...times, shifts, leave, closed }) : null;
  const av = chosen ? availabilityOf(chosen.id) : null;
  const check = av && av.pattern.mode !== "not_recorded" && !allDay && start && end > start ? checkShift(av, start, end, first) : null;
  const advice = !av || problem ? null : allDay ? (av.pattern.mode === "unavailable" ? describeAvailability(av, first) : null) : check && check.level !== "ok" ? check.message : null;

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setError(null);
    startTransition(async () => {
      const result = await action().catch(() => ({ ok: false as const, error: "It couldn't be saved. Check your connection and try again." }));
      if (!result.ok) return setError(result.error);
      router.refresh();
      onDone();
    });
  };

  return (
    <form
      className="flex flex-1 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!chosen) return setError("Choose who's on call.");
        if (problem) return setError(problem);
        run(() => saveOnCall({ id: existing?.id ?? null, staffId: chosen.id, date, ...times, notes }));
      }}
      data-on-call-form
    >
      <p className="text-sm text-charcoal/70">On call doesn&apos;t count towards hours, wages or room cover. If they&apos;re called in, add their shift and that counts.</p>

      {!person && (
        <div>
          <label className="label" htmlFor="on_call_person">
            Who&apos;s on call?
          </label>
          <select id="on_call_person" className="input" value={staffId} onChange={(e) => { setStaffId(e.target.value); setError(null); }} autoFocus>
            <option value="">Choose a staff member…</option>
            {staff.map((p) => (
              <option key={p.id} value={p.id} disabled={onCallIds.includes(p.id)}>
                {p.full_name}
                {onCallIds.includes(p.id) ? " (already on call)" : ""}
              </option>
            ))}
          </select>
        </div>
      )}

      <fieldset>
        <legend className="label">When</legend>
        <div className="flex flex-col">
          {[true, false].map((v) => (
            <label key={String(v)} className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-charcoal">
              <input type="radio" name="on_call_when" className="h-4 w-4 accent-charcoal" checked={allDay === v} onChange={() => { setAllDay(v); setError(null); }} />
              {v ? "All day" : "Set times"}
            </label>
          ))}
        </div>
        {!allDay && (
          <div className="mt-1 grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="on_call_start">From</label>
              <input id="on_call_start" type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="on_call_end">To</label>
              <input id="on_call_end" type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} required />
            </div>
          </div>
        )}
      </fieldset>

      <div>
        <label className="label" htmlFor="on_call_notes">Note (optional)</label>
        <input id="on_call_notes" className="input" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} aria-describedby="on_call_notes_help" />
        <p id="on_call_notes_help" className="mt-1 text-xs text-charcoal/60">Staff can see this once the roster is approved.</p>
      </div>

      {advice && <p className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-status-attention" data-on-call-advice>{advice} You can still save this.</p>}
      {(error || problem) && <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action" data-on-call-error>{error ?? problem}</p>}

      {existing && onCallIn && (
        <button type="button" className="btn-secondary min-h-[44px] w-full justify-center" disabled={pending} onClick={onCallIn} data-call-in>
          Called in: add their shift
        </button>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        {existing ? (
          <button type="button" className="btn-ghost text-status-action hover:bg-status-actionBg" disabled={pending} onClick={() => run(() => removeOnCall(existing.id))} data-remove-on-call>
            Remove on call
          </button>
        ) : (
          <span />
        )}
        <button type="submit" className="btn-primary" disabled={pending || !chosen || Boolean(problem)} data-save-on-call>
          {pending ? "Saving…" : existing ? "Save" : "Put on call"}
        </button>
      </div>
    </form>
  );
}
