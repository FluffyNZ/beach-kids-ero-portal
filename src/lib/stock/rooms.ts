// Order list by room (migration 0087). Room is stored on the order-list
// line only — separate from a product's category and from where it's
// counted in a stocktake.

import { amountLabel, supplierKey } from "./format";
import type { StockItem } from "./types";

/** The rooms that order supplies, in the order the Order List shows them. Matched to roster rooms by name. */
export const ORDER_ROOM_NAMES = ["Tainui", "Ohinemuri", "Pukewa"] as const;
export const CENTRE_LABEL = "Centre";
export const NEEDS_ROOM_LABEL = "Needs a room";

/** "centre", a room id, or "none" (no room chosen yet). */
export type RoomKey = string;
export const CENTRE: RoomKey = "centre";
export const NO_ROOM: RoomKey = "none";

/** What the server needs to know about where an item goes. null = no room. */
export type OrderRoomInput = { roomId: string } | { centre: true } | null;

export type RoomRef = { id: string; name: string };
export type OrderSection = { key: RoomKey; label: string; isRoom: boolean };

export function roomKeyOf(i: Pick<StockItem, "orderRoomId" | "forCentre">): RoomKey {
  if (i.forCentre) return CENTRE;
  return i.orderRoomId ?? NO_ROOM;
}

export function roomInputOf(key: RoomKey): OrderRoomInput {
  if (key === CENTRE) return { centre: true };
  if (key === NO_ROOM) return null;
  return { roomId: key };
}

/** Tainui, Ohinemuri, Pukewa (those that exist as roster rooms) and Centre — the choices when adding or moving an item. */
export function orderSections(rooms: RoomRef[]): OrderSection[] {
  const byName = new Map(rooms.map((r) => [r.name.trim().toLowerCase(), r]));
  const named = ORDER_ROOM_NAMES.map((n) => byName.get(n.toLowerCase())).filter((r): r is RoomRef => Boolean(r));
  return [...named.map((r) => ({ key: r.id, label: r.name, isRoom: true })), { key: CENTRE, label: CENTRE_LABEL, isRoom: false }];
}

export function roomLabel(key: RoomKey, rooms: RoomRef[]): string | null {
  if (key === CENTRE) return CENTRE_LABEL;
  if (key === NO_ROOM) return null;
  return rooms.find((r) => r.id === key)?.name ?? "Room removed";
}

/**
 * Room view: one section per room and Centre (even when empty), any other
 * room that has lines, and "Needs a room" for lines without one — first, so
 * they get noticed. Lines A–Z within a section.
 */
export function groupByRoom<T extends StockItem>(items: T[], rooms: RoomRef[]): Array<OrderSection & { lines: T[] }> {
  const sections: Array<OrderSection & { lines: T[] }> = orderSections(rooms).map((s) => ({ ...s, lines: [] as T[] }));
  const none: T[] = [];
  for (const i of items) {
    const key = roomKeyOf(i);
    if (key === NO_ROOM) {
      none.push(i);
      continue;
    }
    let sec = sections.find((s) => s.key === key);
    if (!sec) {
      sec = { key, label: roomLabel(key, rooms) ?? "Room", isRoom: true, lines: [] };
      sections.splice(sections.length - 1, 0, sec); // before Centre
    }
    sec.lines.push(i);
  }
  const az = (a: T, b: T) => a.itemName.localeCompare(b.itemName, "en-NZ", { sensitivity: "base" });
  sections.forEach((s) => s.lines.sort(az));
  return [...(none.length ? [{ key: NO_ROOM, label: NEEDS_ROOM_LABEL, isRoom: false, lines: none.sort(az) }] : []), ...sections];
}

export type CombinedProduct<T extends StockItem = StockItem> = {
  key: string;
  itemName: string;
  unit: string | null;
  total: number;
  lines: T[];
};

/** Supplier view: the same product in the same purchase unit, added up, with its lines (one per room) underneath. */
export function combineByProduct<T extends StockItem>(items: T[]): CombinedProduct<T>[] {
  const map = new Map<string, CombinedProduct<T>>();
  for (const i of items) {
    const k = supplierKey(i);
    const hit = map.get(k);
    if (hit) {
      hit.lines.push(i);
      hit.total = Math.round((hit.total + Number(i.quantity)) * 100) / 100;
    } else map.set(k, { key: k, itemName: i.itemName, unit: i.unit, total: Number(i.quantity), lines: [i] });
  }
  return Array.from(map.values()).sort((a, b) => a.itemName.localeCompare(b.itemName, "en-NZ", { sensitivity: "base" }));
}

/** "Tainui: 2 packs · Pukewa: 3 packs" (rooms in Order List order; no room last). */
export function roomBreakdown(lines: StockItem[], rooms: RoomRef[]): string {
  const order = [...orderSections(rooms).map((s) => s.key)];
  const rank = (k: RoomKey) => (k === NO_ROOM ? 999 : order.indexOf(k) === -1 ? 500 : order.indexOf(k));
  return lines
    .slice()
    .sort((a, b) => rank(roomKeyOf(a)) - rank(roomKeyOf(b)))
    .map((l) => `${roomLabel(roomKeyOf(l), rooms) ?? NEEDS_ROOM_LABEL}: ${amountLabel(Number(l.quantity), l.unit)}`)
    .join(" · ");
}
