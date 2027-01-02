// The order staff appear in on the shared roster image (p221), when a
// manager has changed it for one week. A display preference only: it never
// decides who is on the image, and nothing on the roster changes.
//
// Kept in this browser, for one signed-in person, centre, week and room.
// It holds staff ids and nothing else: no names, leave or shifts.

import type { SharePerson } from "@/lib/roster-share";

export type OrderScope = { userId: string; centre: string; week: string; roomId: string | null };

/** The latest people, in the saved order. The roster decides who is here:
 * anyone new goes at the bottom, anyone gone is left out, and nobody can be
 * listed twice or lost, whatever the saved order says. */
export function applyOrder<T extends { key: string }>(people: T[], order: readonly string[] | null): T[] {
  if (!order?.length) return people;
  const left = new Map(people.map((p) => [p.key, p]));
  const out: T[] = [];
  for (const key of order) {
    const p = left.get(key);
    if (!p) continue;
    out.push(p);
    left.delete(key);
  }
  return [...out, ...people.filter((p) => left.has(p.key))];
}

/** Anyone with an actual shift in this image, then everyone else, each group
 * keeping the order it was in. Leave, on call and "Other room" aren't shifts. */
export function workingFirst<T extends Pick<SharePerson, "key" | "days">>(people: T[]): string[] {
  const works = (p: T) => p.days.some((d) => d.some((e) => e.kind === "shift"));
  return [...people.filter(works), ...people.filter((p) => !works(p))].map((p) => p.key);
}

/** The keys with the one at `from` moved to `to`. */
export function moveKey(keys: string[], from: number, to: number): string[] {
  const at = Math.max(0, Math.min(keys.length - 1, to));
  if (from < 0 || from >= keys.length || at === from) return keys;
  const out = keys.filter((_, i) => i !== from);
  out.splice(at, 0, keys[from]);
  return out;
}

const PREFIX = "earlydesk:roster-share-order:v1";
export const orderKey = (s: OrderScope) => [PREFIX, s.userId, s.centre, s.week, s.roomId ?? "all"].map(encodeURIComponent).join("|");

/** Used when the browser won't store anything, so the order still holds until Earlydesk is reloaded. */
const memory = new Map<string, string[]>();

/** The saved order, or null when there isn't one. Anything unreadable counts as none. */
export function readOrder(scope: OrderScope): string[] | null {
  const key = orderKey(scope);
  const held = memory.get(key);
  if (held) return held;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!Array.isArray(saved)) return null;
    const keys = Array.from(new Set(saved.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 100)));
    return keys.length ? keys : null;
  } catch {
    return null;
  }
}

/** Saves an order, or clears it with null. False when this browser couldn't keep it. */
export function writeOrder(scope: OrderScope, order: string[] | null): boolean {
  const key = orderKey(scope);
  memory.delete(key);
  try {
    if (order) localStorage.setItem(key, JSON.stringify(order));
    else localStorage.removeItem(key);
    return true;
  } catch {
    if (order) memory.set(key, order);
    return false;
  }
}
