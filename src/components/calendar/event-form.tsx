"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { SaveStatus, useSaveState } from "@/components/ui/save-status";
import { createCentreEvent, updateCentreEvent } from "@/lib/actions/calendar";
import { CENTRE_EVENT_CATEGORIES, type CentreEventCategory } from "@/lib/calendar/categories";
import { staffUpdateAllowed, validateCentreEvent, type CentreEventInput, type FieldErrors } from "@/lib/calendar/validate";
import { cn } from "@/lib/utils";
import type { CentreEvent } from "@/lib/calendar/types";

export type EventFormSeed = Partial<Pick<CentreEvent, "title" | "category" | "start_date">> & { start_date: string };

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-charcoal">
        {label}
      </label>
      {children}
      {hint && !error && <p className="mt-1.5 text-sm text-charcoal/70">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm font-medium text-status-action">
          {error}
        </p>
      )}
    </div>
  );
}

/** Add or edit a centre event. Checks run as you save, in the browser and
 * again on the server; nothing is sent to anyone. */
export function EventForm({
  editing,
  seed,
  christmasBreak,
  onClose,
  onSaved,
  onBookLeave,
}: {
  editing: CentreEvent | null;
  seed: EventFormSeed;
  christmasBreak: { start: string; end: string } | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onBookLeave: () => void;
}) {
  const save = useSaveState();
  const [title, setTitle] = useState(editing?.title ?? seed.title ?? "");
  // Reduced hours are chosen inside "Centre closure" (Closed all day / Open
  // reduced hours), so the category list shows them as a closure.
  const initialCategory = editing?.category ?? seed.category ?? "event";
  const [category, setCategory] = useState<CentreEventCategory>(initialCategory === "reduced_hours" ? "closure" : initialCategory);
  const [closureMode, setClosureMode] = useState<"closed" | "reduced" | "part">(
    initialCategory === "reduced_hours" ? "reduced" : editing?.category === "closure" && !editing.all_day ? "part" : "closed"
  );
  // "Closed part of the day" is only offered for an existing early-closing
  // entry, so it can still be edited; new ones use the two main choices.
  const offerPartDay = editing?.category === "closure" && !editing.all_day;
  const [startDate, setStartDate] = useState(editing?.start_date ?? seed.start_date);
  const [multiDay, setMultiDay] = useState(Boolean(editing && editing.end_date !== editing.start_date));
  const [endDate, setEndDate] = useState(editing?.end_date ?? seed.start_date);
  const [allDay, setAllDay] = useState(editing?.all_day ?? true);
  const [startTime, setStartTime] = useState(editing?.start_time?.slice(0, 5) ?? "");
  const [endTime, setEndTime] = useState(editing?.end_time?.slice(0, 5) ?? "");
  const [location, setLocation] = useState(editing?.location ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [forStaff, setForStaff] = useState(Boolean(editing?.staff_update));
  const [staffTitle, setStaffTitle] = useState(editing?.staff_update_title ?? "");
  const [staffNote, setStaffNote] = useState(editing?.staff_update_note ?? "");
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});

  // Reduced hours are always opening times, never "all day".
  const isClosure = category === "closure";
  const isReduced = isClosure && closureMode === "reduced";
  const isPartDay = isClosure && closureMode === "part";
  const timed = isClosure ? closureMode !== "closed" : !allDay;
  const input: CentreEventInput = {
    title,
    category: isReduced ? "reduced_hours" : category,
    startDate,
    endDate: multiDay ? endDate : startDate,
    allDay: !timed,
    startTime: timed ? startTime || null : null,
    endTime: timed ? endTime || null : null,
    location: location || null,
    notes: notes || null,
    ...(forStaff && staffUpdateAllowed(category) ? { staffUpdate: { title: staffTitle, note: staffNote } } : editing?.staff_update ? { staffUpdate: null } : {}),
  };
  // After the first save attempt, problems are re-checked as you type, so a
  // message disappears as soon as the field is fixed.
  const errors: FieldErrors = submitted ? { ...serverErrors, ...validateCentreEvent(input) } : {};
  const dirty = () => {
    setServerErrors({});
    save.markDirty();
  };
  const overlapsChristmas =
    category === "closure" && christmasBreak && input.startDate <= christmasBreak.end && input.endDate >= christmasBreak.start;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    const local = validateCentreEvent(input);
    if (Object.keys(local).length > 0) {
      save.setState("error");
      save.setError("Check the highlighted fields.");
      return;
    }
    let message = "";
    const ok = await save.run(async () => {
      const res = editing ? await updateCentreEvent(editing.id, input) : await createCentreEvent(input);
      if (!res.success) {
        setServerErrors(res.fieldErrors ?? {});
        throw new Error(res.error);
      }
      message = editing ? `Saved changes to “${input.title.trim()}”.` : `Added “${input.title.trim()}”.`;
    });
    if (ok) onSaved(message);
  }

  const inputClass = (field: keyof FieldErrors) => cn("input", errors[field] && "border-status-action focus:border-status-action");
  const described = (field: keyof FieldErrors) => (errors[field] ? { "aria-invalid": true, "aria-describedby": `ev-${field}-error` } : {});

  return (
    <Modal open onClose={onClose} title={editing ? "Edit event" : "Add event"} size="lg">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field id="ev-title" label="Title" error={errors.title}>
          <input id="ev-title" className={inputClass("title")} value={title} maxLength={120} autoFocus onChange={(e) => { setTitle(e.target.value); dirty(); }} {...described("title")} />
        </Field>

        <Field id="ev-category" label="Category" error={errors.category} hint={CENTRE_EVENT_CATEGORIES.find((c) => c.value === category)?.hint}>
          <select id="ev-category" className={inputClass("category")} value={category} onChange={(e) => { setCategory(e.target.value as CentreEventCategory); dirty(); }}>
            {CENTRE_EVENT_CATEGORIES.filter((c) => c.value !== "reduced_hours").map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>

        {isClosure && (
          <fieldset className="-mt-1 flex flex-col gap-2 rounded-xl border border-charcoal/10 p-3.5">
            <legend className="px-1 text-sm font-medium text-charcoal">On these days the centre is</legend>
            {(
              [
                ["closed", "Closed all day", "No children or staff on site."],
                ["reduced", "Open reduced hours", "Enter the opening and closing time."],
                ...(offerPartDay || closureMode === "part" ? ([["part", "Closed part of the day", "Closed between the times entered, e.g. closing early at 12pm."]] as const) : []),
              ] as const
            ).map(([value, label, help]) => (
              <label key={value} className="flex cursor-pointer items-start gap-2.5 text-sm text-charcoal">
                <input
                  type="radio"
                  name="closure-mode"
                  value={value}
                  className="mt-0.5 h-4 w-4 accent-charcoal"
                  checked={closureMode === value}
                  onChange={() => {
                    setClosureMode(value);
                    dirty();
                  }}
                />
                <span>
                  <span className="font-medium">{label}</span>
                  <span className="block text-charcoal/70">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {!editing && (
          <p className="-mt-2 text-sm text-charcoal/70">
            Booking staff leave instead?{" "}
            <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={onBookLeave}>
              Use the leave form
            </button>
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="ev-startDate" label={multiDay ? "Starts" : "Date"} error={errors.startDate}>
            <input
              id="ev-startDate"
              type="date"
              className={inputClass("startDate")}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (!multiDay || endDate < e.target.value) setEndDate(e.target.value);
                dirty();
              }}
              {...described("startDate")}
            />
          </Field>
          {multiDay && (
            <Field id="ev-endDate" label="Ends" error={errors.endDate}>
              <input id="ev-endDate" type="date" className={inputClass("endDate")} value={endDate} min={startDate} onChange={(e) => { setEndDate(e.target.value); dirty(); }} {...described("endDate")} />
            </Field>
          )}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="flex items-center gap-2 text-sm text-charcoal">
            <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={multiDay} onChange={(e) => { setMultiDay(e.target.checked); dirty(); }} />
            Runs over more than one day
          </label>
          {!isClosure && (
            <label className="flex items-center gap-2 text-sm text-charcoal">
              <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={allDay} onChange={(e) => { setAllDay(e.target.checked); dirty(); }} />
              All day
            </label>
          )}
        </div>

        {timed && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field id="ev-startTime" label={isReduced ? "Opens" : isPartDay ? "Closes at" : "Start time"} error={errors.startTime}>
              <input id="ev-startTime" type="time" className={inputClass("startTime")} value={startTime} onChange={(e) => { setStartTime(e.target.value); dirty(); }} {...described("startTime")} />
            </Field>
            <Field id="ev-endTime" label={isReduced ? "Closes" : isPartDay ? "Reopens at (optional)" : "End time (optional)"} error={errors.endTime}>
              <input id="ev-endTime" type="time" className={inputClass("endTime")} value={endTime} onChange={(e) => { setEndTime(e.target.value); dirty(); }} {...described("endTime")} />
            </Field>
          </div>
        )}
        {isReduced && (
          <p className="-mt-1 text-sm text-charcoal/70">
            The centre is open only between these times on {multiDay ? "every day from the start to the end date" : "this day"}. Weekends and public holidays stay closed.
          </p>
        )}
        {isPartDay && (
          <p className="-mt-1 text-sm text-charcoal/70">
            The centre is closed from the first time{endTime ? " until the second" : " for the rest of the day"}. For shorter opening hours, choose Open reduced hours instead.
          </p>
        )}
        <p className="-mt-1 text-sm text-charcoal/70">Dates and times are New Zealand time.</p>

        <Field id="ev-location" label="Location (optional)" error={errors.location}>
          <input id="ev-location" className={inputClass("location")} value={location} maxLength={200} onChange={(e) => { setLocation(e.target.value); dirty(); }} {...described("location")} />
        </Field>
        <Field id="ev-notes" label="Notes (optional)" error={errors.notes} hint="For staff. Notes are never used in social posts.">
          <textarea id="ev-notes" className={cn(inputClass("notes"), "min-h-[90px]")} value={notes} maxLength={2000} onChange={(e) => { setNotes(e.target.value); dirty(); }} {...described("notes")} />
        </Field>

        {overlapsChristmas && (
          <p className="rounded-xl bg-status-attentionBg px-3.5 py-2.5 text-sm text-charcoal">
            This overlaps the Christmas break already recorded in Marketing settings. Saving it as a centre closure will show this event instead of that one.
          </p>
        )}
        {staffUpdateAllowed(category) ? (
          <fieldset className="flex flex-col gap-3 rounded-xl border border-charcoal/10 p-3.5" data-staff-update-event>
            <legend className="sr-only">Monthly staff update</legend>
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-charcoal">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-charcoal" checked={forStaff} onChange={(e) => { setForStaff(e.target.checked); dirty(); }} />
              <span>
                <span className="font-medium">Include in monthly staff update</span>
                <span className="block text-charcoal/70">It&apos;s suggested in that month&apos;s draft. The notes above are never shared.</span>
              </span>
            </label>
            {forStaff && (
              <>
                <Field id="ev-staffTitle" label="What staff see (optional)" hint="Leave it empty to use the event's title. Never name a child or family.">
                  <input id="ev-staffTitle" className="input" maxLength={120} placeholder={title} value={staffTitle} onChange={(e) => { setStaffTitle(e.target.value); dirty(); }} />
                </Field>
                <Field id="ev-staffNote" label="A short note for staff (optional)">
                  <textarea id="ev-staffNote" className="input min-h-[60px]" maxLength={400} value={staffNote} onChange={(e) => { setStaffNote(e.target.value); dirty(); }} />
                </Field>
              </>
            )}
            {errors.staffUpdate && <p role="alert" className="text-sm font-medium text-status-action">{errors.staffUpdate}</p>}
          </fieldset>
        ) : (
          <p className="text-sm text-charcoal/70">Events marked Other stay out of the monthly staff update.</p>
        )}

        {save.error && !(save.error === "Check the highlighted fields." && Object.keys(errors).length === 0) && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
            {save.error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/10 pt-4">
          <SaveStatus state={save.state} />
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn-secondary whitespace-nowrap" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary whitespace-nowrap" disabled={save.state === "saving"}>
              {editing ? "Save changes" : "Save event"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
