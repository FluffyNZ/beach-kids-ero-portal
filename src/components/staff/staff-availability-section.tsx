"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EditIcon, CalendarIcon, ChevronRightIcon } from "@/components/icons";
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

  // The Overview's "Edit availability" opens the editor on arrival.
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent).detail === "availability" && setEditing(true);
    window.addEventListener("staff-profile-edit", on);
    return () => window.removeEventListener("staff-profile-edit", on);
  }, []);

  const handleSave: SaveAvailability = async (draft) => {
    const result = await onSave(draft);
    if (result.ok) startTransition(() => router.refresh());
    return result;
  };

  return (
    <section id="panel-availability" className="scroll-mt-6 rounded-[1.25rem] border border-charcoal/10 bg-white" aria-labelledby="availability-heading">
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6">
        <div>
          <h2 id="availability-heading" className="text-lg font-semibold text-charcoal">
            Usual availability
          </h2>
          <p className="text-sm text-charcoal/70">
            {availability
              ? fortnightly
                ? "Week 1 and Week 2 alternate · not the roster"
                : `Available ${availableDays} ${availableDays === 1 ? "day" : "days"} a week · not the roster`
              : "When they're usually free to work · not the roster"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing((e) => !e)}
          aria-expanded={editing}
          className="btn-secondary min-h-[40px] shrink-0 px-3 py-1.5 text-sm"
          data-availability-edit
        >
          {!editing && <EditIcon className="h-4 w-4" />}
          {editing ? "Close editor" : availability ? "Edit" : "Add availability"}
        </button>
      </div>
      {editing ? (
        <div className="border-t border-charcoal/10 px-5 py-4 sm:px-6">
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
          {availability && (
            <p className="mx-5 mb-3 flex items-center gap-2 rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-lilac-700 sm:mx-6" data-repeats>
              <CalendarIcon className="h-4 w-4" />
              {fortnightly ? "Repeats every 2 weeks" : "Repeats weekly"}
            </p>
          )}
          {!availability && <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70 sm:px-6">No availability has been recorded yet.</p>}
          <AvailabilitySummary availability={availability} today={today} className={fortnightly ? "pt-1" : undefined} />
          {(availability?.notes || availability?.updated_at) && (
            <div className="border-t border-charcoal/10 px-5 py-3 text-sm sm:px-6">
              {availability?.notes && <p className="text-charcoal">{availability.notes}</p>}
              {availability?.updated_at && <p className="mt-0.5 text-xs text-charcoal/70">Last updated {formatNzDate(availability.updated_at)}</p>}
            </div>
          )}
          {availability && !fortnightly && fortnightlyReady && (
            <div className="border-t border-charcoal/10 px-5 py-3.5 sm:px-6">
              <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-lilac-700 hover:underline max-sm:min-h-[44px]" onClick={() => setEditing(true)} data-two-week>
                Set a two-week pattern
                <ChevronRightIcon className="h-4 w-4" />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
