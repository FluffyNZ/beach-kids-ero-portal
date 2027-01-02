"use client";

import { useState, useTransition, type ReactNode } from "react";
import { saveRosterShift, deleteRosterShift } from "@/lib/actions/roster";
import { formatShortDate, formatTime } from "@/lib/utils";
import { CloseIcon } from "@/components/icons";
import type { RosterRoom, RosterShift } from "@/lib/types";
import { floatRoomIdOf, shiftActivity, shiftRooms, type ShiftRole } from "@/lib/roster-activity";
import { checkShift, clockTime, describeAvailability, type DayAvailability } from "@/lib/staff-availability";
import { OneDayAvailability } from "@/components/roster/one-day-availability";
import { RosterLeaveForm } from "@/components/roster/roster-leave-form";
import type { StaffLeave } from "@/lib/types";
import { formatHours, formatMoney, formatRate, previewShift, weekdayName, type CostPreviewContext } from "@/lib/staff-costs";
import { LockIcon } from "@/components/icons";

/** The brief's "clicking a cell opens a side panel, closing it returns the
 * roster to full width" — same docked-panel pattern already used for
 * invoice detail (see InvoiceDetailPanel): sticky on desktop beside a
 * shrinking grid, a full-screen sheet on mobile.
 *
 * Phase 1 only edits what roster_shifts already stores — room, start/end
 * time, and the notes field it already had but the old modal never
 * exposed. The person's availability for the date (regular pattern, with
 * approved leave and closures first) is shown above the times, and a shift
 * outside it is explained — never blocked, since the manager decides. */
export function RosterShiftPanel({
  onClose,
  weekStartDate,
  staffId,
  staffName,
  shiftDate,
  rooms,
  existingShift,
  defaultKind = "room",
  defaultRoomId = null,
  otherShiftsThatDay = [],
  availability = null,
  existingLeave = null,
  costPreview = null,
  oneOffReady = false,
  onWholeWeek,
  onArrangeCover = null,
  defaultTimes = null,
  onCallForm = null,
}: {
  onClose: () => void;
  weekStartDate: string;
  staffId: string;
  staffName: string;
  shiftDate: string;
  rooms: RosterRoom[];
  existingShift: RosterShift | null;
  /** For a new shift: what the section it was added from is for. */
  defaultKind?: "room" | ShiftRole;
  defaultRoomId?: string | null;
  /** This person's other shifts on the same day, shown so a second shift
   * can be fitted around them (the server refuses any overlap). */
  otherShiftsThatDay?: { start_time: string; end_time: string; label: string }[];
  /** This person's availability on shiftDate (lib/staff-availability). */
  availability?: DayAvailability | null;
  /** Leave already recorded that day, opened from its badge (0116). */
  existingLeave?: StaffLeave | null;
  /** Staff costs preview (admin login with Show costs on only). */
  costPreview?: CostPreviewContext | null;
  /** One-off availability can be recorded (migration 0164 is in place). */
  oneOffReady?: boolean;
  /** Opens Change availability for this person and week. */
  onWholeWeek?: () => void;
  /** Hand this shift to someone else, when a one-off change means they can't work it. */
  onArrangeCover?: (() => void) | null;
  /** Times for a new shift, when someone on call has been called in. */
  defaultTimes?: { start: string; end: string } | null;
  /** The On call tab, when on call can be recorded (0165). */
  onCallForm?: ReactNode;
}) {
  // A new cell: a shift or leave. A saved shift or leave opens as itself.
  const [mode, setMode] = useState<"shift" | "leave" | "on_call" | "availability">(existingLeave ? "leave" : "shift");
  const [oneDay, setOneDay] = useState(false);
  const [availabilitySaved, setAvailabilitySaved] = useState<string | null>(null);
  const floatRoomId = floatRoomIdOf(rooms);
  const roomChoices = shiftRooms(rooms);
  const existingActivity = existingShift ? shiftActivity(existingShift, floatRoomId) : null;
  // "room" = a shift in a room; Float, Admin and Event shifts have no room.
  const [kind, setKind] = useState<"room" | ShiftRole>(existingActivity ? existingActivity.kind : defaultKind);
  const [roomId, setRoomId] = useState(existingActivity?.kind === "room" ? existingActivity.roomId : defaultRoomId ?? "");
  // A float can record one room it covers for part of the shift.
  const [covering, setCovering] = useState(Boolean(existingShift?.cover_room_id));
  const [coverRoomId, setCoverRoomId] = useState(existingShift?.cover_room_id ?? "");
  const [coverStart, setCoverStart] = useState(existingShift?.cover_start?.slice(0, 5) ?? "");
  const [coverEnd, setCoverEnd] = useState(existingShift?.cover_end?.slice(0, 5) ?? "");
  // A second shift starts where the last one that day ended.
  const lastEnd = otherShiftsThatDay.length ? otherShiftsThatDay.map((s) => s.end_time.slice(0, 5)).reduce((a, b) => (b > a ? b : a)) : null;
  const [startTime, setStartTime] = useState(existingShift?.start_time.slice(0, 5) ?? defaultTimes?.start ?? lastEnd ?? "08:30");
  const [endTime, setEndTime] = useState(existingShift?.end_time.slice(0, 5) ?? defaultTimes?.end ?? (lastEnd && lastEnd >= "15:00" ? "17:00" : "15:00"));
  const [notes, setNotes] = useState(existingShift?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (kind === "room" && !roomId) {
      setError("Choose a room.");
      return;
    }
    if (endTime <= startTime) {
      setError("End time must be after the start time.");
      return;
    }
    const recordCover = kind === "float" && covering;
    if (recordCover) {
      if (!coverRoomId || !coverStart || !coverEnd) {
        setError("Choose the room and the times the float covers it, or untick it.");
        return;
      }
      if (coverEnd <= coverStart) {
        setError("The cover's end time must be after its start time.");
        return;
      }
      if (coverStart < startTime || coverEnd > endTime) {
        setError("The cover has to fall within the shift's own times.");
        return;
      }
    }
    startTransition(async () => {
      try {
        await saveRosterShift({
          shiftId: existingShift?.id ?? null,
          weekStartDate,
          staffId,
          shiftDate,
          roomId: kind === "room" ? roomId : null,
          role: kind === "room" ? null : kind,
          cover: recordCover ? { roomId: coverRoomId, start: coverStart, end: coverEnd } : null,
          startTime,
          endTime,
          notes: notes.trim() || null,
        });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save the shift.");
      }
    });
  }

  function handleClear() {
    if (!existingShift) return;
    setError(null);
    startTransition(async () => {
      try {
        await deleteRosterShift(existingShift.id);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not remove the shift.");
      }
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-charcoal/10 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-charcoal">{staffName}</h2>
          <p className="text-xs text-charcoal/50">
            {formatShortDate(shiftDate)}
            {!existingShift && otherShiftsThatDay.length > 0 ? " · another shift" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-lg p-1.5 text-charcoal/40 hover:bg-cream hover:text-charcoal"
          aria-label="Close"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      {!existingShift && !existingLeave && (
        <div className="flex gap-1 border-b border-charcoal/10 px-5 py-2" role="tablist" aria-label="What to add">
          {(["shift", "leave", "on_call", "availability"] as const).filter((m) => (m === "on_call" ? Boolean(onCallForm) : m === "availability" ? oneOffReady : true)).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={mode === m ? "btn-primary px-3 py-1 text-xs" : "btn-ghost px-3 py-1 text-xs"}
              data-cell-mode={m}
            >
              {m === "shift" ? "Shift" : m === "leave" ? "Leave" : m === "on_call" ? "On call" : "Availability"}
            </button>
          ))}
        </div>
      )}

      {mode === "leave" ? (
        <div className="flex flex-1 flex-col overflow-y-auto px-5 py-4">
          <RosterLeaveForm staffId={staffId} date={shiftDate} existing={existingLeave} onDone={onClose} />
        </div>
      ) : mode === "on_call" ? (
        <div className="flex flex-1 flex-col overflow-y-auto px-5 py-4">{onCallForm}</div>
      ) : mode === "availability" ? (
        <div className="flex flex-1 flex-col overflow-y-auto px-5 py-4">
          <OneDayAvailability
            staffId={staffId}
            staffName={staffName}
            weekStartDate={weekStartDate}
            date={shiftDate}
            onCancel={() => setMode("shift")}
            onWholeWeek={() => onWholeWeek?.()}
            onDone={(message) => {
              setAvailabilitySaved(message);
              setMode("shift");
            }}
          />
        </div>
      ) : (
      <form onSubmit={handleSave} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        {(availability && availability.pattern.mode !== "not_recorded") || availability?.leave || availability?.closed ? (
          <AvailabilityNote availability={availability!} firstName={staffName.split(" ")[0]} start={startTime} end={endTime} onTimes={(s, e) => { if (s) setStartTime(s); if (e) setEndTime(e); }}
            onThisDayOnly={oneOffReady && !oneDay ? () => { setAvailabilitySaved(null); setOneDay(true); } : null}
            onArrangeCover={onArrangeCover} />
        ) : null}
        {availabilitySaved && (
          <p role="status" className="rounded-lg bg-lilac-50 px-3 py-2 text-xs text-charcoal" data-availability-saved>
            {availabilitySaved}
          </p>
        )}
        {oneDay && (
          <OneDayAvailability
            staffId={staffId}
            staffName={staffName}
            weekStartDate={weekStartDate}
            date={shiftDate}
            shiftTimes={{ start: startTime, end: endTime }}
            onCancel={() => setOneDay(false)}
            onWholeWeek={() => onWholeWeek?.()}
            onDone={(message) => {
              setAvailabilitySaved(message);
              setOneDay(false);
            }}
          />
        )}
        {otherShiftsThatDay.length > 0 && (
          <div className="rounded-lg bg-sand-50 px-3 py-2 text-xs text-charcoal/70" data-other-shifts>
            Also rostered that day:{" "}
            {otherShiftsThatDay.map((s) => `${formatTime(s.start_time)}–${formatTime(s.end_time)} ${s.label}`).join(", ")}
          </div>
        )}
        <div>
          <label className="label" htmlFor="shift_kind">
            Shift type
          </label>
          <select id="shift_kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as "room" | ShiftRole)}>
            <option value="room">In a room</option>
            <option value="float">Float (no room)</option>
            <option value="admin">Admin (no room)</option>
            <option value="event">Event (no room)</option>
          </select>
          {kind !== "room" && (
            <p className="mt-1 text-xs text-charcoal/60">
              Counts towards their rostered hours, not towards any room&apos;s staffing — including their usual room.
            </p>
          )}
        </div>

        {kind === "room" && (
          <div>
            <label className="label" htmlFor="room">
              Room
            </label>
            <select id="room" className="input" value={roomId ?? ""} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">Choose a room…</option>
              {roomChoices.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {kind === "float" && (
          <div className="flex flex-col gap-2 rounded-lg border border-charcoal/10 p-3">
            <label className="flex items-center gap-2 text-sm text-charcoal">
              <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={covering} onChange={(e) => setCovering(e.target.checked)} />
              Covers a room for part of the shift
            </label>
            {covering && (
              <>
                <select aria-label="Room covered" id="cover_room" className="input" value={coverRoomId} onChange={(e) => setCoverRoomId(e.target.value)}>
                  <option value="">Choose the room…</option>
                  {roomChoices.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="cover_start">
                      From
                    </label>
                    <input id="cover_start" type="time" className="input" value={coverStart} onChange={(e) => setCoverStart(e.target.value)} />
                  </div>
                  <div>
                    <label className="label" htmlFor="cover_end">
                      To
                    </label>
                    <input id="cover_end" type="time" className="input" value={coverEnd} onChange={(e) => setCoverEnd(e.target.value)} />
                  </div>
                </div>
                <p className="text-xs text-charcoal/60">Room coverage counts them in that room for this period only.</p>
              </>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="start_time">
              Start
            </label>
            <input
              id="start_time"
              type="time"
              className="input"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="end_time">
              End
            </label>
            <input
              id="end_time"
              type="time"
              className="input"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              required
            />
          </div>
        </div>

        {costPreview && (
          <CostChange
            ctx={costPreview}
            staffId={staffId}
            staffName={staffName}
            shiftDate={shiftDate}
            shiftId={existingShift?.id ?? null}
            proposed={
              startTime && endTime && endTime > startTime
                ? {
                    start: startTime,
                    end: endTime,
                    activity: kind === "room" ? roomChoices.find((r) => r.id === roomId)?.name ?? "Room" : kind === "float" ? "Float" : kind === "admin" ? "Admin" : "Event",
                    kind,
                    roomId: kind === "room" ? roomId || null : null,
                    coveringFor: null,
                    note: null,
                  }
                : null
            }
          />
        )}

        <div>
          <label className="label" htmlFor="shift_notes">
            Notes
          </label>
          <textarea
            id="shift_notes"
            className="input min-h-[70px]"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional — e.g. a room move partway through the day"
          />
        </div>

        {error && <p className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">{error}</p>}

        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          {existingShift ? (
            <button
              type="button"
              onClick={handleClear}
              disabled={pending}
              className="btn-ghost text-status-action hover:bg-status-actionBg"
            >
              Remove shift
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={pending} className="btn-primary">
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </form>
      )}
    </div>
  );
}

/** Availability for the date, and whether the times entered fit it. */
function AvailabilityNote({
  availability,
  firstName,
  start,
  end,
  onTimes,
  onThisDayOnly = null,
  onArrangeCover = null,
}: {
  availability: DayAvailability;
  firstName: string;
  start: string;
  end: string;
  onTimes: (start: string | null, end: string | null) => void;
  /** "Available this day only", when a one-off change could settle it. */
  onThisDayOnly?: (() => void) | null;
  onArrangeCover?: (() => void) | null;
}) {
  const valid = Boolean(start && end && end > start);
  const check = valid ? checkShift(availability, start, end, firstName) : null;
  const tone = !check || check.level === "ok" ? "bg-sand-50 text-charcoal/80" : check.level === "check" ? "bg-status-attentionBg text-charcoal" : "bg-status-actionBg text-charcoal";
  // Leave and closures can't be settled by availability, so the action isn't offered for those.
  const settled = availability.closed || (availability.leave && !(availability.leave.start && availability.leave.end));
  const outside = valid && !settled ? checkShift({ ...availability, leave: null, requested: null }, start, end, firstName).level === "conflict" : false;
  const openClose = availability.pattern.mode === "open_close" && !availability.leave && !availability.closed && availability.opens && availability.closes;
  return (
    <div className={`rounded-lg px-3 py-2 text-xs ${tone}`} data-availability-note data-level={check?.level ?? "none"}>
      <p className="font-semibold text-charcoal">
        Availability{availability.week ? ` · week ${availability.week} of 2` : ""}
      </p>
      <p className="mt-0.5">{describeAvailability(availability, firstName)}</p>
      {check && check.level !== "ok" && check.message && (
        <p className="mt-1 font-medium" data-availability-warning>
          {check.level === "conflict" ? "Outside availability: " : "Check: "}
          {check.message === describeAvailability(availability, firstName) ? "this shift doesn't fit." : check.message}
        </p>
      )}
      {check && check.level === "ok" && check.message && <p className="mt-1 text-status-ready">{check.message}</p>}
      {openClose && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="rounded-md border border-charcoal/15 bg-white px-2 py-1 font-medium text-charcoal hover:bg-lilac-50" onClick={() => onTimes(availability.opens, null)}>
            Opening: start {clockTime(availability.opens)}
          </button>
          <button type="button" className="rounded-md border border-charcoal/15 bg-white px-2 py-1 font-medium text-charcoal hover:bg-lilac-50" onClick={() => onTimes(null, availability.closes)}>
            Closing: finish {clockTime(availability.closes)}
          </button>
        </div>
      )}
      {outside && (onThisDayOnly || onArrangeCover) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {onThisDayOnly && (
            <button type="button" className="min-h-[40px] rounded-lg border border-lilac-400 bg-white px-3 py-1.5 text-sm font-medium text-lilac-700 hover:bg-lilac-50" onClick={onThisDayOnly} data-this-day-only>
              Available this day only
            </button>
          )}
          {onArrangeCover && (
            <button type="button" className="min-h-[40px] rounded-lg border border-charcoal/15 bg-white px-3 py-1.5 text-sm font-medium text-charcoal hover:bg-charcoal/5" onClick={onArrangeCover} data-cover-this-shift>
              Arrange cover
            </button>
          )}
        </div>
      )}
      {check && check.level !== "ok" && <p className="mt-1 text-charcoal/70">You can still save it. Existing shifts are never changed automatically.</p>}
    </div>
  );
}

/** Estimated wage change for the shift being edited: old and proposed
 * figures for the shift (or their day), their week, the day and the whole
 * week. Works out the person's whole day again in the browser; nothing is
 * saved until Save. Admin logins with Show costs on only. */
function CostChange({
  ctx,
  staffId,
  staffName,
  shiftDate,
  shiftId,
  proposed,
}: {
  ctx: CostPreviewContext;
  staffId: string;
  staffName: string;
  shiftDate: string;
  shiftId: string | null;
  proposed: Parameters<typeof previewShift>[1]["proposed"];
}) {
  const pv = previewShift(ctx, { staffId, date: shiftDate, shiftId, proposed, staffName });
  if (!pv) return null;
  const first = staffName.split(" ")[0];
  const removal = shiftId ? previewShift(ctx, { staffId, date: shiftDate, shiftId, proposed: null, staffName }) : null;
  const delta = pv.after.weekCents - pv.before.weekCents;
  const sign = (c: number) => (c > 0 ? `+${formatMoney(c)}` : c < 0 ? `−${formatMoney(-c)}` : formatMoney(0));
  const rows: Array<[string, number | null, number | null, string]> = [
    pv.onlyShift && (pv.before.shiftCents !== null || pv.after.shiftCents !== null)
      ? ["Shift cost", pv.before.shiftCents ?? 0, pv.after.shiftCents ?? 0, "shift"]
      : [`${first}'s day (all shifts)`, pv.before.personDayCents, pv.after.personDayCents, "day-person"],
    [`${first}'s week`, pv.before.personWeekCents, pv.after.personWeekCents, "person-week"],
    [`${weekdayName(shiftDate)} total`, pv.before.dayTotalCents, pv.after.dayTotalCents, "day"],
    ["Whole week", pv.before.weekCents, pv.after.weekCents, "week"],
  ];
  return (
    <section className="rounded-xl border border-charcoal/10 bg-sand-50 p-3 print:hidden" aria-labelledby="cost-change-heading" data-cost-preview>
      <p className="mb-2 text-xs text-charcoal/70" data-cost-preview-line>
        {pv.after.unpaidBreak ? `${pv.after.unpaidBreak} min unpaid break · ` : "No unpaid break · "}
        {formatHours(pv.after.dayUnits)} paid hours that day{pv.rate4 !== null ? ` · ${formatRate(pv.rate4)} per hour` : ""}
      </p>
      <div className="flex items-center justify-between gap-2">
        <h3 id="cost-change-heading" className="flex items-center gap-1.5 text-sm font-semibold text-charcoal">
          <LockIcon className="h-3.5 w-3.5" /> Estimated wage change
        </h3>
        <span className="rounded-md bg-lilac-100 px-2 py-0.5 text-sm font-semibold tabular-nums text-lilac-700" data-cost-delta={delta}>
          {sign(delta)}
        </span>
      </div>
      <dl className="mt-2 divide-y divide-charcoal/10 text-sm">
        {rows.map(([label, before, after, k]) => (
          <div key={k} className="flex items-center justify-between gap-2 py-1.5" data-cost-line={k}>
            <dt className="text-charcoal/80">{label}</dt>
            <dd className="flex items-center gap-2 tabular-nums">
              <span className="text-charcoal/50" data-before={before ?? ""}>{formatMoney(before)}</span>
              <span aria-hidden="true" className="text-charcoal/40">→</span>
              <span className="sr-only">changes to</span>
              <span className="font-semibold text-charcoal" data-after={after ?? ""}>{formatMoney(after)}</span>
            </dd>
          </div>
        ))}
      </dl>
      {(pv.problems.length > 0 || pv.after.incomplete) && (
        <p className="mt-1.5 text-xs font-medium text-status-attention" data-cost-preview-incomplete>
          {pv.problems[0] ?? "Some hours this week can't be costed"}: totals are a known subtotal.
        </p>
      )}
      {removal && <p className="mt-1.5 text-xs text-charcoal/60" data-cost-remove>Removing this shift: {sign(removal.after.weekCents - removal.before.weekCents)} for the week.</p>}
      <p className="mt-1.5 text-[11px] text-charcoal/50">Preview only · nothing is saved until you press Save. Smartly calculates final pay.</p>
    </section>
  );
}
