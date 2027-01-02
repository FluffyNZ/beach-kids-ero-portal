"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { assignCover, removeCover } from "@/lib/actions/roster";
import { CloseIcon } from "@/components/icons";
import { STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { formatTime } from "@/lib/utils";
import { coverCandidates, nobodyAvailableReason } from "@/lib/roster-cover";
import { ROLE_SECTION_LABEL, floatRoomIdOf, shiftActivity, shiftRooms, type ShiftRole } from "@/lib/roster-activity";
import type { RosterRoom, RosterShift, StaffLeave } from "@/lib/types";
import type { OnCall } from "@/lib/on-call";
import type { DayAvailability } from "@/lib/staff-availability";

type Person = { id: string; full_name: string; room_id: string | null; reliever: boolean };

const longDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
};

/** Arrange cover for someone's approved leave (or a shift a one-off availability change means they can't work): choose who's covering, then
 * the times and room or role. The leave itself is never changed. Opens from
 * "Arrange cover" or "Covered by …" on the leave, or from the cover shift on
 * the replacement's row. */
export function RosterCoverPanel({
  onClose,
  weekStartDate,
  date,
  absent,
  leave,
  staff,
  rooms,
  dayShifts,
  weekLeave,
  existingCover,
  originalShiftId = null,
  availabilityOf,
  onCall = [],
}: {
  onClose: () => void;
  weekStartDate: string;
  date: string;
  absent: Person;
  /** Null when it's a one-off availability change, not leave, that means they can't work the shift. */
  leave: StaffLeave | null;
  staff: Person[];
  rooms: RosterRoom[];
  /** Every saved shift on this date (all staff). */
  dayShifts: RosterShift[];
  /** Leave records overlapping this week (all staff). */
  weekLeave: StaffLeave[];
  /** Set when changing cover that's already arranged. */
  existingCover: RosterShift | null;
  /** The shift to hand over, when opened from it. */
  originalShiftId?: string | null;
  /** Each person's availability on this date (one-off changes included), when known. */
  availabilityOf?: (staffId: string) => DayAvailability | null;
  /** Who's on call that day and hasn't been called in. */
  onCall?: OnCall[];
}) {
  const ids = useId();
  const floatRoomId = floatRoomIdOf(rooms);
  const roomChoices = shiftRooms(rooms);
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const labelOfShift = (s: RosterShift) => {
    const a = shiftActivity(s, floatRoomId);
    return a.kind === "room" ? roomName.get(a.roomId) ?? "a room" : ROLE_SECTION_LABEL[a.kind];
  };
  const shiftById = new Map(dayShifts.map((s) => [s.id, s]));

  // The absent person's own shift(s) that day which their leave fully covers.
  const timedLeave = leave?.start_time && leave.end_time ? { start: leave.start_time.slice(0, 5), end: leave.end_time.slice(0, 5) } : null;
  const originals = existingCover
    ? []
    : dayShifts
        .filter((s) => s.staff_id === absent.id && !s.covering_for_staff_id && (leave !== null || s.id === originalShiftId))
        .filter((s) => !timedLeave || (timedLeave.start <= s.start_time.slice(0, 5) && timedLeave.end >= s.end_time.slice(0, 5)));
  const [originalId, setOriginalId] = useState<string>(originals[0]?.id ?? "");
  const original = originals.find((s) => s.id === originalId) ?? null;

  const source = existingCover ?? original;
  const sourceActivity = source ? shiftActivity(source, floatRoomId) : null;
  const [kind, setKind] = useState<"room" | ShiftRole>(sourceActivity ? sourceActivity.kind : "room");
  const [roomId, setRoomId] = useState(sourceActivity?.kind === "room" ? sourceActivity.roomId : "");
  const [startTime, setStartTime] = useState(source?.start_time.slice(0, 5) ?? timedLeave?.start ?? "");
  const [endTime, setEndTime] = useState(source?.end_time.slice(0, 5) ?? timedLeave?.end ?? "");
  const [notes, setNotes] = useState(existingCover?.notes ?? "");
  const [who, setWho] = useState<string>(existingCover?.staff_id ?? "");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Choosing a different original shift pre-fills its details.
  function pickOriginal(id: string) {
    setOriginalId(id);
    const s = originals.find((x) => x.id === id);
    if (s) {
      const a = shiftActivity(s, floatRoomId);
      setKind(a.kind);
      setRoomId(a.kind === "room" ? a.roomId : "");
      setStartTime(s.start_time.slice(0, 5));
      setEndTime(s.end_time.slice(0, 5));
    }
  }

  const candidates = useMemo(
    () =>
      coverCandidates({
        staff: staff.map((p) => ({ id: p.id, full_name: p.full_name, reliever: p.reliever })),
        absentStaffId: absent.id,
        date,
        start: startTime,
        end: endTime,
        // The original shift moves to the replacement, so it isn't a clash for anyone else.
        shifts: dayShifts.filter((s) => s.id !== originalId || Boolean(existingCover)),
        leave: weekLeave,
        ignoreShiftId: existingCover?.id ?? null,
        labelOf: (id) => {
          const s = shiftById.get(id);
          return s ? labelOfShift(s) : "";
        },
        availabilityOf,
        onCall,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [staff, absent.id, date, startTime, endTime, dayShifts, weekLeave, existingCover, originalId, availabilityOf, onCall]
  );
  const shown = candidates.filter((c) => !search.trim() || c.name.toLowerCase().includes(search.trim().toLowerCase()));
  const chosen = candidates.find((c) => c.staffId === who) ?? null;
  const nobody = candidates.length > 0 && candidates.every((c) => c.state === "blocked");

  function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!who) return setError("Choose who's covering.");
    if (chosen?.state === "blocked") return setError(`${chosen.name} can't cover: ${chosen.reason?.toLowerCase()}.`);
    if (!startTime || !endTime) return setError("Enter the start and end times.");
    if (endTime <= startTime) return setError("End time must be after the start time.");
    if (kind === "room" && !roomId) return setError("Choose a room, or Float, Admin or Event.");
    startTransition(async () => {
      const result = await assignCover({
        coverShiftId: existingCover?.id ?? null,
        weekStartDate,
        shiftDate: date,
        absentStaffId: absent.id,
        leaveId: leave?.id ?? null,
        replacementStaffId: who,
        originalShiftId: existingCover ? null : original?.id ?? null,
        roomId: kind === "room" ? roomId : null,
        role: kind === "room" ? null : kind,
        startTime,
        endTime,
        notes: notes.trim() || null,
      });
      if (result.ok) onClose();
      else setError(result.error);
    });
  }

  function handleRemove() {
    if (!existingCover) return;
    setError(null);
    startTransition(async () => {
      const result = await removeCover(existingCover.id);
      if (result.ok) onClose();
      else setError(result.error);
    });
  }

  const usualRoom = absent.room_id && absent.room_id !== floatRoomId ? roomChoices.find((r) => r.id === absent.room_id) ?? null : null;
  const leaveLabel = leave ? STAFF_LEAVE_TYPE_LABEL[leave.leave_type] ?? "Leave" : null;

  return (
    <div className="flex h-full min-h-0 flex-col" data-cover-panel>
      <div className="flex items-start justify-between gap-3 border-b border-charcoal/10 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-charcoal">
            {existingCover ? "Change cover for" : "Arrange cover for"} {absent.full_name}
          </h2>
          <p className="text-xs text-charcoal/60">{longDate(date)}</p>
          <p className="mt-0.5 text-xs text-charcoal/60">
            {leave ? (
              <>
                {leaveLabel} leave · {timedLeave ? `${formatTime(timedLeave.start)}–${formatTime(timedLeave.end)}` : "all day"} — stays as recorded
              </>
            ) : (
              "One-off availability change. No leave is recorded."
            )}
          </p>
        </div>
        <button type="button" onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-charcoal/40 hover:bg-cream hover:text-charcoal" aria-label="Close">
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleAssign} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <fieldset>
          <legend className="label">
            Who&apos;s covering? <span className="text-status-action">*</span>
          </legend>
          {chosen ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-charcoal/15 bg-lilac-50 px-3 py-2" data-chosen>
              <span className="text-sm">
                <span className="font-medium text-charcoal">{chosen.name}</span>
                {chosen.reliever && <span className="text-charcoal/60"> · Reliever</span>}
                {chosen.reason && (
                  <span className={`block text-xs ${chosen.state === "blocked" ? "text-status-action" : "text-charcoal/60"}`}>{chosen.reason}</span>
                )}
              </span>
              <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setWho("")}>
                Change
              </button>
            </div>
          ) : (
            <>
              <input
                id="cover_search"
                type="search"
                className="input"
                placeholder="Search staff and relievers…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-controls={`${ids}-list`}
                autoComplete="off"
                autoFocus
              />
              {nobody && (
                <p className="mt-2 rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action" data-nobody>
                  Nobody is available{startTime && endTime ? ` ${formatTime(startTime)}–${formatTime(endTime)}` : " that day"}. {nobodyAvailableReason(candidates)}
                </p>
              )}
              {!startTime || !endTime ? (
                <p className="mt-1 text-xs text-charcoal/60">Add the times below to check who&apos;s free during those hours.</p>
              ) : null}
              <ul id={`${ids}-list`} role="listbox" aria-label="Staff who could cover" className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-charcoal/10" data-candidates>
                {shown.length === 0 && <li className="px-3 py-2 text-sm text-charcoal/60">No active staff match “{search}”.</li>}
                {shown.map((c) => (
                  <li key={c.staffId} role="option" aria-selected={who === c.staffId} aria-disabled={c.state === "blocked"}>
                    <button
                      type="button"
                      disabled={c.state === "blocked"}
                      onClick={() => setWho(c.staffId)}
                      data-candidate={c.name}
                      data-state={c.state}
                      className="flex w-full flex-col items-start border-b border-charcoal/5 px-3 py-2 text-left text-sm last:border-0 hover:bg-lilac-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                    >
                      <span className={c.state === "blocked" ? "text-charcoal/50" : "font-medium text-charcoal"}>
                        {c.name}
                        {c.reliever && <span className="ml-1.5 rounded bg-sand-100 px-1 text-[10px] font-medium text-charcoal/60">Reliever</span>}
                        {c.onCall && <span className="ml-1.5 rounded border border-sky-700/50 px-1 text-[10px] font-semibold text-sky-900">{c.onCall}</span>}
                      </span>
                      <span
                        className={`text-xs ${c.state === "blocked" ? "text-status-action" : c.state === "check" ? "text-status-attention" : "text-charcoal/60"}`}
                      >
                        {c.state === "available" ? `Available${c.reason ? ` · ${c.reason}` : ""}` : c.reason}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </fieldset>

        {originals.length > 0 && (
          <div className="rounded-lg bg-sand-50 px-3 py-2 text-xs text-charcoal/70" data-original>
            {originals.length === 1 ? (
              <>
                {absent.full_name.split(" ")[0]} was rostered {formatTime(originals[0].start_time)}–{formatTime(originals[0].end_time)} · {labelOfShift(originals[0])}. The cover takes
                over this shift, so it&apos;s counted once.
              </>
            ) : (
              <label className="flex flex-col gap-1">
                Which of their shifts is being covered?
                <select className="input py-1.5" value={originalId} onChange={(e) => pickOriginal(e.target.value)}>
                  {originals.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatTime(s.start_time)}–{formatTime(s.end_time)} · {labelOfShift(s)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        <div>
          <label className="label" htmlFor="cover_kind">
            Covering as
          </label>
          <select id="cover_kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as "room" | ShiftRole)}>
            <option value="room">In a room</option>
            <option value="float">Float (no room)</option>
            <option value="admin">Admin (no room)</option>
            <option value="event">Event (no room)</option>
          </select>
        </div>
        {kind === "room" && (
          <div>
            <label className="label" htmlFor="cover_room_id">
              Room
            </label>
            <select id="cover_room_id" className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">Choose a room…</option>
              {roomChoices.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            {!roomId && usualRoom && (
              <button type="button" className="mt-1 text-xs font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setRoomId(usualRoom.id)}>
                Use {absent.full_name.split(" ")[0]}&apos;s usual room ({usualRoom.name})
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="cover_start_time">
              Start
            </label>
            <input id="cover_start_time" type="time" className="input" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="cover_end_time">
              End
            </label>
            <input id="cover_end_time" type="time" className="input" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="cover_notes">
            Notes
          </label>
          <textarea id="cover_notes" className="input min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">
            {error}
          </p>
        )}

        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          {existingCover ? (
            <button type="button" onClick={handleRemove} disabled={pending} className="btn-ghost text-status-action hover:bg-status-actionBg">
              Remove cover
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={pending} className="btn-primary">
              {pending ? "Saving…" : existingCover ? "Save cover" : "Assign cover"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
