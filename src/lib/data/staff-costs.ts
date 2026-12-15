import "server-only";
// Roster → Staff costs (no migration: reads only). Admin logins only — the
// same people who can see pay rates on a staff profile. Every function here
// checks first and returns nothing at all to anyone else, so no rate or
// cost is ever put in a page for them, hidden or not.
import * as React from "react";
import { cookies } from "next/headers";
import { getCurrentProfile } from "@/lib/data/profiles";
import { loadPayWeekInputs } from "@/lib/data/payroll-week";
import { getDayStatuses } from "@/lib/data/day-status";
import { getRosterWeekByStartDate } from "@/lib/data/roster";
import { addDays, formatTime } from "@/lib/utils";
import { isClosedKind } from "@/lib/day-status";
import { floatRoomIdOf, shiftActivity, ROLE_LABEL } from "@/lib/roster-activity";
import { costWeek, previewContext, type CostPreviewContext, type CostShift, type CostWeek, type CostWeekInput } from "@/lib/staff-costs";

const perRequest: <F extends (...args: any[]) => any>(fn: F) => F = (React as any).cache ?? ((fn: any) => fn);

/** The Show costs switch on the weekly roster (this browser only; off by default). */
export const SHOW_COSTS_COOKIE = "ed_roster_costs";

/** Can the signed-in login see staff costs? An active admin login: the
 * login that sees pay rates (Staff → Employment → Pay rate). */
export const canSeeStaffCosts = perRequest(async function canSeeStaffCosts(): Promise<boolean> {
  const me = await getCurrentProfile();
  return me?.role === "admin" && (me as { active?: boolean }).active !== false;
});

/** Show costs is on for this browser AND the login may see them. */
export async function showCostsOn(): Promise<boolean> {
  if (!(await canSeeStaffCosts())) return false;
  try {
    return cookies().get(SHOW_COSTS_COOKIE)?.value === "1";
  } catch {
    return false;
  }
}

export type StaffCostsData = {
  weekStart: string;
  week: CostWeek;
  preview: CostPreviewContext;
  /** Usual room for each person listed (for the day breakdown). */
  roster: { status: "draft" | "approved" | null; needsReview: boolean; hasShifts: boolean };
  /** Confirmed hours worked, from Hours & pay, kept apart from the estimate. */
  hoursWorkedReady: boolean;
};

/** The week's costs, or null for anyone who isn't allowed to see them. */
export const getStaffCostWeek = perRequest(async function getStaffCostWeek(weekStart: string): Promise<StaffCostsData | null> {
  if (!(await canSeeStaffCosts())) return null;
  const friday = addDays(weekStart, 4);
  const [inputs, dayStatus, rosterWeek] = await Promise.all([
    loadPayWeekInputs(weekStart, { withPay: true, fullShifts: true }),
    getDayStatuses(weekStart, friday).catch(() => null),
    getRosterWeekByStartDate(weekStart).catch(() => null),
  ]);
  const { dates, holidays, people, shiftRows, roomRows, usualHoursFor, leaveFor, confirmedFor, ready } = inputs;
  const floatRoomId = floatRoomIdOf(roomRows);
  const roomName = new Map(roomRows.map((r) => [r.id, r.name]));
  const roomColor = new Map(roomRows.map((r) => [r.id, r.color ?? null]));
  const nameOf = new Map(people.map((p) => [p.id, p.full_name]));
  const closed: Record<string, string | null> = {};
  for (const d of dates) {
    const st = dayStatus?.statuses?.[d];
    closed[d] = st && isClosedKind(st.kind) ? st.label ?? st.reason ?? "Centre closed" : null;
  }
  const toShift = (s: (typeof shiftRows)[number]): CostShift => {
    const a = shiftActivity({ room_id: s.room_id ?? null, notes: s.notes ?? null, role: s.role ?? null }, floatRoomId);
    const coverRoom = a.kind === "float" && s.cover_room_id && s.cover_start && s.cover_end ? roomName.get(s.cover_room_id) ?? null : null;
    return {
      id: String(s.id),
      date: s.shift_date,
      start: s.start_time.slice(0, 5),
      end: s.end_time.slice(0, 5),
      activity: a.kind === "room" ? roomName.get(a.roomId) ?? "Room" : ROLE_LABEL[a.kind],
      kind: a.kind,
      roomId: a.kind === "room" ? a.roomId : null,
      color: a.kind === "room" ? roomColor.get(a.roomId) ?? null : null,
      coveringFor: s.covering_for_staff_id ? nameOf.get(s.covering_for_staff_id) ?? "staff leave" : null,
      note: coverRoom ? `Covers ${coverRoom} ${formatTime(s.cover_start!)}–${formatTime(s.cover_end!)}` : null,
    };
  };
  const input: CostWeekInput = {
    dates,
    holidays,
    closed,
    people: people.map((p) => ({
      id: p.id,
      name: p.full_name,
      rate: p.pay_rate ?? null,
      contractType: p.contract_type ?? null,
      shifts: shiftRows.filter((s) => s.staff_id === p.id).map(toShift),
      leave: leaveFor(p.id),
      usualHours: usualHoursFor(p.id),
      confirmed: confirmedFor(p.id),
    })),
  };
  const week = costWeek(input);
  // Only people in the week (or active staff who could be added) go to the preview.
  const listed = new Set(week.people.map((p) => p.id));
  const preview = previewContext(weekStart, { ...input, people: input.people.filter((p) => listed.has(p.id) || people.find((x) => x.id === p.id)?.status === "active") }, week);
  return {
    weekStart,
    week,
    preview,
    roster: { status: rosterWeek?.status ?? null, needsReview: Boolean(rosterWeek?.needs_review), hasShifts: Boolean(rosterWeek?.shifts.length) },
    hoursWorkedReady: ready,
  };
});
