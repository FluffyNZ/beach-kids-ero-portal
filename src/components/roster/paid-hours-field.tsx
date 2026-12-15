"use client";

import { useEffect, useState } from "react";
import { suggestLeaveHours } from "@/lib/actions/public-holiday-leave";
import type { PhLeaveType } from "@/lib/public-holiday-leave";

/** Paid hours for a Statutory or Alternative Holiday Taken day (hours
 * worked for Public Holiday Worked), with a suggestion from the person's
 * usual hours or recent shifts. The suggestion fills an empty box; it's
 * always the manager's figure that's saved. */
export function PaidHoursField({
  staffId,
  date,
  type,
  value,
  onChange,
  id = "paid_hours",
}: {
  staffId: string;
  date: string;
  type: PhLeaveType;
  value: string;
  onChange: (v: string) => void;
  id?: string;
}) {
  const [suggestion, setSuggestion] = useState<{ hours: number | null; basis: string } | null>(null);

  useEffect(() => {
    let live = true;
    setSuggestion(null);
    if (!staffId || !date || type === "ph_worked") return;
    suggestLeaveHours(staffId, date)
      .then((s) => {
        if (!live) return;
        setSuggestion(s);
        if (s.hours !== null && value === "") onChange(String(s.hours));
      })
      .catch(() => live && setSuggestion({ hours: null, basis: "Couldn't work out a suggestion. Enter the hours." }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staffId, date, type]);

  return (
    <div data-paid-hours>
      <label className="label" htmlFor={id}>
        {type === "ph_worked" ? "Hours worked" : "Paid hours"}
      </label>
      <div className="flex items-center gap-2">
        <input id={id} name="paid_hours" type="number" inputMode="decimal" min="0.25" max="24" step="0.25" required className="input w-28" value={value} onChange={(e) => onChange(e.target.value)} />
        {suggestion?.hours !== null && suggestion?.hours !== undefined && String(suggestion.hours) !== value && (
          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => onChange(String(suggestion.hours))} data-paid-hours-use>
            Use {suggestion.hours}
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-charcoal/60" data-paid-hours-basis>
        {type === "ph_worked"
          ? "The hours actually worked on the public holiday. Smartly pays at least time and a half."
          : suggestion
            ? `Suggested: ${suggestion.basis}`
            : "Working out the usual hours…"}
      </p>
    </div>
  );
}
