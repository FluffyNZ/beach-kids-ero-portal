"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { addDays, formatShortDate, formatTime } from "@/lib/utils";
import { getRoomColorClasses, STAFF_LEAVE_TYPES, STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { RosterShiftPanel } from "@/components/roster/roster-shift-panel";
import { isAbsenceType, leaveBadgeText, pickDayLeave } from "@/lib/public-holiday-leave";
import { RosterCoverPanel } from "@/components/roster/roster-cover-panel";
import {
  ROLE_LABEL,
  ROLE_SECTION_LABEL,
  activityKey,
  coverPeriod,
  floatRoomIdOf,
  rosteredHours,
  shiftActivity,
  shiftRooms,
  type ShiftActivity,
  type ShiftRole,
} from "@/lib/roster-activity";
import type { RosterRoom, RosterShift, StaffAvailability, StaffLeave } from "@/lib/types";
import type { Weekday, RoomWeekRatioRow } from "@/lib/data/roster-ratios";
import { availabilityOn, checkShift, clockTime, type CentreHours, type DayAvailability, type OneOffChange } from "@/lib/staff-availability";
import { dutyDay, MIN_CLOSERS, MIN_OPENERS } from "@/lib/roster-duties";
import type { CentreDay } from "@/lib/centre-days";
import { usualHoursFor } from "@/lib/staff-availability";
import { DAY_STATUS_LABEL, isClosedKind, type DayStatus } from "@/lib/day-status";
import { ChangeAvailabilityDrawer } from "@/components/roster/change-availability-drawer";
import { OneOffMarker } from "@/components/roster/one-off-marker";
import { useRosterEditing } from "@/components/roster/share-roster";
import { OnCallForm } from "@/components/roster/on-call-form";
import { onCallStatus, onCallTime, type OnCall, type OnCallReadState, type OnCallStatus } from "@/lib/on-call";
import { DayStatusDialog } from "@/components/roster/day-status-dialog";
import { formatHours, formatMoney, type RosterGridCosts } from "@/lib/staff-costs";

/** Light shading for a closed column (prints too). */
const CLOSED_CELL = "bg-charcoal/[0.05] [print-color-adjust:exact]";
const STATUS_CHIP: Record<DayStatus["kind"], string> = {
  open: "",
  reduced: "bg-lilac-100 text-lilac-700",
  holiday: "bg-amber-100 text-amber-900",
  closed: "bg-rose-100 text-rose-800",
};

const WEEKDAY_LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const WEEKDAY_KEYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri"];

// Restrained, distinct-from-room-colour tones for leave, reusing existing
// design tokens rather than inventing a new palette.
const LEAVE_TONE: Record<string, string> = {
  annual: "bg-lilac-100 text-lilac-700",
  sick: "bg-status-attentionBg text-status-attention",
  unpaid: "bg-sand-200 text-charcoal/60",
  other: "bg-sand-100 text-charcoal/50",
  unavailable: "bg-status-actionBg text-status-action",
  day_off: "bg-charcoal/5 text-charcoal/50",
  // 0116: public holiday leave.
  stat_taken: "bg-sky-100 text-sky-800",
  alt_taken: "bg-teal-50 text-teal-800",
  ph_worked: "bg-orange-50 text-orange-800",
};

// No-room shifts get their own neutral tones — never a room's colour.
const ROLE_TONE: Record<ShiftRole, { bg: string; text: string; chip: string; header: string }> = {
  float: { bg: "bg-amber-50", text: "text-amber-800", chip: "bg-amber-400", header: "bg-amber-50" },
  admin: { bg: "bg-slate-100", text: "text-slate-700", chip: "bg-slate-400", header: "bg-slate-100" },
  event: { bg: "bg-orange-100", text: "text-orange-800", chip: "bg-orange-400", header: "bg-orange-50" },
};

type StaffOption = {
  id: string;
  full_name: string;
  room_id: string | null;
  is_relief: boolean;
  photo_url?: string | null;
  /** A reliever (relief flag or relief employment type). */
  reliever?: boolean;
};

// Declined/cancelled leave didn't happen — the roster ignores it, same as
// the Calendar. Requested leave shows as an informational pill.
// A statutory holiday inside annual leave shows as the statutory holiday.
function dayLeaveFor(leave: StaffLeave[], staffId: string, date: string): StaffLeave | null {
  return pickDayLeave(
    leave.filter((l) => l.staff_id === staffId && l.status !== "declined" && l.status !== "cancelled" && date >= l.start_date && date <= l.end_date)
  );
}

// Public Holiday Worked is time at work, not leave.
function leaveDaysThisWeek(leave: StaffLeave[], staffId: string, days: string[]): number {
  return days.filter((d) => leave.some((l) => l.staff_id === staffId && l.status === "approved" && isAbsenceType(l.leave_type) && d >= l.start_date && d <= l.end_date)).length;
}

type Section = {
  key: string;
  label: string;
  /** The room for a room section; null for Float cover / Admin / Event. */
  room: RosterRoom | null;
  role: ShiftRole | null;
  colors: { bg: string; text: string; chip: string; header: string };
  /** People listed in this section this week. */
  people: StaffOption[];
  /** Anyone who could be added here with "+ Add someone". */
  candidates: StaffOption[];
};

/** The weekly roster (and its printout). Each shift is shown once, in the
 * section for what the person is doing that day — a room (Tainui, Pukewa,
 * Ohinemuri), Float cover, Admin or Event — not under their usual room.
 * Someone who floats on Monday and works in Ohinemuri on Tuesday appears in
 * both sections, with each shift in one place only. Leave shows in the row
 * for the person's usual room (from their profile), so it's never lost. */
export function RosterGrid({
  weekStartDate,
  shifts,
  staff,
  rooms,
  leave,
  ratioRows,
  centreTotals = null,
  dayStatuses = null,
  roomId = null,
  availability = null,
  costs = null,
  onCall = null,
}: {
  weekStartDate: string;
  shifts: RosterShift[];
  staff: StaffOption[];
  rooms: RosterRoom[];
  leave: StaffLeave[];
  ratioRows: RoomWeekRatioRow[];
  /** Expected children across the whole centre each day (0 when closed). */
  centreTotals?: Record<Weekday, number> | null;
  /** Open / Reduced hours / Statutory holiday / Centre closed for each date. */
  dayStatuses?: Record<string, DayStatus> | null;
  /** One room's section only (from ?room=), or null for everything. */
  roomId?: string | null;
  /** Everyone's regular availability, one-off changes, closures and usual hours for this
   * week — used to explain and flag shifts, never to change them. */
  availability?: { byStaff: Record<string, StaffAvailability>; centreDays: Record<string, CentreDay>; usualHours: CentreHours; oneOffs: OneOffChange[]; oneOffState: "ready" | "missing" | "error" } | null;
  /** Staff costs (admin login with Show costs on only): whole-centre totals,
   * each person's week and the shift editor's preview. Never printed. */
  costs?: RosterGridCosts | null;
  /** Who's on call this week (0165). Never counted as a shift. */
  onCall?: { list: OnCall[]; state: OnCallReadState } | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // Arrange cover for someone's approved leave (or change cover already arranged).
  const [covering, setCovering] = useState<{ absent: StaffOption; date: string; leave: StaffLeave | null; existingCover: RosterShift | null; originalShiftId?: string | null } | null>(null);
  // Change availability for someone, over the roster (0164).
  const [changing, setChanging] = useState<StaffOption | null>(null);
  const oneOffReady = availability?.oneOffState === "ready";
  const [editing, setEditing] = useState<{
    staffId: string;
    staffName: string;
    shiftDate: string;
    shift: RosterShift | null;
    defaultKind: "room" | ShiftRole;
    defaultRoomId: string | null;
    otherShifts: { start_time: string; end_time: string; label: string }[];
    /** Leave opened from its badge (0116). */
    leave?: StaffLeave | null;
    /** Called in from on call: a new shift starting with those times. */
    calledIn?: OnCall | null;
  } | null>(null);
  // On call, from its row: someone new for a date, or an entry to change.
  const [onCallFor, setOnCallFor] = useState<{ date: string; entry: OnCall | null } | null>(null);
  // People brought into a section with "+ Add someone" before their first
  // shift there is saved — display only, keyed by section.
  const [pinned, setPinned] = useState<Set<string>>(new Set());
  const [addingSectionKey, setAddingSectionKey] = useState<string | null>(null);
  const [addPickerValue, setAddPickerValue] = useState("");
  const [dayDialog, setDayDialog] = useState<string | null>(null);
  const [dayNotice, setDayNotice] = useState<string | null>(null);
  // Share roster says so when something is open here that might not be saved.
  useRosterEditing(Boolean(editing || covering || changing || onCallFor || dayDialog));

  const days = Array.from({ length: 5 }, (_, i) => addDays(weekStartDate, i));
  const statusOf = (d: string): DayStatus | null => dayStatuses?.[d] ?? null;
  const isClosedDay = (d: string) => {
    const st = statusOf(d);
    return st ? isClosedKind(st.kind) : false;
  };
  /** Shading for every cell in a closed day's column. */
  const shade = (d: string) => (isClosedDay(d) ? CLOSED_CELL : "");
  // Photo + name open that person's Roster history at this same week (and
  // carry the room filter, so "Back to roster" lands where you were).
  const historyHref = (staffId: string) =>
    `/staff/${staffId}?tab=roster&week=${weekStartDate}${roomId ? `&room=${encodeURIComponent(roomId)}` : ""}`;
  const floatRoomId = floatRoomIdOf(rooms);
  const realRooms = shiftRooms(rooms);
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const ratioByRoomId = new Map(ratioRows.filter((r) => r.room).map((r) => [r.room!.id, r]));

  const weekShifts = shifts.filter((s) => days.includes(s.shift_date));
  const activityOf = (s: RosterShift): ShiftActivity => shiftActivity(s, floatRoomId);
  // A person can have more than one shift on a day (migration 0077).
  const shiftsByStaffAndDate = new Map<string, RosterShift[]>();
  [...weekShifts]
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .forEach((s) => {
      const k = `${s.staff_id}__${s.shift_date}`;
      shiftsByStaffAndDate.set(k, [...(shiftsByStaffAndDate.get(k) ?? []), s]);
    });
  const activityLabel = (a: ShiftActivity) => (a.kind === "room" ? roomById.get(a.roomId)?.name ?? "another room" : ROLE_SECTION_LABEL[a.kind]);

  /** The section a person's leave and "usual" row belongs to: their
   * profile's room, or Float cover if that's the old Float room or unset. */
  const usualSectionKey = (person: StaffOption) =>
    person.room_id && person.room_id !== floatRoomId && roomById.has(person.room_id) ? `room:${person.room_id}` : "float";

  const hasLeaveThisWeek = (staffId: string) => days.some((d) => dayLeaveFor(leave, staffId, d) !== null);

  const sectionDefs: Array<Omit<Section, "people" | "candidates">> = [
    ...realRooms.map((room) => ({
      key: `room:${room.id}`,
      label: room.name,
      room,
      role: null,
      colors: { ...getRoomColorClasses(room.color), header: getRoomColorClasses(room.color).bg },
    })),
    ...(["float", "admin", "event"] as ShiftRole[]).map((role) => ({
      key: role,
      label: ROLE_SECTION_LABEL[role],
      room: null,
      role,
      colors: ROLE_TONE[role],
    })),
  ];

  const sections: Section[] = sectionDefs
    .map((def) => {
      const withShift = new Set(weekShifts.filter((s) => activityKey(activityOf(s)) === def.key).map((s) => s.staff_id));
      const people = staff
        .filter(
          (p) =>
            withShift.has(p.id) ||
            (usualSectionKey(p) === def.key && hasLeaveThisWeek(p.id)) ||
            pinned.has(`${def.key}|${p.id}`)
        )
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
      const shown = new Set(people.map((p) => p.id));
      return { ...def, people, candidates: staff.filter((p) => !shown.has(p.id)) };
    })
    // Admin and Event only appear in weeks that have them.
    .filter((sec) => (sec.role === "admin" || sec.role === "event" ? sec.people.length > 0 : true))
    .filter((sec) => !roomId || sec.room?.id === roomId);

  // A person's paid hours and cost (and a one-off marker on a day without a shift) show once, in the first section they're listed in.
  const costRowKey = new Map<string, string>();
  for (const sec of sections) for (const p of sec.people) if (!costRowKey.has(p.id)) costRowKey.set(p.id, sec.key);

  // With one room selected, floats recorded as covering it are listed too.
  const coveringRoom = roomId ? roomById.get(roomId) ?? null : null;
  const floatCoversHere = coveringRoom ? weekShifts.filter((s) => activityOf(s).kind === "float" && s.cover_room_id === coveringRoom.id) : [];

  if (staff.length === 0) {
    return (
      <div className="card p-6 text-sm text-charcoal/60">
        No active staff yet — add staff members in the Staff section first, then come back here to roster them on.
      </div>
    );
  }

  const staffById = new Map(staff.map((p) => [p.id, p]));
  const leaveById = new Map(leave.map((l) => [l.id, l]));
  const dayAvailability = (staffId: string, date: string): DayAvailability | null =>
    availability
      ? availabilityOn({
          availability: availability.byStaff[staffId] ?? null,
          staffId,
          date,
          leave,
          centreDay: availability.centreDays[date],
          usualHours: availability.usualHours,
          oneOffs: availability.oneOffs,
        })
      : null;
  const firstNameOf = (staffId: string) => (staffById.get(staffId)?.full_name ?? "They").split(" ")[0];
  // First name, or the full name when two people share a first name.
  const firstNameCount = new Map<string, number>();
  staff.forEach((p) => {
    const f = p.full_name.split(" ")[0];
    firstNameCount.set(f, (firstNameCount.get(f) ?? 0) + 1);
  });
  const shortNameOf = (staffId: string) => {
    const full = staffById.get(staffId)?.full_name ?? "Staff member";
    const f = full.split(" ")[0];
    return (firstNameCount.get(f) ?? 0) > 1 ? full : f;
  };
  // Openers and closers each day — every shift counts, whichever room is filtered.
  const duties = availability
    ? days.map((date) => ({
        date,
        duty: dutyDay({ date, shifts: weekShifts, leave, centreDay: availability.centreDays[date], usualHours: availability.usualHours, floatRoomId }),
      }))
    : null;
  // Saved shifts that don't fit the person's availability that day — shown
  // for the manager to review. Nothing is changed automatically.
  const flagged = new Map<string, { level: "check" | "conflict"; message: string }>();
  for (const sh of weekShifts) {
    // A shift on a closed day is kept as it is and flagged for review.
    const st = statusOf(sh.shift_date);
    if (st && isClosedKind(st.kind)) {
      flagged.set(sh.id, { level: "check", message: `${st.label ?? DAY_STATUS_LABEL[st.kind]}. ${firstNameOf(sh.staff_id)} is still rostered; the shift is kept for you to review.` });
      continue;
    }
    const av = dayAvailability(sh.staff_id, sh.shift_date);
    if (!av) continue;
    const c = checkShift(av, sh.start_time, sh.end_time, firstNameOf(sh.staff_id));
    if (c.level !== "ok" && c.message) flagged.set(sh.id, { level: c.level, message: c.message });
  }
  const flaggedShifts = weekShifts
    .filter((sh) => flagged.has(sh.id))
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date) || (staffById.get(a.staff_id)?.full_name ?? "").localeCompare(staffById.get(b.staff_id)?.full_name ?? ""));
  const onCallReady = onCall?.state === "ready";
  const onCallToday = (d: string) => (onCall?.list ?? []).filter((o) => o.on_date === d && staffById.has(o.staff_id)).sort((a, b) => (a.start_time ?? "").localeCompare(b.start_time ?? "") || shortNameOf(a.staff_id).localeCompare(shortNameOf(b.staff_id)));
  const onCallStatusOf = (o: OnCall) => onCallStatus(o, { shifts: weekShifts, leave, closed: isClosedDay(o.on_date) });
  const openOnCall = (date: string, entry: OnCall | null) => {
    setEditing(null);
    setCovering(null);
    setOnCallFor({ date, entry });
  };
  /** They've been called in: add an ordinary shift, starting from the times they're on call. */
  const callIn = (o: OnCall) => {
    const person = staffById.get(o.staff_id)!;
    const room = realRooms.find((r) => r.id === person.room_id) ?? null;
    setOnCallFor(null);
    setCovering(null);
    setEditing({
      staffId: person.id,
      staffName: person.full_name,
      shiftDate: o.on_date,
      shift: null,
      defaultKind: room ? "room" : "float",
      defaultRoomId: room?.id ?? null,
      otherShifts: (shiftsByStaffAndDate.get(`${o.staff_id}__${o.on_date}`) ?? []).map((s) => ({ start_time: s.start_time, end_time: s.end_time, label: activityLabel(activityOf(s)) })),
      calledIn: o,
    });
  };
  /** The on call form, for its own panel or the On call tab of someone's cell. */
  const onCallForm = (date: string, entry: OnCall | null, person: StaffOption | null, onDone: () => void) => (
    <OnCallForm
      key={entry?.id ?? `${date}-${person?.id ?? "new"}`}
      date={date}
      person={person}
      staff={staff}
      existing={entry}
      onCallIds={onCallToday(date).map((o) => o.staff_id)}
      shifts={weekShifts}
      leave={leave}
      closed={isClosedDay(date)}
      availabilityOf={(id) => dayAvailability(id, date)}
      onCallIn={entry && onCallStatusOf(entry) !== "called_in" ? () => callIn(entry) : null}
      onDone={onDone}
    />
  );
  const openCover = (absent: StaffOption, date: string, l: StaffLeave | null, existingCover: RosterShift | null, originalShiftId: string | null = null) => {
    setOnCallFor(null);
    setEditing(null);
    setCovering({ absent, date, leave: l, existingCover, originalShiftId });
  };
  /** A cover shift opens Arrange cover (so Remove cover never cancels leave). */
  const coverTarget = (shift: RosterShift) => {
    if (!shift.covering_for_staff_id) return null;
    const absent = staffById.get(shift.covering_for_staff_id);
    const l = shift.covering_for_leave_id ? leaveById.get(shift.covering_for_leave_id) : undefined;
    // Cover for a one-off availability change has no leave behind it.
    if (absent && !shift.covering_for_leave_id) return { absent, leave: null };
    return absent && l ? { absent, leave: l } : null;
  };
  const openCell = (person: StaffOption, date: string, shift: RosterShift | null, section: Section, dayShifts: RosterShift[]) => {
    setOnCallFor(null);
    const target = shift ? coverTarget(shift) : null;
    if (shift && target) return openCover(target.absent, date, target.leave, shift);
    setCovering(null);
    setEditing({
      staffId: person.id,
      staffName: person.full_name,
      shiftDate: date,
      shift,
      defaultKind: section.role ?? "room",
      defaultRoomId: section.room?.id ?? null,
      otherShifts: dayShifts
        .filter((s) => s.id !== shift?.id)
        .map((s) => ({ start_time: s.start_time, end_time: s.end_time, label: activityLabel(activityOf(s)) })),
    });
  };

  /** Open a saved shift from the review list (cover shifts open Arrange cover). */
  const openShift = (shift: RosterShift) => {
    const person = staffById.get(shift.staff_id);
    if (!person) return;
    const target = coverTarget(shift);
    if (target) return openCover(target.absent, shift.shift_date, target.leave, shift);
    const dayShifts = shiftsByStaffAndDate.get(`${shift.staff_id}__${shift.shift_date}`) ?? [];
    setCovering(null);
    setOnCallFor(null);
    setEditing({
      staffId: person.id,
      staffName: person.full_name,
      shiftDate: shift.shift_date,
      shift,
      defaultKind: "room",
      defaultRoomId: null,
      otherShifts: dayShifts
        .filter((s) => s.id !== shift.id)
        .map((s) => ({ start_time: s.start_time, end_time: s.end_time, label: activityLabel(activityOf(s)) })),
    });
  };

  return (
    <div className="relative flex items-start gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {flaggedShifts.length > 0 && (
          <section className="card border-status-attention/30 px-4 py-3 print:hidden" aria-labelledby="availability-review-heading" data-availability-review>
            <h2 id="availability-review-heading" className="text-sm font-semibold text-charcoal">
              {flaggedShifts.length === 1 ? "1 shift to review" : `${flaggedShifts.length} shifts to review`}
            </h2>
            <p className="mt-0.5 text-xs text-charcoal/70">These shifts are unchanged. Open one to adjust it, or leave it if it&apos;s been agreed.</p>
            <ul className="mt-2 divide-y divide-charcoal/5">
              {flaggedShifts.map((sh) => {
                const f = flagged.get(sh.id)!;
                return (
                  <li key={sh.id}>
                    <button type="button" onClick={() => openShift(sh)} className="flex w-full flex-col items-start gap-0.5 py-2 text-left hover:bg-lilac-50/50" data-review-shift={`${staffById.get(sh.staff_id)?.full_name ?? ""} ${sh.shift_date}`}>
                      <span className="text-sm font-medium text-charcoal">
                        {staffById.get(sh.staff_id)?.full_name ?? "Staff member"} · {formatShortDate(sh.shift_date)} · {clockTime(sh.start_time)}–{clockTime(sh.end_time)}
                      </span>
                      <span className={`text-xs ${f.level === "conflict" ? "text-status-action" : "text-status-attention"}`}>{f.message}</span>
                    </button>
                    {(() => {
                      // Only where a one-off change is the reason: the ways to settle it, beside the shift.
                      const person = staffById.get(sh.staff_id);
                      if (!oneOffReady || !person || f.level !== "conflict" || !dayAvailability(sh.staff_id, sh.shift_date)?.oneOff) return null;
                      const action = "min-h-[36px] rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline";
                      return (
                        <div className="-mt-1 flex flex-wrap gap-x-4 pb-1.5" data-review-actions>
                          <button type="button" className={action} onClick={() => openShift(sh)}>Edit shift</button>
                          {!sh.covering_for_staff_id && <button type="button" className={action} onClick={() => openCover(person, sh.shift_date, null, null, sh.id)}>Arrange cover</button>}
                          <button type="button" className={action} onClick={() => setChanging(person)}>Change availability</button>
                        </div>
                      );
                    })()}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {availability?.oneOffState === "error" && (
          <p role="alert" className="card border-status-attention/40 px-4 py-3 text-sm text-charcoal print:hidden">
            One-off availability changes couldn&apos;t be read just now, so only regular availability is shown. Refresh the page to try again.
          </p>
        )}
        {onCall?.state === "error" && (
          <p role="alert" className="card border-status-attention/40 px-4 py-3 text-sm text-charcoal print:hidden">
            Who&apos;s on call couldn&apos;t be read just now. Refresh the page to try again.
          </p>
        )}
        {dayNotice && (
          <p role="status" className="rounded-xl border border-status-ready/30 bg-status-readyBg px-4 py-3 text-sm text-charcoal print:hidden" data-day-notice>
            {dayNotice}
          </p>
        )}
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[820px] border-collapse text-sm [print-color-adjust:exact]">
            <thead>
              <tr className="border-b border-charcoal/10 bg-sand-50">
                <th className="sticky left-0 top-0 z-20 w-[8.5rem] min-w-[8.5rem] bg-sand-50 px-2.5 py-3 text-left text-sm font-semibold text-charcoal sm:w-auto sm:min-w-[200px] sm:px-4">
                  Staff
                </th>
                {days.map((d, i) => {
                  const st = statusOf(d);
                  return (
                    <th
                      key={d}
                      className={`sticky top-0 z-10 min-w-[120px] px-2 py-2 text-left align-top text-sm font-semibold text-charcoal ${isClosedDay(d) ? "bg-[#ecebee]" : "bg-sand-50"}`}
                      data-day-head={d}
                      data-day-kind={st?.kind ?? ""}
                    >
                      {st ? (
                        <button
                          type="button"
                          onClick={() => {
                            setDayNotice(null);
                            setDayDialog(d);
                          }}
                          className="group -m-1 flex w-[calc(100%+0.5rem)] items-start justify-between gap-1 rounded-lg p-1 text-left hover:bg-charcoal/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
                          aria-label={`Day status for ${WEEKDAY_LABELS[i]} ${formatShortDate(d)}: ${st.label ?? DAY_STATUS_LABEL.open}. Change`}
                          data-day-status-button={d}
                        >
                          <span>
                            {WEEKDAY_LABELS[i]}
                            <span className="block text-xs font-normal text-charcoal/50">{formatShortDate(d)}</span>
                          </span>
                          <span aria-hidden="true" className="mt-0.5 text-xs font-normal text-charcoal/40 group-hover:text-charcoal print:hidden">
                            ▾
                          </span>
                        </button>
                      ) : (
                        <span className="block px-1">
                          {WEEKDAY_LABELS[i]}
                          <span className="block text-xs font-normal text-charcoal/50">{formatShortDate(d)}</span>
                        </span>
                      )}
                      {st?.label && (
                        <span className={`mt-1 block rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-snug ${STATUS_CHIP[st.kind]}`} data-day-label={d}>
                          {st.label}
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
              {duties && (
                <tr className="border-b border-charcoal/10 bg-white" data-duties-row>
                  <th scope="row" className="sticky left-0 z-10 bg-white px-2.5 py-2 text-left align-top text-xs font-semibold text-charcoal sm:px-4">
                    Opening &amp; closing
                    <span className="block font-normal text-charcoal/50">
                      At least {MIN_OPENERS} openers and {MIN_CLOSERS} closers
                    </span>
                  </th>
                  {duties.some((x) => x.duty.state === "no_hours") && !duties.some((x) => x.duty.state === "open") ? (
                    <td colSpan={5} className="px-3 py-2 align-top text-xs text-charcoal/70" data-duties-no-hours>
                      Add the centre&apos;s usual opening hours in{" "}
                      <Link href="/settings" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                        Settings
                      </Link>{" "}
                      to count openers and closers each day.
                    </td>
                  ) : (
                    duties.map(({ date, duty }) => (
                      <td key={date} className={`px-2 py-2 align-top text-xs ${shade(date)}`} data-duties={date} data-open-short={duty.state === "open" ? duty.openShort : ""} data-close-short={duty.state === "open" ? duty.closeShort : ""}>
                        {duty.state === "closed" ? (
                          <span className="text-charcoal/50">{statusOf(date) && isClosedDay(date) ? DAY_STATUS_LABEL[statusOf(date)!.kind] : "Centre closed"}</span>
                        ) : duty.state === "no_hours" ? (
                          <span className="text-charcoal/50">Opening hours not set</span>
                        ) : (
                          <div className="flex flex-col gap-1">
                            <DutyLine label={`Opens ${clockTime(duty.opens)}`} people={duty.openers.map(shortNameOf)} short={duty.openShort} needed={MIN_OPENERS} kind="openers" />
                            <DutyLine label={`Closes ${clockTime(duty.closes)}`} people={duty.closers.map(shortNameOf)} short={duty.closeShort} needed={MIN_CLOSERS} kind="closers" />
                          </div>
                        )}
                      </td>
                    ))
                  )}
                </tr>
              )}
              {onCallReady && (
                <tr className={`border-b border-charcoal/10 bg-white ${days.some((d) => onCallToday(d).length) ? "" : "print:hidden"}`} data-on-call-row>
                  <th scope="row" className="sticky left-0 z-10 bg-white px-2.5 py-2 text-left align-top text-xs font-semibold text-charcoal sm:px-4">
                    On call
                    <span className="block font-normal text-charcoal/50">Not counted in hours or rooms</span>
                  </th>
                  {days.map((d, i) => (
                    <td key={d} className={`px-1.5 py-1.5 align-top ${shade(d)}`} data-on-call-day={d}>
                      <div className="flex min-w-[110px] flex-col gap-1">
                        {onCallToday(d).map((o) => (
                          <OnCallPill key={o.id} entry={o} name={shortNameOf(o.staff_id)} status={onCallStatusOf(o)} onClick={() => openOnCall(d, o)} />
                        ))}
                        {!isClosedDay(d) && (
                          <button
                            type="button"
                            onClick={() => openOnCall(d, null)}
                            className="flex min-h-[28px] w-full items-center justify-center rounded-lg border border-dashed border-charcoal/15 text-charcoal/50 hover:border-charcoal/30 hover:text-charcoal print:hidden [@media(pointer:coarse)]:min-h-[40px]"
                            title={`Put someone on call ${WEEKDAY_LABELS[i]}`}
                            data-add-on-call={d}
                          >
                            <PlusIcon className="h-3.5 w-3.5" />
                            <span className="sr-only">Put someone on call {WEEKDAY_LABELS[i]}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  ))}
                </tr>
              )}
              {centreTotals && (
                <tr className="border-b border-charcoal/10 bg-white" data-centre-total-row>
                  <th scope="row" className="sticky left-0 z-10 bg-white px-2.5 py-2 text-left text-xs font-semibold text-charcoal sm:px-4">
                    Whole centre
                    <span className="block font-normal text-charcoal/50">Booked children</span>
                  </th>
                  {WEEKDAY_KEYS.map((wd, i) => (
                    <td key={wd} className={`px-3 py-2 text-sm font-semibold text-charcoal ${shade(days[i])}`} data-centre-total={days[i]}>
                      {centreTotals[wd]}
                    </td>
                  ))}
                </tr>
              )}
              {costs && (
                <tr className="border-b border-charcoal/10 bg-lilac-50 print:hidden" data-cost-row>
                  <th scope="row" className="sticky left-0 z-10 bg-charcoal px-2.5 py-2 text-left text-white sm:px-4">
                    <span className="block text-[11px] font-medium text-white/80">Estimated weekly wages</span>
                    <span className="block text-base font-bold tabular-nums" data-cost-week={costs.totals.cents}>
                      {formatMoney(costs.totals.cents)}
                      {costs.totals.incomplete && <span className="ml-1 text-xs text-amber-200" title="Known subtotal: some hours couldn't be costed">*</span>}
                    </span>
                    <span className="block text-[10px] font-normal text-white/70">Whole centre{roomId ? " (all rooms)" : ""}</span>
                  </th>
                  {days.map((d) => {
                    const c = costs.days[d];
                    return (
                      <td key={d} className={`px-3 py-2 text-center ${shade(d)}`} data-cost-day={d}>
                        <span className="block text-[11px] text-charcoal/60">{formatHours(c?.units ?? 0)} paid hrs</span>
                        <span className="block text-sm font-bold tabular-nums text-charcoal" data-cost-day-cents={c?.cents ?? 0}>
                          {formatMoney(c?.cents ?? 0)}
                          {c?.incomplete && <span className="ml-0.5 text-xs text-status-attention" title="Known subtotal">*</span>}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              )}
            </thead>
            {sections.map((section) => {
              const { key, label, room, role, colors, people, candidates } = section;
              const ratioRow = room ? ratioByRoomId.get(room.id) : undefined;
              return (
                <tbody key={key} data-section={label}>
                  <tr className={`border-b border-charcoal/10 ${colors.header}`}>
                    <th scope="colgroup" className={`sticky left-0 z-10 px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide ${colors.text} ${colors.header}`}>
                      {label}
                      {room ? (
                        <span className="block text-[11px] font-normal normal-case opacity-70">Booked children</span>
                      ) : role === "float" ? (
                        <span className="block text-[11px] font-normal normal-case opacity-70">Not counted in a room unless cover is recorded</span>
                      ) : null}
                    </th>
                    {WEEKDAY_KEYS.map((wd, i) => {
                      const cell = room ? ratioRow?.cells[wd] : undefined;
                      const closedDay = isClosedDay(days[i]);
                      return (
                        <td key={wd} className={`px-3 py-2 text-sm font-semibold ${colors.text} ${shade(days[i])}`} data-booked={room ? `${label} ${days[i]}` : undefined}>
                          {room ? closedDay ? "0" : cell && cell.enrolledTotal > 0 ? cell.enrolledTotal : <span className="opacity-40">—</span> : null}
                          {room && !closedDay && cell?.combined && (
                            <span className="block text-[10px] font-normal normal-case opacity-80" data-combined-tag>
                              {cell.combined.hostRoomId === room.id ? `with ${cell.combined.roomNames.filter((n) => n !== room.name).join(" + ")}` : `in ${cell.combined.hostName}`}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {people.length === 0 ? (
                    <tr className="border-b border-charcoal/5">
                      <td colSpan={6} className="px-4 py-2.5 text-xs text-charcoal/40">
                        Nobody is rostered {room ? `in ${label}` : `for ${label.toLowerCase()}`} this week.
                      </td>
                    </tr>
                  ) : (
                    people.map((person) => {
                      const personWeek = weekShifts.filter((s) => s.staff_id === person.id);
                      const hours = rosteredHours(personWeek);
                      const isUsualRow = usualSectionKey(person) === key;
                      const leaveDays = isUsualRow ? leaveDaysThisWeek(leave, person.id, days) : 0;
                      return (
                        <tr key={person.id} className="border-b border-charcoal/5 last:border-0" data-person={person.full_name}>
                          <th
                            scope="row"
                            className="sticky left-0 z-10 w-[8.5rem] min-w-[8.5rem] break-words bg-white px-2.5 py-2.5 text-left align-top font-medium text-charcoal shadow-[1px_0_0_rgba(41,39,53,0.08)] sm:w-auto sm:min-w-[200px] sm:px-4"
                          >
                            <Link
                              href={historyHref(person.id)}
                              className="group flex items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700"
                              data-staff-link
                            >
                              <StaffAvatar fullName={person.full_name} photoUrl={person.photo_url} size="row" decorative />
                              <span className="min-w-0 leading-tight group-hover:underline group-hover:underline-offset-4">{person.full_name}</span>
                            </Link>
                            {person.is_relief && <span className="ml-10 inline-block rounded bg-sand-100 px-1 text-[10px] font-medium text-charcoal/60">Relief</span>}
                            <span className="mt-0.5 block pl-10 text-[11px] font-normal text-charcoal/40" data-hours={hours}>
                              {hours > 0 ? `${hours}h rostered this week` : "—"}
                              {leaveDays > 0 ? ` · ${leaveDays} day${leaveDays === 1 ? "" : "s"} leave` : ""}
                            </span>
                            {costs && costRowKey.get(person.id) === key && (
                              <span className="mt-0.5 block pl-10 text-[11px] font-medium text-charcoal/70 print:hidden" data-person-cost={costs.people[person.id]?.cents ?? 0}>
                                {formatHours(costs.people[person.id]?.units ?? 0)} paid hrs · {formatMoney(costs.people[person.id]?.cents ?? 0)}
                                {costs.people[person.id]?.incomplete && <span className="text-status-attention" title="Known subtotal: some hours couldn't be costed"> *</span>}
                              </span>
                            )}
                          </th>
                          {days.map((d) => {
                            const dayShifts = shiftsByStaffAndDate.get(`${person.id}__${d}`) ?? [];
                            const hereShifts = dayShifts.filter((s) => activityKey(activityOf(s)) === key);
                            const elsewhereShifts = dayShifts.filter((s) => activityKey(activityOf(s)) !== key);
                            const dayLeave = isUsualRow ? dayLeaveFor(leave, person.id, d) : null;
                            const approvedLeave = dayLeave?.status === "approved" && isAbsenceType(dayLeave.leave_type) ? dayLeave : null;
                            const elsewhereLabel = elsewhereShifts.map((s) => activityLabel(activityOf(s))).join(", ");
                            // Cover arranged for this person's leave today (shifts on other people's rows).
                            // Cover for a one-off availability change has no leave; it shows here too.
                            const coversForLeave = isUsualRow
                              ? weekShifts
                                  .filter((s) => s.covering_for_staff_id === person.id && s.shift_date === d && (approvedLeave !== null || !s.covering_for_leave_id))
                                  .sort((a, b) => a.start_time.localeCompare(b.start_time))
                              : [];
                            // Once per person per date: with their shift, or in the first row they're listed in.
                            const oneOffDay = oneOffReady && (hereShifts.length > 0 || (dayShifts.length === 0 && costRowKey.get(person.id) === key)) ? dayAvailability(person.id, d) : null;
                            const addClass = "flex w-full items-center justify-center rounded-lg border border-dashed print:hidden";
                            return (
                              <td key={d} className={`px-1.5 py-1.5 align-top ${shade(d)}`} data-date={d}>
                                <div className="flex min-w-[110px] flex-col gap-1">
                                  {oneOffDay?.oneOff && <OneOffMarker day={oneOffDay} name={person.full_name} onChange={() => setChanging(person)} />}
                                  {costRowKey.get(person.id) === key &&
                                    onCallToday(d)
                                      .filter((o) => o.staff_id === person.id)
                                      .map((o) => <OnCallPill key={o.id} entry={o} name={null} status={onCallStatusOf(o)} onClick={() => openOnCall(d, o)} />)}
                                  {dayLeave && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCovering(null);
                                        setOnCallFor(null);
                                        setEditing({ staffId: person.id, staffName: person.full_name, shiftDate: d, shift: null, defaultKind: section.role ?? "room", defaultRoomId: section.room?.id ?? null, otherShifts: [], leave: dayLeave });
                                      }}
                                      className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-medium hover:opacity-80 ${LEAVE_TONE[dayLeave.leave_type] ?? LEAVE_TONE.other} ${
                                        dayLeave.status === "requested" ? "border border-dashed border-current opacity-70" : ""
                                      }`}
                                      title={dayLeave.notes ?? `Change or remove this ${STAFF_LEAVE_TYPE_LABEL[dayLeave.leave_type].toLowerCase()}`}
                                      data-leave-badge={dayLeave.leave_type}
                                    >
                                      {leaveBadgeText(dayLeave, STAFF_LEAVE_TYPE_LABEL[dayLeave.leave_type])}
                                      {dayLeave.start_time && dayLeave.end_time ? ` ${formatTime(dayLeave.start_time)}–${formatTime(dayLeave.end_time)}` : ""}
                                      {dayLeave.status === "requested" ? " (requested)" : ""}
                                    </button>
                                  )}
                                  {coversForLeave.map((c) => (
                                      <button
                                        key={c.id}
                                        type="button"
                                        data-covered-by={staffById.get(c.staff_id)?.full_name ?? ""}
                                        onClick={() => openCover(person, d, approvedLeave, c)}
                                        className="flex w-full flex-col items-start rounded-lg border border-status-ready/30 bg-status-readyBg px-2.5 py-1.5 text-left text-[11px] font-medium text-status-ready hover:opacity-80"
                                        title="Change or remove cover"
                                      >
                                        <span>Covered by {staffById.get(c.staff_id)?.full_name ?? "another staff member"}</span>
                                        <span className="font-normal opacity-80">
                                          {formatTime(c.start_time)}–{formatTime(c.end_time)} · {activityLabel(activityOf(c))}
                                        </span>
                                      </button>
                                    ))}
                                  {hereShifts.map((shift) => {
                                    const activity = activityOf(shift);
                                    const shiftRoom = activity.kind === "room" ? roomById.get(activity.roomId) ?? null : null;
                                    const tone = activity.kind !== "room" ? ROLE_TONE[activity.kind] : getRoomColorClasses(shiftRoom?.color);
                                    const cover = activity.kind === "float" ? coverPeriod(shift) : null;
                                    const coverRoom = cover && shift.cover_room_id ? roomById.get(shift.cover_room_id) ?? null : null;
                                    return (
                                      <button
                                        key={shift.id}
                                        type="button"
                                        data-shift="yes"
                                        onClick={() => openCell(person, d, shift, section, dayShifts)}
                                        className={`flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-opacity hover:opacity-75 ${tone.bg} ${tone.text}`}
                                      >
                                        <span className="flex w-full items-center justify-between gap-1">
                                          <span>
                                            {formatTime(shift.start_time)} – {formatTime(shift.end_time)}
                                          </span>
                                          {flagged.has(shift.id) && (
                                            <span
                                              className={`rounded px-1 text-[10px] font-bold ${flagged.get(shift.id)!.level === "conflict" ? "bg-status-actionBg text-status-action" : "bg-status-attentionBg text-status-attention"}`}
                                              title={flagged.get(shift.id)!.message}
                                              data-availability-flag
                                            >
                                              !<span className="sr-only"> {flagged.get(shift.id)!.message}</span>
                                            </span>
                                          )}
                                        </span>
                                        {activity.kind !== "room" && key !== activity.kind && (
                                          <span className="font-semibold">{ROLE_LABEL[activity.kind as ShiftRole]}</span>
                                        )}
                                        {cover && coverRoom && (
                                          <span className="font-normal opacity-90">
                                            Covers {coverRoom.name} {formatTime(cover.from)}–{formatTime(cover.to)}
                                          </span>
                                        )}
                                        {shift.covering_for_staff_id && (
                                          <span className="font-semibold" data-covering-for>
                                            Covering {staffById.get(shift.covering_for_staff_id)?.full_name ?? "staff leave"}
                                          </span>
                                        )}
                                        {shift.notes && !/^admin$/i.test(shift.notes.trim()) && (
                                          <span className="line-clamp-2 text-[11px] font-normal opacity-80" title={shift.notes}>
                                            {shift.notes}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                  {elsewhereShifts.length > 0 && hereShifts.length === 0 && (
                                    // Shown once, in its own section — here just a quiet marker.
                                    <span className="px-2.5 py-1 text-[11px] text-charcoal/30" title={`Rostered in ${elsewhereLabel} that day`}>
                                      —<span className="sr-only"> rostered in {elsewhereLabel}</span>
                                    </span>
                                  )}
                                  {approvedLeave?.leave_type === "stat_taken" ? null : approvedLeave ? (
                                    <button
                                      type="button"
                                      data-arrange-cover
                                      onClick={() => openCover(person, d, approvedLeave, null)}
                                      className={
                                        coversForLeave.length
                                          ? `${addClass} border-charcoal/10 px-2 py-0.5 text-[11px] text-charcoal/40 hover:border-charcoal/30 hover:text-charcoal/60`
                                          : `${addClass} border-status-attention/40 px-2.5 py-1.5 text-[11px] font-medium text-status-attention hover:border-status-attention`
                                      }
                                    >
                                      {coversForLeave.length ? "Add more cover" : "Arrange cover"}
                                    </button>
                                  ) : dayShifts.length > 0 ? (
                                    <button
                                      type="button"
                                      data-add-another
                                      onClick={() => openCell(person, d, null, section, dayShifts)}
                                      className={`${addClass} border-charcoal/10 px-2 py-0.5 text-[11px] text-charcoal/35 hover:border-charcoal/30 hover:text-charcoal/60`}
                                      title={`Add another shift for ${person.full_name}`}
                                    >
                                      <PlusIcon className="h-3 w-3" />
                                      <span className="sr-only">Add another shift for {person.full_name}</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openCell(person, d, null, section, dayShifts)}
                                      className={`${addClass} border-charcoal/15 px-2.5 py-3 text-charcoal/25 hover:border-charcoal/30 hover:text-charcoal/50`}
                                    >
                                      <PlusIcon className="h-4 w-4" />
                                      <span className="sr-only">Add a shift for {person.full_name}</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}

                  {candidates.length > 0 && (
                    <tr className="border-b border-charcoal/5 print:hidden">
                      <td colSpan={6} className="px-4 py-2 align-top">
                        {addingSectionKey === key ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={addPickerValue}
                              onChange={(e) => setAddPickerValue(e.target.value)}
                              className="input w-auto min-w-[180px] py-1 text-xs"
                              autoFocus
                              aria-label={`Add someone to ${label}`}
                            >
                              <option value="">Choose a staff member…</option>
                              {candidates.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.full_name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!addPickerValue}
                              className="btn-secondary px-2.5 py-1 text-xs disabled:opacity-40"
                              onClick={() => {
                                if (!addPickerValue) return;
                                setPinned((prev) => new Set(prev).add(`${key}|${addPickerValue}`));
                                setAddingSectionKey(null);
                                setAddPickerValue("");
                              }}
                            >
                              Add
                            </button>
                            <button
                              type="button"
                              className="btn-ghost px-2.5 py-1 text-xs"
                              onClick={() => {
                                setAddingSectionKey(null);
                                setAddPickerValue("");
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="flex items-center gap-1 text-xs font-medium text-charcoal/50 hover:text-charcoal"
                            onClick={() => setAddingSectionKey(key)}
                          >
                            <PlusIcon className="h-3.5 w-3.5" />
                            Add someone to {label} this week
                          </button>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
            {coveringRoom && floatCoversHere.length > 0 && (
              <tbody data-section={`Float cover in ${coveringRoom.name}`}>
                <tr className={`border-b border-charcoal/10 ${ROLE_TONE.float.header}`}>
                  <th scope="colgroup" colSpan={6} className={`px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide ${ROLE_TONE.float.text}`}>
                    Float cover recorded in {coveringRoom.name}
                  </th>
                </tr>
                {Array.from(new Set(floatCoversHere.map((s) => s.staff_id))).map((sid) => {
                  const person = staff.find((p) => p.id === sid);
                  return (
                    <tr key={sid} className="border-b border-charcoal/5">
                      <td className="sticky left-0 z-10 bg-white px-4 py-2.5 font-medium text-charcoal">{person?.full_name ?? "Staff member"}</td>
                      {days.map((d) => {
                        const s = floatCoversHere.find((x) => x.staff_id === sid && x.shift_date === d);
                        const p = s ? coverPeriod(s) : null;
                        return (
                          <td key={d} className={`px-3 py-2.5 text-xs text-charcoal/70 ${shade(d)}`}>
                            {p ? `${formatTime(p.from)}–${formatTime(p.to)}` : ""}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap gap-3">
            {realRooms.map((r) => {
              const colors = getRoomColorClasses(r.color);
              return (
                <span key={r.id} className={`badge ${colors.bg} ${colors.text}`}>
                  <span className={`h-2 w-2 rounded-full ${colors.chip}`} />
                  {r.name}
                </span>
              );
            })}
            {(["float", "admin", "event"] as ShiftRole[]).map((r) => (
              <span key={r} className={`badge ${ROLE_TONE[r].bg} ${ROLE_TONE[r].text}`}>
                <span className={`h-2 w-2 rounded-full ${ROLE_TONE[r].chip}`} />
                {ROLE_SECTION_LABEL[r]}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 border-l border-charcoal/10 pl-4">
            {STAFF_LEAVE_TYPES.map((t) => (
              <span key={t} className={`badge ${LEAVE_TONE[t]}`}>
                {STAFF_LEAVE_TYPE_LABEL[t]}
              </span>
            ))}
          </div>
        </div>
      </div>

      {dayDialog && statusOf(dayDialog) && (
        <DayStatusDialog
          key={dayDialog}
          status={statusOf(dayDialog)!}
          weekdayLabel={WEEKDAY_LABELS[days.indexOf(dayDialog)] ?? ""}
          defaultHours={availability ? usualHoursFor(availability.usualHours, dayDialog) : { opens: null, closes: null }}
          rosteredNames={Array.from(new Set(weekShifts.filter((s) => s.shift_date === dayDialog).map((s) => staffById.get(s.staff_id)?.full_name ?? "Staff member"))).sort()}
          onClose={() => setDayDialog(null)}
          onSaved={(message) => {
            setDayDialog(null);
            setDayNotice(message);
          }}
        />
      )}
      {covering && (
        <>
          <div className="fixed inset-0 z-40 bg-charcoal/20 md:hidden" onClick={() => setCovering(null)} aria-hidden="true" />
          <div className="fixed inset-0 z-50 bg-white md:sticky md:top-20 md:inset-auto md:z-auto md:flex md:flex-col md:overflow-hidden md:max-h-[calc(100vh-6rem)] md:w-[26rem] md:shrink-0 md:rounded-xl md:border md:border-charcoal/10 md:shadow-cardHover print:hidden">
            <RosterCoverPanel
              key={`${covering.absent.id}-${covering.date}-${covering.existingCover?.id ?? covering.originalShiftId ?? "new"}`}
              onClose={() => setCovering(null)}
              weekStartDate={weekStartDate}
              date={covering.date}
              absent={{ id: covering.absent.id, full_name: covering.absent.full_name, room_id: covering.absent.room_id, reliever: Boolean(covering.absent.reliever) }}
              leave={covering.leave}
              originalShiftId={covering.originalShiftId ?? null}
              staff={staff.map((p) => ({ id: p.id, full_name: p.full_name, room_id: p.room_id, reliever: Boolean(p.reliever ?? p.is_relief) }))}
              rooms={rooms}
              dayShifts={weekShifts.filter((s) => s.shift_date === covering.date)}
              weekLeave={leave}
              existingCover={covering.existingCover}
              onCall={onCallToday(covering.date).filter((o) => onCallStatusOf(o) === "on_call")}
              availabilityOf={availability ? (id) => dayAvailability(id, covering.date) : undefined}
            />
          </div>
        </>
      )}
      {onCallFor && (
        <>
          <div className="fixed inset-0 z-40 bg-charcoal/20 md:hidden" onClick={() => setOnCallFor(null)} aria-hidden="true" />
          <div className="fixed inset-0 z-50 flex flex-col bg-white md:sticky md:top-20 md:inset-auto md:z-auto md:max-h-[calc(100vh-6rem)] md:w-[26rem] md:shrink-0 md:overflow-hidden md:rounded-xl md:border md:border-charcoal/10 md:shadow-cardHover print:hidden" data-on-call-panel>
            <div className="flex items-start justify-between gap-3 border-b border-charcoal/10 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-charcoal">{onCallFor.entry ? `${staffById.get(onCallFor.entry.staff_id)?.full_name} on call` : "Put someone on call"}</h2>
                <p className="text-xs text-charcoal/60">
                  {WEEKDAY_LABELS[days.indexOf(onCallFor.date)]} {formatShortDate(onCallFor.date)}
                </p>
              </div>
              <button type="button" onClick={() => setOnCallFor(null)} className="shrink-0 rounded-lg p-1.5 text-charcoal/40 hover:bg-cream hover:text-charcoal" aria-label="Close">
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-1 flex-col overflow-y-auto px-5 py-4">
              {onCallForm(onCallFor.date, onCallFor.entry, onCallFor.entry ? staffById.get(onCallFor.entry.staff_id) ?? null : null, () => setOnCallFor(null))}
            </div>
          </div>
        </>
      )}
      {editing && (
        <>
          <div className="fixed inset-0 z-40 bg-charcoal/20 md:hidden" onClick={() => setEditing(null)} aria-hidden="true" />
          <div className="fixed inset-0 z-50 bg-white md:sticky md:top-20 md:inset-auto md:z-auto md:flex md:max-h-[calc(100vh-6rem)] md:flex-col md:overflow-hidden md:w-[26rem] md:shrink-0 md:rounded-xl md:border md:border-charcoal/10 md:bg-white md:shadow-cardHover print:hidden">
            <RosterShiftPanel
              key={`${editing.staffId}-${editing.shiftDate}-${editing.shift?.id ?? editing.leave?.id ?? editing.calledIn?.id ?? "new"}`}
              onClose={() => setEditing(null)}
              weekStartDate={weekStartDate}
              staffId={editing.staffId}
              staffName={editing.staffName}
              shiftDate={editing.shiftDate}
              rooms={rooms}
              existingShift={editing.shift}
              defaultKind={editing.defaultKind}
              defaultRoomId={editing.defaultRoomId}
              otherShiftsThatDay={editing.otherShifts}
              availability={dayAvailability(editing.staffId, editing.shiftDate)}
              existingLeave={editing.leave ?? null}
              defaultTimes={editing.calledIn?.start_time && editing.calledIn.end_time ? { start: editing.calledIn.start_time.slice(0, 5), end: editing.calledIn.end_time.slice(0, 5) } : null}
              onCallForm={
                onCallReady && !editing.calledIn
                  ? onCallForm(editing.shiftDate, onCallToday(editing.shiftDate).find((o) => o.staff_id === editing.staffId) ?? null, staffById.get(editing.staffId)!, () => setEditing(null))
                  : null
              }
              costPreview={costs?.preview ?? null}
              oneOffReady={oneOffReady}
              onWholeWeek={() => {
                const person = staffById.get(editing.staffId);
                if (person) setChanging(person);
              }}
              onArrangeCover={
                oneOffReady && editing.shift && !editing.shift.covering_for_staff_id && dayAvailability(editing.staffId, editing.shiftDate)?.oneOff
                  ? () => openCover(staffById.get(editing.staffId)!, editing.shiftDate, null, null, editing.shift!.id)
                  : null
              }
            />
          </div>
        </>
      )}
      {changing && (
        <ChangeAvailabilityDrawer
          key={changing.id}
          person={changing}
          weekStartDate={weekStartDate}
          onClose={() => setChanging(null)}
          onSaved={(message) => {
            setChanging(null);
            setDayNotice(message);
            startTransition(() => router.refresh());
          }}
        />
      )}
    </div>
  );
}

const ON_CALL_TEXT: Record<OnCallStatus, string | null> = { on_call: null, called_in: "Called in", away: "On leave, so not available", closed: "Centre closed" };

/** Outlined rather than filled, so it never reads as a shift. */
function OnCallPill({ entry, name, status, onClick }: { entry: OnCall; name: string | null; status: OnCallStatus; onClick: () => void }) {
  const note = ON_CALL_TEXT[status];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full flex-col items-start rounded-lg border px-2.5 py-1.5 text-left text-xs hover:bg-sky-50 ${status === "on_call" ? "border-sky-700/50 bg-white text-sky-900" : "border-charcoal/20 bg-white text-charcoal/60"}`}
      title={entry.notes ?? undefined}
      data-on-call={entry.staff_id}
      data-on-call-status={status}
    >
      <span className="font-semibold">{name ?? "On call"}</span>
      <span>{onCallTime(entry)}</span>
      {note && <span className={status === "away" || status === "closed" ? "font-medium text-status-attention" : "font-medium"}>{note}</span>}
      {entry.notes && <span className="line-clamp-2 text-[11px] opacity-80">{entry.notes}</span>}
    </button>
  );
}

/** One line of the Opening & closing row: the time, who, and whether it's enough. */
function DutyLine({ label, people, short, needed, kind }: { label: string; people: string[]; short: number; needed: number; kind: "openers" | "closers" }) {
  return (
    <div className={`rounded-lg px-2 py-1 ${short > 0 ? "bg-status-actionBg" : "bg-status-readyBg"}`} data-duty={kind}>
      <span className="flex items-center justify-between gap-1 font-medium text-charcoal">
        {label}
        <span className={short > 0 ? "text-status-action" : "text-status-ready"}>
          {short > 0 ? `${people.length} of ${needed}` : `${people.length} ✓`}
        </span>
      </span>
      <span className="block text-[11px] text-charcoal/70">
        {people.length ? people.join(", ") : `No ${kind} yet`}
        {short > 0 ? ` · needs ${short} more` : ""}
      </span>
    </div>
  );
}
