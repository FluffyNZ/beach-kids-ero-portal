"use server";

import { revalidatePath } from "next/cache";
import { isManagementRole } from "@/lib/access";
import { getCurrentProfile } from "@/lib/data/profiles";
import { loadShareRoster } from "@/lib/data/roster-share";
import type { ShareRoster } from "@/lib/roster-share";
import { createClient } from "@/lib/supabase/server";
import { mondayOfDateString } from "@/lib/utils";

/** `viewer` is the signed-in person's own id, so their staff order stays theirs on a shared computer. */
export type ShareRosterResult = { ok: true; viewer: string; roster: ShareRoster } | { ok: false; error: string };

/** Reads the roster for the Share roster preview. Read only: it never
 * approves, saves or sends anything. Managers and admins only. */
export async function getShareRoster(weekStartDate: string, roomId: string | null): Promise<ShareRosterResult> {
  const profile = await getCurrentProfile().catch(() => null);
  if (!profile || !isManagementRole(profile.role)) return { ok: false, error: "Only a manager or admin can share the roster." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate) || Number.isNaN(Date.parse(`${weekStartDate}T00:00:00Z`))) return { ok: false, error: "Choose a week to share." };
  try {
    return { ok: true, viewer: profile.id, roster: await loadShareRoster(mondayOfDateString(weekStartDate), roomId) };
  } catch {
    return { ok: false, error: "The roster couldn't be loaded in full, so no image was made. Check your connection and try again." };
  }
}

/** Saves the names people go by on the shared roster. Empty takes one off.
 * Only staff.roster_name changes; full names never do. */
export async function saveRosterNames(names: { staffId: string; name: string }[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await getCurrentProfile().catch(() => null);
  if (!profile || !isManagementRole(profile.role)) return { ok: false, error: "Only a manager or admin can save roster names." };
  if (names.length === 0 || names.length > 200) return { ok: false, error: "There are no names to save." };
  if (names.some((n) => n.name.trim().length > 40)) return { ok: false, error: "Keep each name under 40 characters." };
  let saved = 0;
  for (const n of names) {
    const { data, error } = await (createClient().from("staff") as any).update({ roster_name: n.name.trim() || null }).eq("id", n.staffId).select("id");
    if (error && /roster_name/.test(error.message ?? "")) return { ok: false, error: "Saving names needs the latest database update (migration 0166)." };
    if (!error && data?.length) saved++;
  }
  revalidatePath("/roster");
  for (const n of names) revalidatePath(`/staff/${n.staffId}`);
  if (saved === names.length) return { ok: true };
  return { ok: false, error: saved ? "Some names were saved and some weren't. Try again." : "The names couldn't be saved. Check your connection and try again." };
}
