"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addTimeAway, cancelTimeAway } from "@/lib/actions/time-away";
import { AWAY_REASON_LABEL, awayDatesLabel, weekdaysBetween, type AwayReason } from "@/lib/time-away";
import type { ChildAway } from "@/lib/data/time-away";
import { StatusPill } from "@/components/ui/status-pill";

/** Child profile → Bookings → Time away (0114). Planned absences, added
 * ahead of time. Bookings stay as they are and carry on afterwards. */
export function TimeAwayPanel({ childId, firstName, items, ready, today, canEdit }: { childId: string; firstName: string; items: ChildAway[]; ready: boolean; today: string; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState<AwayReason>("holiday");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startT] = useTransition();
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);

  const active = items.filter((i) => !i.cancelledAt && i.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  const past = items.filter((i) => !i.cancelledAt && i.end < today).slice(0, 5);
  const days = start && end && end >= start ? weekdaysBetween(start, end) : 0;

  if (!ready) return <p className="text-sm text-charcoal/70">Time away needs the latest database update (migration 0114).</p>;

  return (
    <div className="flex flex-col gap-4 text-sm" data-time-away>
      {active.length === 0 ? (
        <p className="text-charcoal/70" data-time-away-none>
          No time away planned.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-charcoal/10" data-time-away-list>
          {active.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5" data-time-away-item={a.id}>
              <span>
                <span className="block font-semibold text-charcoal">{awayDatesLabel(a.start, a.end)}</span>
                <span className="text-charcoal/70">
                  {AWAY_REASON_LABEL[a.reason]} · {weekdaysBetween(a.start, a.end)} {weekdaysBetween(a.start, a.end) === 1 ? "weekday" : "weekdays"}
                  {a.charge && (a.charge === "charge" ? " · Charge as booked" : " · No charge")}
                  {a.note ? ` · ${a.note}` : ""}
                </span>
              </span>
              <span className="flex items-center gap-2">
                {a.start <= today && <StatusPill tone="attention">Away now</StatusPill>}
                {canEdit && a.charge && <Link className="btn-ghost px-2 py-1" href={"/children/hours/absences?week=" + a.start}>View in Attendance</Link>}
                {canEdit && !a.charge &&
                  (confirmCancel === a.id ? (
                    <span className="flex items-center gap-2">
                      <span className="text-charcoal/70">Cancel this time away?</span>
                      <button
                        type="button"
                        className="btn-secondary px-3 py-1"
                        disabled={pending}
                        onClick={() =>
                          startT(async () => {
                            const r = await cancelTimeAway(childId, a.id);
                            if (!r.ok) setError(r.error);
                            setConfirmCancel(null);
                            router.refresh();
                          })
                        }
                        data-time-away-cancel-yes
                      >
                        Yes, cancel it
                      </button>
                      <button type="button" className="btn-ghost px-2 py-1" onClick={() => setConfirmCancel(null)}>
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn-ghost px-2 py-1 text-status-action" onClick={() => setConfirmCancel(a.id)} data-time-away-cancel>
                      Cancel
                    </button>
                  ))}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canEdit && !open && (
        <div>
          <button type="button" className="btn-secondary" onClick={() => setOpen(true)} data-time-away-add>
            Add time away
          </button>
        </div>
      )}

      {canEdit && open && (
        <form
          className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startT(async () => {
              const r = await addTimeAway(childId, { start, end, reason, note });
              if (!r.ok) return setError(r.error);
              setOpen(false);
              setStart("");
              setEnd("");
              setNote("");
              router.refresh();
            });
          }}
          data-time-away-form
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="font-medium">First day away</span>
              <input type="date" className="input" min={today} value={start} onChange={(e) => { setStart(e.target.value); if (!end || end < e.target.value) setEnd(e.target.value); }} required data-time-away-start />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Last day away</span>
              <input type="date" className="input" min={start || today} value={end} onChange={(e) => setEnd(e.target.value)} required data-time-away-end />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium">Reason</span>
              <select className="input" value={reason} onChange={(e) => setReason(e.target.value as AwayReason)} data-time-away-reason>
                {(Object.keys(AWAY_REASON_LABEL) as AwayReason[]).map((k) => (
                  <option key={k} value={k}>
                    {AWAY_REASON_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Note (optional)</span>
            <input className="input" maxLength={300} value={note} placeholder="For example: Family trip to Australia" onChange={(e) => setNote(e.target.value)} data-time-away-note />
          </label>
          {days > 0 && (
            <p className="text-charcoal/70" data-time-away-summary>
              {firstName} won&apos;t be expected for {days} {days === 1 ? "weekday" : "weekdays"}. Their bookings stay the same and carry on afterwards.
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-status-action/40 bg-status-actionBg px-3 py-2" data-time-away-error>
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setOpen(false); setError(null); }} disabled={pending}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={pending || !start || !end} data-time-away-save>
              {pending ? "Saving…" : "Add time away"}
            </button>
          </div>
        </form>
      )}

      {error && !open && (
        <p role="alert" className="text-status-action">
          {error}
        </p>
      )}

      <p className="text-xs text-charcoal/70">
        While away, {firstName} isn&apos;t counted on the roll, in ratios or on My day. Time away added here starts at 0 hours in Attendance. Once confirmed, those hours won’t be charged at an hourly rate; fixed weekly fees stay the same. To choose whether to charge for specific days, an admin can use Attendance → Planned absences.
      </p>

      {past.length > 0 && (
        <details className="text-charcoal/70">
          <summary className="cursor-pointer">Earlier time away</summary>
          <ul className="mt-1 list-disc pl-5">
            {past.map((a) => (
              <li key={a.id}>
                {awayDatesLabel(a.start, a.end)} · {AWAY_REASON_LABEL[a.reason]}{a.charge && (a.charge === "charge" ? " · Charge as booked" : " · No charge")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
