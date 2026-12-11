"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { setDayStatus } from "@/lib/actions/day-status";
import { DAY_STATUS_OPTIONS, isClosedKind, type DayStatus, type DayStatusKind } from "@/lib/day-status";
import { formatShortDate } from "@/lib/utils";
import { cn } from "@/lib/utils";

const HINT: Record<DayStatusKind, string> = {
  open: "Children are expected from their usual bookings.",
  reduced: "Open shorter hours. Children whose bookings overlap these hours are expected.",
  holiday: "Closed for a statutory holiday. No children expected.",
  closed: "The whole centre is closed. No children expected.",
};

const range = (a: string, b: string) => (a === b ? formatShortDate(a) : `${formatShortDate(a)} – ${formatShortDate(b)}`);

/** "Day status" for one date on the weekly roster. Saving changes the
 * Calendar entry for that date only — never bookings, shifts or leave. */
export function DayStatusDialog({
  status,
  weekdayLabel,
  defaultHours,
  rosteredNames,
  onClose,
  onSaved,
}: {
  status: DayStatus;
  weekdayLabel: string;
  /** The usual opening hours for this weekday (Settings), for Reduced hours. */
  defaultHours: { opens: string | null; closes: string | null };
  /** People with a shift saved on this date. */
  rosteredNames: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const [kind, setKind] = useState<DayStatusKind>(status.kind);
  const [reason, setReason] = useState(status.kind === "open" ? "" : status.reason ?? "");
  const [opens, setOpens] = useState(status.opens ?? defaultHours.opens ?? "08:30");
  const [closes, setCloses] = useState(status.closes ?? defaultHours.closes ?? "14:30");
  const [state, setState] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  const title = `${weekdayLabel} ${formatShortDate(status.date)}`;
  const records = status.records;

  async function save() {
    if (busy.current) return;
    busy.current = true;
    setState({ saving: true, error: null });
    const res = await setDayStatus({ date: status.date, kind, reason, opens: kind === "reduced" ? opens : null, closes: kind === "reduced" ? closes : null });
    busy.current = false;
    if (!res.success) return setState({ saving: false, error: res.error });
    setState({ saving: false, error: null });
    onSaved(res.message);
    router.refresh();
  }

  if (status.locked) {
    return (
      <Modal open onClose={onClose} title={title}>
        <div className="flex flex-col gap-4 text-sm text-charcoal" data-day-status-dialog={status.date}>
          {status.label && <p className="font-semibold">{status.label}</p>}
          {status.locked.kind === "public_holiday" ? (
            <p>
              {status.locked.name} is a New Zealand public holiday, so Earlydesk always treats the centre as closed. No children are expected, and any shifts that
              day are flagged for review.
            </p>
          ) : status.locked.kind === "christmas_break" ? (
            <p>
              This date is part of the Christmas break set in{" "}
              <Link href="/settings" className="font-medium text-lilac-700 underline underline-offset-2">
                Settings
              </Link>
              . Change the break dates there.
            </p>
          ) : (
            <p>
              {status.locked.message}{" "}
              <Link href={`/calendar?month=${status.date.slice(0, 7)}`} className="font-medium text-lilac-700 underline underline-offset-2">
                Open the Calendar
              </Link>
            </p>
          )}
          <div className="flex justify-end">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const closing = isClosedKind(kind);
  const unchanged = kind === status.kind && (kind === "open" || (reason.trim() || null) === (status.reason ?? null)) && (kind !== "reduced" || (opens === status.opens && closes === status.closes));

  return (
    <Modal open onClose={() => (state.saving ? undefined : onClose())} title={title}>
      <div className="flex flex-col gap-4 text-sm text-charcoal" data-day-status-dialog={status.date}>
        <fieldset>
          <legend className="mb-2 font-medium">Day status</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {DAY_STATUS_OPTIONS.map((o) => (
              <label
                key={o.value}
                className={cn(
                  "flex cursor-pointer flex-col gap-0.5 rounded-xl border px-3 py-2.5",
                  kind === o.value ? "border-charcoal bg-lilac-50" : "border-charcoal/15 hover:border-charcoal/30"
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" name="day-status" value={o.value} checked={kind === o.value} onChange={() => setKind(o.value)} className="accent-charcoal" />
                  {o.label}
                </span>
                <span className="pl-6 text-xs text-charcoal/70">{HINT[o.value]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind === "reduced" && (
          <div className="grid max-w-sm grid-cols-2 gap-3">
            <div>
              <label htmlFor="day-opens" className="mb-1.5 block font-medium">
                Opens
              </label>
              <input id="day-opens" type="time" className="input" value={opens} onChange={(e) => setOpens(e.target.value)} />
            </div>
            <div>
              <label htmlFor="day-closes" className="mb-1.5 block font-medium">
                Closes
              </label>
              <input id="day-closes" type="time" className="input" value={closes} onChange={(e) => setCloses(e.target.value)} />
            </div>
          </div>
        )}

        {kind !== "open" && (
          <div>
            <label htmlFor="day-reason" className="mb-1.5 block font-medium">
              Reason <span className="font-normal text-charcoal/60">(optional)</span>
            </label>
            <input id="day-reason" className="input" maxLength={60} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Christmas Eve" />
          </div>
        )}

        {records.length > 0 ? (
          <div className="rounded-xl bg-sand-50 px-3 py-2 text-xs text-charcoal/80" data-day-source>
            {records.map((r) => (
              <p key={r.id}>
                On the Calendar: “{r.title}” ({range(r.start_date, r.end_date)}).{" "}
                {r.start_date !== r.end_date
                  ? `Saving changes ${formatShortDate(status.date)} only; the other days stay as they are.`
                  : kind === "open"
                    ? "Choosing Open as usual removes this entry from the Calendar."
                    : "Saving updates this entry."}
              </p>
            ))}
          </div>
        ) : (
          kind !== "open" && <p className="text-xs text-charcoal/70">This adds the day to the Calendar, so fees, the Calendar and the roster all agree.</p>
        )}

        {closing && rosteredNames.length > 0 && (
          <p className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2" data-day-shift-warning>
            {rosteredNames.length === 1 ? "1 person is" : `${rosteredNames.length} people are`} rostered this day ({rosteredNames.join(", ")}). Their shifts are kept and flagged for you to
            review.
          </p>
        )}

        <p className="text-xs text-charcoal/60">Bookings, attendance, staff shifts, leave, payroll and invoices aren&apos;t changed.</p>

        {state.error && (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
            {state.error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={state.saving} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={state.saving || unchanged} onClick={() => void save()} data-save-day-status>
            {state.saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
