import "server-only";
// Booked days that change from a future Monday (0163, p213). A scheduled
// change waits in its own table and is copied into the child's current
// booking the week it starts. Until then anything that looks at a future week
// (fees, the profile, rolls) reads it alongside the current booking.
//
// Before 0163 is run there are no scheduled changes and nothing here fails.

import type { createClient } from "@/lib/supabase/server";
import { bookingFromRow, DAYS, type BookingVersion } from "@/lib/fees/agreement";

type Client = ReturnType<typeof createClient>;

export type BookingChangeRow = {
  id: string;
  child_id: string;
  effective_from: string;
  created_at: string;
  created_by: string | null;
  [k: string]: unknown;
};

// Before 0163 is in place the table and functions aren't there. Once that's been seen, don't ask again for a few
// minutes: these are read on most pages, and there's nothing to find until the update is run.
let notReadyUntil = 0;
const QUIET_MS = 5 * 60 * 1000;
const quiet = () => Date.now() < notReadyUntil;

const missing = (e: any) => /child_booking_changes|booking_change|does not exist|schema cache|PGRST20[25]|42P01|42883/i.test(`${e?.code ?? ""} ${e?.message ?? ""}`);

/** Changes still waiting to start. `ready` is false until 0163 is in place. */
export async function readPendingBookingChanges(supabase: Client, childIds?: string[]): Promise<{ ready: boolean; ok: boolean; rows: BookingChangeRow[] }> {
  if (childIds && childIds.length === 0) return { ready: true, ok: true, rows: [] };
  if (quiet()) return { ready: false, ok: true, rows: [] };
  let q = (supabase.from("child_booking_changes") as any).select("*").is("cancelled_at", null).is("applied_at", null);
  if (childIds) q = q.in("child_id", childIds);
  const { data, error } = await q;
  if (error) {
    if (missing(error)) notReadyUntil = Date.now() + QUIET_MS;
    return { ready: !missing(error), ok: missing(error), rows: [] };
  }
  return { ready: true, ok: true, rows: ((data ?? []) as any[]).map((r) => ({ ...r, effective_from: String(r.effective_from).slice(0, 10) })) };
}

/** A waiting change as a booking version, so the one fee calculation picks it for the weeks it covers. */
export function changeAsVersion(r: BookingChangeRow): BookingVersion {
  return { ...bookingFromRow({ ...r, tbc: false }), id: `change:${r.id}` };
}

/** Copies changes whose week has arrived into current bookings. Quietly does nothing before 0163. */
export async function applyDueBookingChanges(supabase: Client): Promise<void> {
  if (quiet()) return;
  try {
    const { error } = await (supabase as any).rpc("booking_changes_apply_due");
    if (error && missing(error)) notReadyUntil = Date.now() + QUIET_MS;
  } catch {
    // Not there yet, or a network blip: the next page load tries again.
  }
}

/**
 * Current booking rows (child_enrolled_schedule) with any change that has
 * started by `onDate` laid over the top, so a roll or ratio for a future week
 * already shows the new days. Only the columns already on each row are changed.
 */
export async function overlayBookingChanges<T extends { child_id: string }>(supabase: Client, rows: T[], onDate: string, onReadError?: () => void): Promise<T[]> {
  const pending = await readPendingBookingChanges(supabase);
  if (!pending.ok) onReadError?.();
  if (!pending.rows.length) return rows;
  const latest = new Map<string, BookingChangeRow>();
  for (const r of pending.rows.filter((x) => x.effective_from <= onDate).sort((a, b) => a.effective_from.localeCompare(b.effective_from) || a.created_at.localeCompare(b.created_at))) latest.set(r.child_id, r);
  if (!latest.size) return rows;
  const seen = new Set<string>();
  const out = rows.map((row) => {
    const c = latest.get(row.child_id);
    seen.add(row.child_id);
    if (!c) return row;
    const next: any = { ...row };
    for (const d of DAYS) for (const k of [`${d}_start`, `${d}_end`]) if (k in next) next[k] = (c as any)[k] ?? null;
    return next as T;
  });
  return out;
}
