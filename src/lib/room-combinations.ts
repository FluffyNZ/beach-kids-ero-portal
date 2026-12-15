// Combined rooms (0115). Pure and client-safe: on set days, two or more
// rooms are together in one of them (for example Pukewa and Ohinemuri in
// Pukewa over the holidays). Every child and staff member keeps their own
// room; this only changes how the day is counted and shown — ratios, the
// booked sessions roll, My day and Home treat the rooms as one group.
import { weekdaysBetween } from "@/lib/time-away";
import type { RoomDayRoll } from "@/lib/expected-roll";

export type RoomCombination = {
  id: string;
  roomIds: string[];
  hostRoomId: string;
  start: string;
  end: string;
  note: string | null;
};

export const isCombinedOn = (c: Pick<RoomCombination, "start" | "end">, date: string) => c.start <= date && date <= c.end;

/** The combinations in force on a date. */
export function combinationsOn(list: RoomCombination[], date: string): RoomCombination[] {
  return list.filter((c) => isCombinedOn(c, date));
}

/** The room's group on a date, if it's combined then. */
export function combinationFor(list: RoomCombination[], roomId: string, date: string): RoomCombination | null {
  return list.find((c) => isCombinedOn(c, date) && c.roomIds.includes(roomId)) ?? null;
}

/** Host first, then the others in the order given (the roster's room order). */
export function groupRoomIds(c: Pick<RoomCombination, "roomIds" | "hostRoomId">, order: string[] = []): string[] {
  const rank = (id: string) => (order.indexOf(id) === -1 ? 999 : order.indexOf(id));
  return [c.hostRoomId, ...c.roomIds.filter((id) => id !== c.hostRoomId).sort((a, b) => rank(a) - rank(b))];
}

/** "Pukewa + Ohinemuri" */
export function groupName(c: Pick<RoomCombination, "roomIds" | "hostRoomId">, nameOf: (id: string) => string, order: string[] = []): string {
  return groupRoomIds(c, order).map(nameOf).join(" + ");
}

/** "Pukewa + Ohinemuri (in Pukewa)" */
export function combinedLabel(c: Pick<RoomCombination, "roomIds" | "hostRoomId">, nameOf: (id: string) => string, order: string[] = []): string {
  return `${groupName(c, nameOf, order)} (in ${nameOf(c.hostRoomId)})`;
}

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => a.start <= b.end && b.start <= a.end;

/** Why a new combination can't be saved (empty = fine). `existing` = the
 * combinations already planned and not cancelled. */
export function combinationProblems(
  input: { roomIds: string[]; hostRoomId: string; start: string; end: string },
  today: string,
  existing: Array<Pick<RoomCombination, "roomIds" | "start" | "end">>,
  knownRoomIds: string[]
): string[] {
  const out: string[] = [];
  const rooms = Array.from(new Set(input.roomIds));
  if (rooms.some((id) => !knownRoomIds.includes(id))) out.push("Choose rooms from the list.");
  if (rooms.length < 2) out.push("Choose at least two rooms to combine.");
  if (!rooms.includes(input.hostRoomId)) out.push("Choose which of those rooms they'll be in.");
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(input.start) || !iso.test(input.end)) {
    out.push("Choose the first and last day.");
    return out;
  }
  if (input.end < input.start) out.push("The last day is before the first day.");
  else {
    if (input.end < today) out.push("Those dates have passed.");
    const days = (Date.parse(`${input.end}T00:00:00Z`) - Date.parse(`${input.start}T00:00:00Z`)) / 86400000;
    if (days > 366) out.push("Combine rooms for a year at most at a time.");
    if (weekdaysBetween(input.start, input.end) === 0 && !out.length) out.push("Those dates are a weekend, when the centre is closed.");
  }
  const clash = existing.find((e) => e.roomIds.some((id) => rooms.includes(id)) && overlaps(e, input));
  if (clash) out.push(`One of those rooms is already combined then (${clash.start} to ${clash.end}).`);
  return out;
}

/** Replace the members of each combination with one merged item, placed
 * where the host was (or the first member). A combination with fewer than
 * two of its rooms in `items` is left alone. */
export function mergeRoomGroups<T>(items: T[], combos: RoomCombination[], roomIdOf: (item: T) => string | null, merge: (members: T[], combo: RoomCombination) => T): T[] {
  let out = items.slice();
  for (const combo of combos) {
    const members = out.filter((i) => {
      const id = roomIdOf(i);
      return id !== null && combo.roomIds.includes(id);
    });
    if (members.length < 2) continue;
    const ordered = [...members.filter((m) => roomIdOf(m) === combo.hostRoomId), ...members.filter((m) => roomIdOf(m) !== combo.hostRoomId)];
    const merged = merge(ordered, combo);
    const at = out.indexOf(members.find((m) => roomIdOf(m) === combo.hostRoomId) ?? members[0]);
    out = out.flatMap((i, idx) => (idx === at ? [merged] : members.includes(i) ? [] : [i]));
  }
  return out;
}

export type CombinedRoll = RoomDayRoll & {
  /** Set when this is a combined group: its rooms and where they are. */
  combined?: { id: string; roomIds: string[]; hostRoomId: string; hostName: string; roomNames: string[] };
};

/** A day's rolls with combined rooms counted as one group (the host's id
 * and colour, "Pukewa + Ohinemuri" as the name). */
export function mergeRolls(rolls: RoomDayRoll[], combosToday: RoomCombination[]): CombinedRoll[] {
  return mergeRoomGroups<CombinedRoll>(rolls, combosToday, (r) => r.room?.id ?? null, (members, combo) => {
    const host = members[0];
    const names = members.map((m) => m.room!.name);
    return {
      room: { id: host.room!.id, name: names.join(" + "), color: host.room!.color },
      enrolledTotal: members.reduce((s, m) => s + m.enrolledTotal, 0),
      enrolledUnder2: members.reduce((s, m) => s + m.enrolledUnder2, 0),
      enrolledOver2: members.reduce((s, m) => s + m.enrolledOver2, 0),
      enrolledUnknown: members.reduce((s, m) => s + m.enrolledUnknown, 0),
      snapshots: host.snapshots.map((snap, i) => {
        const all = members.map((m) => m.snapshots[i]);
        return {
          time: snap.time,
          under2: all.reduce((s, x) => s + x.under2, 0),
          over2: all.reduce((s, x) => s + x.over2, 0),
          unknown: all.reduce((s, x) => s + x.unknown, 0),
          total: all.reduce((s, x) => s + x.total, 0),
          children: all.flatMap((x) => x.children).sort((a, b) => a.full_name.localeCompare(b.full_name)),
        };
      }),
      combined: { id: combo.id, roomIds: members.map((m) => m.room!.id), hostRoomId: host.room!.id, hostName: host.room!.name, roomNames: names },
    };
  });
}
