"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { birthdayTooFar, suggestedTimes } from "@/lib/email/schedule";
import { fmtDate } from "@/lib/finance-format";
import { formatNzDateTime, nzLocalToUtc, nzParts, SCHEDULE_MAX_DAYS_AHEAD } from "@/lib/nz-time";
import { cn } from "@/lib/utils";

export type ScheduleOutcome = { success: true; label: string; at: string } | { success: false; error: string };

/** "Schedule send": Gmail-style suggested times or a custom New Zealand
 * date and time, then "Approve & schedule". What's being approved (the
 * recipients and the finished email) is shown first; scheduling is the
 * approval. */
export function ScheduleSendDialog({
  title = "Schedule send",
  summary,
  birthday = null,
  childName = null,
  current = null,
  findBirthday,
  onSchedule,
  onClose,
  timeOnly = false,
}: {
  /** "Change time" on an approved, scheduled email: only the time moves. */
  timeOnly?: boolean;
  title?: string;
  /** Who it's to and what it is, for the approval. */
  summary: React.ReactNode;
  /** A birthday reminder's date: its 8:00am is suggested first. */
  birthday?: string | null;
  childName?: string | null;
  /** Already scheduled for (rescheduling). */
  current?: string | null;
  /** Works out the birthday a one-person birthday email is for (from the
   * child's or staff member's date of birth). Found: 8:00am that day is
   * suggested and selected. */
  findBirthday?: () => Promise<{ date: string; name: string | null } | null>;
  onSchedule: (date: string, time: string) => Promise<ScheduleOutcome>;
  onClose: (scheduled?: { label: string; at: string }) => void;
}) {
  const [found, setFound] = useState<{ date: string; name: string | null } | null | undefined>(findBirthday ? undefined : null);
  useEffect(() => {
    if (!findBirthday) return;
    let live = true;
    findBirthday()
      .then((b) => live && setFound(b))
      .catch(() => live && setFound(null));
    return () => {
      live = false;
    };
    // Once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const bday = found?.date ?? birthday;
  const bdayName = found ? found.name : childName;
  const options = useMemo(() => suggestedTimes(new Date(), { birthday: bday, childName: bdayName }), [bday, bdayName]);
  const tooFar = useMemo(() => birthdayTooFar(new Date(), bday), [bday]);
  const start = current ? nzParts(current) : options[0] ? { date: options[0].date, time: options[0].time } : { date: nzParts(new Date(Date.now() + 86_400_000)).date, time: "08:00" };
  const [choice, setChoice] = useState<string>(current ? "custom" : options[0]?.key ?? "custom");
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  // The birthday arrived after opening: select it (unless rescheduling).
  useEffect(() => {
    if (found && !current && options.some((o) => o.key === "birthday")) setChoice("birthday");
  }, [found, current, options]);
  const loading = found === undefined;

  const picked = choice === "custom" ? { date, time } : options.find((o) => o.key === choice) ?? { date, time };
  const at = nzLocalToUtc(picked.date, picked.time);

  async function go() {
    setState({ busy: true, error: null });
    const res = await onSchedule(picked.date, picked.time);
    if (!res.success) return setState({ busy: false, error: res.error });
    onClose({ label: res.label, at: res.at });
  }

  return (
    <Modal open onClose={() => (state.busy ? undefined : onClose())} title={title}>
      <div className="flex flex-col gap-4 text-sm text-charcoal" data-schedule-dialog>
        <div className="rounded-xl bg-canvas px-4 py-3" data-schedule-summary>
          {summary}
        </div>
        {loading ? (
          <p className="text-charcoal/70" data-schedule-loading>
            Working out the best times…
          </p>
        ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">When should it send?</legend>
          {tooFar && (
            <p className="rounded-xl bg-lilac-50 px-3 py-2 text-xs" data-schedule-birthday-far>
              {bdayName ? `${bdayName}'s` : "The"} birthday is {fmtDate(bday!)}, more than {SCHEDULE_MAX_DAYS_AHEAD} days away. Emails can be scheduled up to {SCHEDULE_MAX_DAYS_AHEAD} days ahead, so schedule this from {fmtDate(tooFar)}, or pick a time below.
            </p>
          )}
          {options.map((o) => (
            <label key={o.key} className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2", choice === o.key ? "border-charcoal bg-lilac-50" : "border-charcoal/15 hover:bg-lilac-50")} data-schedule-option={o.key}>
              <span className="flex items-center gap-2">
                <input type="radio" name="schedule-when" className="accent-charcoal" checked={choice === o.key} onChange={() => setChoice(o.key)} />
                <span className="font-medium">{o.label}</span>
              </span>
              <span className="text-charcoal/70">{formatNzDateTime(o.at)}</span>
            </label>
          ))}
          <label className={cn("flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2", choice === "custom" ? "border-charcoal bg-lilac-50" : "border-charcoal/15 hover:bg-lilac-50")} data-schedule-option="custom">
            <input type="radio" name="schedule-when" className="accent-charcoal" checked={choice === "custom"} onChange={() => setChoice("custom")} />
            <span className="font-medium">Pick date and time</span>
          </label>
          {choice === "custom" && (
            <div className="flex flex-wrap items-end gap-3 pl-1">
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium">Date</span>
                <input type="date" className="input w-auto py-1.5" value={date} onChange={(e) => setDate(e.target.value)} data-schedule-date />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium">Time</span>
                <input type="time" step={300} className="input w-auto py-1.5" value={time} onChange={(e) => setTime(e.target.value)} data-schedule-time />
              </label>
            </div>
          )}
          <p className="text-xs text-charcoal/70">New Zealand time (daylight saving included). It sends within a minute of this time, even if nobody is logged in and every computer is off.</p>
        </fieldset>
        )}
        <p className="text-xs text-charcoal/70">
          {timeOnly
            ? "Only the time changes. The approved wording, people and attachments stay exactly as they are. It stays scheduled for the current time until this change is confirmed."
            : "Approving schedules it exactly as you've reviewed it. If anything changes before then (the wording, a photo or who it's to), it comes off the schedule until you approve it again."}
        </p>
        {state.error && (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
            {state.error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={state.busy} onClick={() => onClose()}>
            {timeOnly ? "Keep current time" : "Cancel"}
          </button>
          <button type="button" className="btn-primary" disabled={state.busy || !at || loading} onClick={() => void go()} data-schedule-confirm>
            {state.busy ? (timeOnly ? "Changing…" : "Scheduling…") : at ? (timeOnly ? `Send at ${formatNzDateTime(at)} instead` : `Approve & schedule for ${formatNzDateTime(at)}`) : "Choose a time"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** The "Scheduled for …" bar on a scheduled email, with Change time and Cancel. */
export function ScheduledBar({ at, byName, onChange, onCancel, busy }: { at: string; byName: string | null; onChange: () => void; onCancel: () => void; busy?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-ready/30 bg-status-readyBg px-4 py-3 text-sm text-charcoal" data-scheduled-bar>
      <p>
        <strong>Scheduled for {formatNzDateTime(at)}</strong>
        {byName ? ` · approved by ${byName}` : ""}. Changing anything takes it off the schedule until it&apos;s approved again.
      </p>
      <span className="flex gap-2">
        <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy} onClick={onChange} data-reschedule>
          Change time
        </button>
        <button type="button" className="btn-ghost px-3 py-1.5 text-status-action" disabled={busy} onClick={onCancel} data-cancel-schedule>
          Cancel schedule
        </button>
      </span>
    </div>
  );
}
