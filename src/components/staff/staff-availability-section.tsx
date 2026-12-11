"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/ui/panel";
import { StaffAvailabilityForm, type SaveAvailability } from "./staff-availability-form";
import { AvailabilitySummary } from "./availability-summary";
import { formatNzDate } from "@/lib/child-format";
import { AVAILABILITY_WEEKDAYS, isFortnightly, patternDay } from "@/lib/staff-availability";
import type { StaffAvailability } from "@/lib/types";

/** Regular availability — when this person is usually free to work, every
 * week or repeating every 2 weeks. Separate from contracted hours and from
 * the roster. Read-only by default, with Edit swapping in the form. With
 * nothing saved yet every day reads "Not recorded" rather than
 * "Not available". */
export function StaffAvailabilitySection({
  availability,
  onSave,
  fortnightlyReady = true,
  today,
}: {
  availability: StaffAvailability | null;
  onSave: SaveAvailability;
  fortnightlyReady?: boolean;
  today?: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const fortnightly = isFortnightly(availability);
  const availableDays = availability
    ? AVAILABILITY_WEEKDAYS.filter((d) => patternDay(availability, 1, d.key).mode === "times" || patternDay(availability, 1, d.key).mode === "open_close").length
    : 0;

  const handleSave: SaveAvailability = async (draft) => {
    const result = await onSave(draft);
    if (result.ok) startTransition(() => router.refresh());
    return result;
  };

  return (
    <Panel
      id="panel-availability"
      title={fortnightly ? "Availability · every 2 weeks" : "Weekly availability"}
      description={
        availability
          ? fortnightly
            ? "Week 1 and Week 2 alternate · not the roster"
            : `Available ${availableDays} ${availableDays === 1 ? "day" : "days"} a week · not the roster`
          : "When they're usually free to work · not the roster"
      }
      headerAction={
        <button
          type="button"
          onClick={() => setEditing((e) => !e)}
          aria-expanded={editing}
          className="shrink-0 rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
        >
          {editing ? "Close editor" : availability ? "Edit" : "Add availability"}
        </button>
      }
    >
      {editing ? (
        <div className="border-t border-charcoal/10 px-5 py-4">
          <StaffAvailabilityForm
            availability={availability}
            onSave={handleSave}
            onDone={() => setEditing(false)}
            onCancel={() => setEditing(false)}
            fortnightlyReady={fortnightlyReady}
            today={today}
          />
        </div>
      ) : (
        <>
          {!availability && <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">No availability has been recorded yet.</p>}
          <AvailabilitySummary availability={availability} today={today} className={fortnightly ? "pt-1" : undefined} />
          {(availability?.notes || availability?.updated_at) && (
            <div className="border-t border-charcoal/10 px-5 py-3 text-sm">
              {availability?.notes && <p className="text-charcoal">{availability.notes}</p>}
              {availability?.updated_at && <p className="mt-0.5 text-xs text-charcoal/70">Last updated {formatNzDate(availability.updated_at)}</p>}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
