"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { addDays } from "@/lib/utils";
import {
  AVAILABILITY_WEEKDAYS,
  draftFromAvailability,
  fieldsFromDraft,
  mondayOf,
  type AvailabilityDraft,
  type DayMode,
  type WeekNo,
  type Weekday,
} from "@/lib/staff-availability";
import type { StaffAvailability } from "@/lib/types";

export type SaveAvailability = (draft: AvailabilityDraft) => Promise<{ ok: true } | { ok: false; error: string }>;

const MODE_LABEL: Record<DayMode, string> = {
  times: "Available",
  open_close: "Can open or close",
  unavailable: "Not available",
};

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};

/** A person's regular availability — when they're usually free to work,
 * kept separate from contracted hours and from the roster itself. Saving
 * never creates, changes or removes a shift.
 *
 * "Repeats every 2 weeks" shows Week 1 and Week 2 side by side. Week 1 is
 * fixed to a Monday and the pattern counts whole weeks from it, so holidays
 * and closures don't reset it. Each day is Not available, Available
 * (from–to: the earliest start and latest finish), or Can open or close
 * (either duty on the centre's hours for that date, not both). */
export function StaffAvailabilityForm({
  availability,
  onSave,
  onDone,
  onCancel,
  fortnightlyReady = true,
  today,
}: {
  availability: StaffAvailability | null;
  onSave: SaveAvailability;
  /** Called after a successful save (e.g. to close an inline editor). */
  onDone?: () => void;
  onCancel?: () => void;
  /** False until migration 0092 is applied. */
  fortnightlyReady?: boolean;
  /** NZ "YYYY-MM-DD", used to suggest a Week 1 Monday. */
  today?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState<AvailabilityDraft>(() => draftFromAvailability(availability));
  const [usual, setUsual] = useState({ start: "", end: "" });
  const [status, setStatus] = useState<{ tone: "idle" | "saving" | "saved" | "error"; text?: string }>({ tone: "idle" });

  const fortnightly = draft.repeatWeeks === 2;
  const weeks: WeekNo[] = fortnightly ? [1, 2] : [1];

  function setDay(week: WeekNo, day: Weekday, patch: Partial<{ mode: DayMode; start: string; end: string }>) {
    setDraft((d) => {
      const current = d.weeks[week][day];
      const next = { ...current, ...patch };
      if (patch.mode === "times" && !current.start && !current.end) {
        next.start = usual.start;
        next.end = usual.end;
      }
      return { ...d, weeks: { ...d.weeks, [week]: { ...d.weeks[week], [day]: next } } };
    });
    setStatus({ tone: "idle" });
  }

  function setRepeat(n: 1 | 2) {
    setDraft((d) => ({
      ...d,
      repeatWeeks: n,
      week1Starts: n === 2 && !d.week1Starts && today ? mondayOf(today) : d.week1Starts,
    }));
    setStatus({ tone: "idle" });
  }

  function applyUsual() {
    if (!usual.start || !usual.end) return;
    setDraft((d) => {
      const next = { ...d, weeks: { 1: { ...d.weeks[1] }, 2: { ...d.weeks[2] } } };
      for (const w of weeks)
        for (const { key } of AVAILABILITY_WEEKDAYS)
          if (next.weeks[w][key].mode === "times") next.weeks[w][key] = { mode: "times", start: usual.start, end: usual.end };
      return next;
    });
    setStatus({ tone: "idle" });
  }

  async function save() {
    const checked = fieldsFromDraft(draft);
    if ("error" in checked) return setStatus({ tone: "error", text: checked.error });
    setStatus({ tone: "saving" });
    try {
      const result = await onSave(draft);
      if (!result.ok) return setStatus({ tone: "error", text: result.error });
      setStatus({ tone: "saved", text: "Saved." });
      onDone?.();
    } catch {
      setStatus({ tone: "error", text: "Something went wrong saving availability." });
    }
  }

  const week1Valid = /^\d{4}-\d{2}-\d{2}$/.test(draft.week1Starts) && mondayOf(draft.week1Starts) === draft.week1Starts;

  return (
    <div className="flex flex-col gap-4" data-availability-form>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-charcoal">Repeats</legend>
        <div className="flex flex-wrap gap-2">
          {([1, 2] as const).map((n) => (
            <label
              key={n}
              className={cn(
                "flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm",
                draft.repeatWeeks === n ? "border-charcoal bg-lilac-50 font-medium text-charcoal" : "border-charcoal/15 bg-white text-charcoal",
                n === 2 && !fortnightlyReady && "cursor-not-allowed opacity-60"
              )}
            >
              <input
                type="radio"
                name={`${id}-repeat`}
                className="h-4 w-4 accent-charcoal"
                checked={draft.repeatWeeks === n}
                disabled={n === 2 && !fortnightlyReady}
                onChange={() => setRepeat(n)}
              />
              {n === 1 ? "Every week" : "Repeats every 2 weeks"}
            </label>
          ))}
        </div>
        {!fortnightlyReady && <p className="mt-1 text-xs text-charcoal/70">Fortnightly patterns and open-or-close days need the latest database update (migration 0092).</p>}
      </fieldset>

      {fortnightly && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-charcoal/10 bg-canvas p-3">
          <div>
            <label htmlFor={`${id}-week1`} className="mb-1.5 block text-sm font-medium text-charcoal">
              Week 1 starts (a Monday)
            </label>
            <input
              id={`${id}-week1`}
              type="date"
              className="input"
              value={draft.week1Starts}
              onChange={(e) => {
                setDraft((d) => ({ ...d, week1Starts: e.target.value }));
                setStatus({ tone: "idle" });
              }}
            />
          </div>
          <p className="max-w-sm text-xs text-charcoal/70" data-week-preview>
            {week1Valid ? (
              <>
                Counts whole weeks from {shortDate(draft.week1Starts)}, so closures and the new year don&apos;t reset it:{" "}
                {[0, 1, 2, 3].map((i) => `${shortDate(addDays(draft.week1Starts, i * 7))} Week ${(i % 2) + 1}`).join(" · ")}
              </>
            ) : draft.week1Starts ? (
              <span className="text-status-action">Choose a Monday.</span>
            ) : (
              "Choose the Monday of a Week 1."
            )}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-charcoal/10 bg-canvas p-3">
        <div>
          <p className="mb-1.5 block text-sm font-medium text-charcoal">Usual time</p>
          <div className="flex items-center gap-2">
            <input type="time" aria-label="Usual start time" className="input" value={usual.start} onChange={(e) => setUsual((u) => ({ ...u, start: e.target.value }))} />
            <span className="text-sm text-charcoal/70">to</span>
            <input type="time" aria-label="Usual finish time" className="input" value={usual.end} onChange={(e) => setUsual((u) => ({ ...u, end: e.target.value }))} />
          </div>
        </div>
        <button type="button" className="btn-secondary" onClick={applyUsual}>
          Apply to available days
        </button>
        <p className="max-w-xs text-xs text-charcoal/70">Fills every Available day. Change any day&apos;s own times afterwards.</p>
      </div>

      <div className={cn("grid gap-4", fortnightly && "lg:grid-cols-2")}>
        {weeks.map((w) => (
          <div key={w} className="overflow-hidden rounded-xl border border-charcoal/10" data-week={w}>
            <p className="border-b border-charcoal/10 bg-canvas px-3 py-2 text-sm font-semibold text-charcoal">
              {fortnightly ? `Week ${w}` : "Every week"}
              {fortnightly && week1Valid && (
                <span className="ml-1.5 font-normal text-charcoal/70">· from {shortDate(addDays(draft.week1Starts, (w - 1) * 7))}</span>
              )}
            </p>
            <ul className="divide-y divide-charcoal/5">
              {AVAILABILITY_WEEKDAYS.map((d) => {
                const entry = draft.weeks[w][d.key];
                const label = `${d.label}${fortnightly ? `, week ${w}` : ""}`;
                return (
                  <li key={d.key} className="flex flex-wrap items-center gap-2 px-3 py-2" data-day={`w${w}_${d.key}`}>
                    <span className="w-24 shrink-0 text-sm font-medium text-charcoal">{d.label}</span>
                    <select
                      aria-label={`${label}: availability`}
                      className="input w-auto min-w-[10.5rem] py-1.5"
                      value={entry.mode}
                      onChange={(e) => setDay(w, d.key, { mode: e.target.value as DayMode })}
                    >
                      {(["unavailable", "times", "open_close"] as DayMode[]).map((m) => (
                        <option key={m} value={m} disabled={m === "open_close" && !fortnightlyReady}>
                          {MODE_LABEL[m]}
                        </option>
                      ))}
                    </select>
                    {entry.mode === "times" && (
                      <span className="flex items-center gap-1.5">
                        <input type="time" aria-label={`${label}: from`} className="input w-auto py-1.5" value={entry.start} onChange={(e) => setDay(w, d.key, { start: e.target.value })} />
                        <span className="text-sm text-charcoal/70">to</span>
                        <input type="time" aria-label={`${label}: latest finish`} className="input w-auto py-1.5" value={entry.end} onChange={(e) => setDay(w, d.key, { end: e.target.value })} />
                      </span>
                    )}
                    {entry.mode === "open_close" && <span className="text-xs text-charcoal/70">Opening or closing duty on the centre&apos;s hours that day, not both</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div>
        <label htmlFor={`${id}-notes`} className="mb-1.5 block text-sm font-medium text-charcoal">
          Notes
        </label>
        <textarea
          id={`${id}-notes`}
          className="input min-h-[60px]"
          placeholder="Anything else about this person's availability, e.g. a 2:30pm finish is fine too."
          value={draft.notes}
          onChange={(e) => {
            setDraft((d) => ({ ...d, notes: e.target.value }));
            setStatus({ tone: "idle" });
          }}
        />
      </div>

      <p className="text-xs text-charcoal/70">
        Times are the earliest start and latest finish. This is availability only: it doesn&apos;t create or change shifts. Approved leave and one-off time off still take priority.
      </p>

      {status.tone === "error" && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">
          {status.text}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <span aria-live="polite" className="text-sm text-charcoal/70">
          {status.tone === "saving" ? "Saving…" : status.tone === "saved" ? status.text : ""}
        </span>
        {onCancel && (
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" disabled={status.tone === "saving"} className="btn-primary" onClick={save} data-save-availability>
          {status.tone === "saving" ? "Saving…" : "Save availability"}
        </button>
      </div>
    </div>
  );
}
