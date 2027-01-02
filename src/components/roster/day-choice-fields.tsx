"use client";

import { DAY_CHOICES, type DayChoice, type DayDraft } from "@/lib/staff-availability";

/** One date's availability: the choice, and the hours when they're available. */
export function DayChoiceFields({
  label,
  value,
  onChange,
  choices = DAY_CHOICES,
  disabled = false,
  suggested,
}: {
  /** Named in each control's label, e.g. "Tuesday 5 January". */
  label: string;
  value: DayDraft;
  onChange: (next: DayDraft) => void;
  choices?: { value: DayChoice; label: string }[];
  disabled?: boolean;
  /** Hours to start from when "Available" is chosen. */
  suggested: { start: string; end: string };
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <select
        aria-label={`Availability for ${label}`}
        className="input min-h-[44px] text-base sm:w-auto sm:min-w-[11.5rem] sm:max-w-[15rem] sm:flex-1 sm:text-sm"
        value={value.choice}
        disabled={disabled}
        onChange={(e) => {
          const choice = e.target.value as DayChoice;
          onChange(choice === "available" ? { choice, start: value.start || suggested.start, end: value.end || suggested.end } : { ...value, choice });
        }}
      >
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      {value.choice === "available" && (
        <div className="flex items-center gap-2">
          <input type="time" aria-label={`Start on ${label}`} className="input min-h-[44px] min-w-0 flex-1 text-base px-2 sm:w-[8rem] sm:flex-none sm:text-sm" value={value.start} disabled={disabled} onChange={(e) => onChange({ ...value, start: e.target.value })} />
          <span className="text-sm text-charcoal/60">to</span>
          <input type="time" aria-label={`Finish on ${label}`} className="input min-h-[44px] min-w-0 flex-1 text-base px-2 sm:w-[8rem] sm:flex-none sm:text-sm" value={value.end} disabled={disabled} onChange={(e) => onChange({ ...value, end: e.target.value })} />
        </div>
      )}
    </div>
  );
}
