// What someone is doing on a rostered shift — the one set of rules the
// roster grid, printout, room board, coverage and "Copy previous week" all
// use. A shift is either in a room (Tainui / Pukewa / Ohinemuri) or one of
// the no-room roles: Float, Admin or Event (migrations 0075/0076).
//
// Older shifts were saved in a room literally called "Float"; those are
// read as Float shifts here, without changing the saved record. A staff
// member's usual room (on their profile) never decides where a shift goes.

import type { RosterRoom, RosterShift } from "@/lib/types";

export type ShiftRole = "float" | "admin" | "event";
export type ShiftActivity = { kind: "room"; roomId: string } | { kind: ShiftRole };

export const ROLE_LABEL: Record<ShiftRole, string> = { float: "Float", admin: "Admin", event: "Event" };
export const ROLE_SECTION_LABEL: Record<ShiftRole, string> = { float: "Float cover", admin: "Admin", event: "Event" };

/** The old "Float" roster room, if it still exists (kept for history). */
export function floatRoomIdOf(rooms: Pick<RosterRoom, "id" | "name">[]): string | null {
  return rooms.find((r) => r.name.trim().toLowerCase() === "float")?.id ?? null;
}

/** Real rooms a shift can be in — everything except the old Float room. */
export function shiftRooms<T extends Pick<RosterRoom, "id" | "name">>(rooms: T[]): T[] {
  const floatId = floatRoomIdOf(rooms);
  return rooms.filter((r) => r.id !== floatId);
}

type ShiftLike = Pick<RosterShift, "room_id" | "notes"> & { role?: string | null };

export function shiftActivity(shift: ShiftLike, floatRoomId: string | null): ShiftActivity {
  const role = shift.role ?? null;
  if (role === "float" || role === "admin" || role === "event") return { kind: role };
  if (shift.room_id && shift.room_id === floatRoomId) return { kind: "float" };
  if (shift.room_id) return { kind: "room", roomId: shift.room_id };
  // A room-less shift saved before roles existed: go by its note.
  const note = shift.notes ?? "";
  if (/^admin\b/i.test(note)) return { kind: "admin" };
  if (/party|event/i.test(note)) return { kind: "event" };
  return { kind: "float" };
}

export function activityKey(a: ShiftActivity): string {
  return a.kind === "room" ? `room:${a.roomId}` : a.kind;
}

const toMinutes = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Rostered hours for a set of shifts — every kind counts, Float and Admin included. */
export function rosteredHours(shifts: Pick<RosterShift, "start_time" | "end_time">[]): number {
  const minutes = shifts.reduce((sum, s) => sum + Math.max(0, toMinutes(s.end_time) - toMinutes(s.start_time)), 0);
  return Math.round((minutes / 60) * 100) / 100;
}

/** "9:00–11:00am"-style period for a float's recorded room cover. */
export function coverPeriod(shift: Pick<RosterShift, "cover_start" | "cover_end">): { from: string; to: string } | null {
  return shift.cover_start && shift.cover_end ? { from: shift.cover_start.slice(0, 5), to: shift.cover_end.slice(0, 5) } : null;
}
