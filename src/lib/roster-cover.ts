// Who can cover a shift: the rules behind the "Who's covering?" list in
// Arrange cover. Kept free of React so they can be checked on their own.
// The server re-checks leave and clashes when cover is saved.

import { leaveInWords, STAFF_LEAVE_TYPE_LABEL } from "@/lib/constants";
import { formatTime } from "@/lib/utils";
import { onCallCovers, onCallTime, type OnCall } from "@/lib/on-call";
import { checkShift, describeAvailability, type DayAvailability } from "@/lib/staff-availability";

type ShiftLike = { id: string; staff_id: string; shift_date: string; start_time: string; end_time: string };
type LeaveLike = {
  staff_id: string;
  leave_type: string;
  status: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
};

export type CoverCandidate = {
  staffId: string;
  name: string;
  reliever: boolean;
  /** blocked = can't be chosen; check = can be chosen but worth a look. */
  state: "available" | "check" | "blocked";
  reason: string | null;
  kind: "free" | "rostered" | "leave" | "unavailable" | "requested" | "no_times" | "availability";
  /** "On call 7.30am–12pm" when they're on call that day (0165). */
  onCall: string | null;
};

const mins = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};
const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => mins(aStart) < mins(bEnd) && mins(aEnd) > mins(bStart);
const span = (s: string, e: string) => `${formatTime(s)}–${formatTime(e)}`;
const leaveLabel = (t: string) => STAFF_LEAVE_TYPE_LABEL[t as keyof typeof STAFF_LEAVE_TYPE_LABEL] ?? t;

export function coverCandidates({
  staff,
  absentStaffId,
  date,
  start,
  end,
  shifts,
  leave,
  ignoreShiftId = null,
  labelOf,
  availabilityOf,
  onCall = [],
}: {
  staff: { id: string; full_name: string; reliever: boolean }[];
  absentStaffId: string;
  date: string;
  /** Empty until times are entered. */
  start: string;
  end: string;
  shifts: ShiftLike[];
  leave: LeaveLike[];
  /** The cover shift being changed, so it doesn't clash with itself. */
  ignoreShiftId?: string | null;
  /** "Pukewa", "Float", … for a shift. */
  labelOf: (shiftId: string) => string;
  /** Each person's availability on this date, one-off changes included (lib/staff-availability),
   * when known. Outside it is flagged to check, never blocked. */
  availabilityOf?: (staffId: string) => DayAvailability | null;
  /** People on call on this date and not already called in. Anyone on call for these hours is listed first. */
  onCall?: OnCall[];
}): CoverCandidate[] {
  const haveTimes = Boolean(start && end && mins(end) > mins(start));
  const rank = { available: 0, check: 1, blocked: 2 } as const;

  const onCallBy = new Map(onCall.map((o) => [o.staff_id, o]));
  const onCallFirst = (c: CoverCandidate) => {
    const o = c.state === "blocked" ? undefined : onCallBy.get(c.staffId);
    return o && (!haveTimes || onCallCovers(o, start, end)) ? 0 : 1;
  };

  return staff
    .filter((p) => p.id !== absentStaffId)
    .map((p): CoverCandidate => {
      const o = onCallBy.get(p.id);
      const base = { staffId: p.id, name: p.full_name, reliever: p.reliever, onCall: o ? `On call ${onCallTime(o).replace(/^All/, "all")}` : null };
      const theirLeave = leave.filter(
        (l) => l.staff_id === p.id && date >= l.start_date && date <= l.end_date && l.status !== "declined" && l.status !== "cancelled"
      );
      for (const l of theirLeave.filter((x) => x.status === "approved")) {
        const timed = l.start_time && l.end_time;
        if (timed && haveTimes && !overlaps(start, end, l.start_time!, l.end_time!)) continue;
        const when = timed ? ` ${span(l.start_time!, l.end_time!)}` : "";
        if (l.leave_type === "unavailable" || l.leave_type === "day_off") {
          return { ...base, state: "blocked", kind: "unavailable", reason: `${leaveLabel(l.leave_type)}${when || " all day"}` };
        }
        return { ...base, state: "blocked", kind: "leave", reason: `On ${leaveInWords(l.leave_type).toLowerCase()}${when || " all day"}` };
      }
      const theirShifts = shifts
        .filter((s) => s.staff_id === p.id && s.shift_date === date && s.id !== ignoreShiftId)
        .sort((a, b) => a.start_time.localeCompare(b.start_time));
      if (haveTimes) {
        const clash = theirShifts.find((s) => overlaps(start, end, s.start_time, s.end_time));
        if (clash) return { ...base, state: "blocked", kind: "rostered", reason: `Already rostered ${span(clash.start_time, clash.end_time)} · ${labelOf(clash.id)}` };
      } else if (theirShifts.length) {
        return {
          ...base,
          state: "check",
          kind: "no_times",
          reason: `Rostered ${theirShifts.map((s) => `${span(s.start_time, s.end_time)} · ${labelOf(s.id)}`).join(", ")}`,
        };
      }
      const requested = theirLeave.find((l) => l.status === "requested");
      if (requested) {
        return { ...base, state: "check", kind: "requested", reason: `${leaveInWords(requested.leave_type)} requested (not approved yet)` };
      }
      const other = theirShifts.length ? `Also rostered ${theirShifts.map((s) => span(s.start_time, s.end_time)).join(", ")}` : null;
      const av = availabilityOf?.(p.id) ?? null;
      if (av && av.pattern.mode !== "not_recorded") {
        const first = p.full_name.split(" ")[0];
        if (haveTimes) {
          const c = checkShift(av, start, end, first);
          if (c.level !== "ok") return { ...base, state: "check", kind: "availability", reason: [c.message, other].filter(Boolean).join(" · ") };
        } else if (av.pattern.mode === "unavailable") {
          return { ...base, state: "check", kind: "availability", reason: describeAvailability(av, first) };
        }
        return { ...base, state: "available", kind: "free", reason: [describeAvailability(av, first), other].filter(Boolean).join(" · ") };
      }
      return { ...base, state: "available", kind: "free", reason: other };
    })
    .sort((a, b) => onCallFirst(a) - onCallFirst(b) || rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));
}

/** Why nobody can cover, e.g. "6 are already rostered then, 2 are on leave and 1 is marked unavailable." */
export function nobodyAvailableReason(list: CoverCandidate[]): string {
  const count = (k: CoverCandidate["kind"]) => list.filter((c) => c.state === "blocked" && c.kind === k).length;
  const parts: string[] = [];
  const rostered = count("rostered");
  const onLeave = count("leave");
  const unavailable = count("unavailable");
  if (rostered) parts.push(`${rostered} ${rostered === 1 ? "is" : "are"} already rostered then`);
  if (onLeave) parts.push(`${onLeave} ${onLeave === 1 ? "is" : "are"} on leave`);
  if (unavailable) parts.push(`${unavailable} ${unavailable === 1 ? "is" : "are"} marked unavailable or on a day off`);
  if (!parts.length) return "There are no other active staff to choose from.";
  const last = parts.pop()!;
  return `${parts.length ? `${parts.join(", ")} and ${last}` : last.charAt(0).toUpperCase() + last.slice(1)}.`.replace(/^./, (c) => c.toUpperCase());
}
