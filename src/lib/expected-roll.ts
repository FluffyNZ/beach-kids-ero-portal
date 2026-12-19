// Expected children per room for one day — pure, so the Roster, Coverage,
// Room Ratios and Home all count the same way (and it can be tested).
//
// Built from each active child's regular booking for that weekday. The
// centre's day status then decides who's actually expected:
//   - Centre closed or a statutory holiday: nobody (0 in every room).
//   - Reduced hours: children whose booking overlaps the open hours, and
//     at each ratio time only while the centre is open.
//   - Open as usual: every booking, as before.
// Bookings themselves are never changed — reopening a day counts them again.

import { openIntervals, type CentreDay } from "@/lib/centre-days";
import type { AgeGroup } from "@/lib/age";

// The four times ratio compliance is tightest: early drop-off, the
// mid-morning settle, and the afternoon changeover as the day winds down.
export const RATIO_SNAPSHOT_TIMES = ["08:00", "08:30", "14:30", "15:00"] as const;

export type RoomTimeSnapshot = {
  time: (typeof RATIO_SNAPSHOT_TIMES)[number];
  under2: number;
  over2: number;
  unknown: number;
  total: number;
  children: { id: string; full_name: string; group: AgeGroup; borderline: boolean; visiting?: boolean }[];
};

export type RoomDayRoll = {
  // null = children with no room assigned yet — surfaced rather than
  // silently dropped, since a real child missing from every room's count
  // would be worse than an awkward "no room assigned" card.
  room: { id: string; name: string; color: string } | null;
  enrolledTotal: number;
  enrolledUnder2: number;
  enrolledOver2: number;
  enrolledUnknown: number;
  snapshots: RoomTimeSnapshot[];
};

export type BookedChild = {
  id: string;
  full_name: string;
  /** Booked session that weekday, in minutes from midnight. */
  startMin: number;
  endMin: number;
  group: AgeGroup;
  borderline: boolean;
  /** Here for a settling visit (0146), not a booked session: counted for staffing only. */
  visiting?: boolean;
};

export function timeToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const [hStr, mStr] = value.split(":");
  const h = Number(hStr);
  const m = Number(mStr ?? "0");
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

/** The centre's open periods that day, in minutes (whole day when normal). */
function openMinutes(day: CentreDay | undefined): Array<{ from: number; to: number }> {
  return openIntervals(day).map((o) => ({ from: timeToMinutes(o.from)!, to: o.to === "24:00" ? 24 * 60 : timeToMinutes(o.to)! }));
}

/** Is this booked child expected at all that day? */
export function bookingOverlapsOpenHours(child: Pick<BookedChild, "startMin" | "endMin">, day: CentreDay | undefined): boolean {
  return openMinutes(day).some((o) => child.startMin < o.to && o.from < child.endMin);
}

export function buildRoll(room: RoomDayRoll["room"], booked: BookedChild[], day?: CentreDay): RoomDayRoll {
  const open = openMinutes(day);
  const kids = booked.filter((k) => bookingOverlapsOpenHours(k, day));
  const isOpenAt = (mins: number) => open.some((o) => o.from <= mins && mins < o.to);

  const snapshots: RoomTimeSnapshot[] = RATIO_SNAPSHOT_TIMES.map((time) => {
    const mins = timeToMinutes(time)!;
    const present = isOpenAt(mins) ? kids.filter((k) => k.startMin <= mins && mins < k.endMin) : [];
    return {
      time,
      under2: present.filter((k) => k.group === "under2").length,
      over2: present.filter((k) => k.group === "over2").length,
      unknown: present.filter((k) => k.group === "unknown").length,
      total: present.length,
      children: present
        .map((k) => ({ id: k.id, full_name: k.full_name, group: k.group, borderline: k.borderline, ...(k.visiting ? { visiting: true } : {}) }))
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    };
  });

  return {
    room,
    enrolledTotal: kids.length,
    enrolledUnder2: kids.filter((k) => k.group === "under2").length,
    enrolledOver2: kids.filter((k) => k.group === "over2").length,
    enrolledUnknown: kids.filter((k) => k.group === "unknown").length,
    snapshots,
  };
}
