"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createStaffLeave, deleteStaffLeave, updateStaffLeave } from "@/lib/actions/calendar";
import { STAFF_LEAVE_TYPES, STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { isPhLeaveType } from "@/lib/public-holiday-leave";
import { PaidHoursField } from "@/components/roster/paid-hours-field";
import type { StaffLeave } from "@/lib/types";
import type { StaffLeaveType } from "@/lib/supabase/database.types";

const HINT: Partial<Record<StaffLeaveType, string>> = {
  other: "Time off without saying what kind. It isn't counted as paid or unpaid, so choose Annual, Sick or Unpaid if it affects their pay.",
  stat_taken: "A public holiday off on pay, on a day they'd otherwise work. Counts as paid hours, never as hours worked or towards ratios, and never comes off annual or sick leave.",
  alt_taken: "A day in lieu for working a public holiday. Paid, and never comes off annual or sick leave.",
  ph_worked: "Hours worked on a public holiday. They stay on the roster; Smartly pays at least time and a half, and an alternative holiday if it was a day they'd otherwise work.",
};

/** Roster cell → Leave: add leave for this person and date, or change or
 * remove leave already there. The same leave records as Leave &
 * availability and the Calendar. */
export function RosterLeaveForm({ staffId, date, existing, onDone }: { staffId: string; date: string; existing: StaffLeave | null; onDone: () => void }) {
  const router = useRouter();
  const [type, setType] = useState<StaffLeaveType>(existing?.leave_type ?? "annual");
  const [end, setEnd] = useState(existing?.end_date ?? date);
  const [hours, setHours] = useState(existing?.paid_hours ? String(existing.paid_hours) : "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmShift, setConfirmShift] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [pending, startT] = useTransition();
  const start = existing?.start_date ?? date;
  const ph = isPhLeaveType(type);

  const save = (confirmed: boolean) => {
    setError(null);
    startT(async () => {
      const paid = ph ? (hours === "" ? null : Number(hours)) : null;
      const r = existing
        ? await updateStaffLeave(existing.id, { leave_type: type, start_date: start, end_date: ph ? start : end, paid_hours: paid, notes: notes.trim() || null }, { confirmShift: confirmed })
        : await (async () => {
            const fd = new FormData();
            fd.set("staff_id", staffId);
            fd.set("leave_type", type);
            fd.set("status", "approved");
            fd.set("start_date", start);
            fd.set("end_date", ph ? start : end);
            if (ph) fd.set("paid_hours", hours);
            fd.set("notes", notes);
            if (confirmed) fd.set("confirm_shift", "1");
            return createStaffLeave(fd);
          })();
      if (!r.success) {
        if (r.confirmShift) return setConfirmShift(r.error);
        return setError(r.error);
      }
      setConfirmShift(null);
      router.refresh();
      onDone();
    });
  };

  return (
    <form
      className="flex flex-1 flex-col gap-4"
      data-roster-leave-form
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      <div>
        <label className="label" htmlFor="roster_leave_type">
          Leave type
        </label>
        <select id="roster_leave_type" className="input" value={type} onChange={(e) => { setType(e.target.value as StaffLeaveType); setConfirmShift(null); }}>
          {STAFF_LEAVE_TYPES.map((t) => (
            <option key={t} value={t}>
              {STAFF_LEAVE_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        {HINT[type] && <p className="mt-1 text-xs text-charcoal/60">{HINT[type]}</p>}
      </div>

      {ph ? (
        <PaidHoursField staffId={staffId} date={start} type={type as "stat_taken" | "alt_taken" | "ph_worked"} value={hours} onChange={setHours} id="roster_paid_hours" />
      ) : (
        <div>
          <label className="label" htmlFor="roster_leave_end">
            Last day
          </label>
          <input id="roster_leave_end" type="date" className="input" min={start} value={end} onChange={(e) => setEnd(e.target.value)} required />
        </div>
      )}

      <div>
        <label className="label" htmlFor="roster_leave_notes">
          Notes
        </label>
        <textarea id="roster_leave_notes" className="input min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional — shown on Calendar and Roster" />
      </div>

      {confirmShift && (
        <div className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal" role="alert" data-roster-leave-shift-warning>
          <p>{confirmShift}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn-secondary px-3 py-1" disabled={pending} onClick={() => save(true)} data-roster-leave-save-anyway>
              Save anyway
            </button>
            <button type="button" className="btn-ghost px-2 py-1" onClick={() => setConfirmShift(null)}>
              Go back
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action" role="alert" data-roster-leave-error>
          {error}
        </p>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        {existing ? (
          confirmRemove ? (
            <span className="flex items-center gap-2 text-sm">
              Remove this leave?
              <button
                type="button"
                className="btn-ghost px-2 py-1 text-status-action"
                disabled={pending}
                data-roster-leave-remove-yes
                onClick={() =>
                  startT(async () => {
                    const r = await deleteStaffLeave(existing.id);
                    if (!r.success) return setError(r.error);
                    router.refresh();
                    onDone();
                  })
                }
              >
                Yes, remove
              </button>
            </span>
          ) : (
            <button type="button" className="btn-ghost text-status-action hover:bg-status-actionBg" onClick={() => setConfirmRemove(true)} data-roster-leave-remove>
              Remove leave
            </button>
          )
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button type="button" onClick={onDone} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={pending} className="btn-primary" data-roster-leave-save>
            {pending ? "Saving…" : existing ? "Save" : "Add leave"}
          </button>
        </div>
      </div>
    </form>
  );
}
