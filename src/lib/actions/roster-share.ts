"use server";

import { isManagementRole } from "@/lib/access";
import { getCurrentProfile } from "@/lib/data/profiles";
import { loadShareRoster } from "@/lib/data/roster-share";
import type { ShareRoster } from "@/lib/roster-share";
import { mondayOfDateString } from "@/lib/utils";

export type ShareRosterResult = { ok: true; roster: ShareRoster } | { ok: false; error: string };

/** Reads the roster for the Share roster preview. Read only: it never
 * approves, saves or sends anything. Managers and admins only. */
export async function getShareRoster(weekStartDate: string, roomId: string | null): Promise<ShareRosterResult> {
  const profile = await getCurrentProfile().catch(() => null);
  if (!profile || !isManagementRole(profile.role)) return { ok: false, error: "Only a manager or admin can share the roster." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartDate) || Number.isNaN(Date.parse(`${weekStartDate}T00:00:00Z`))) return { ok: false, error: "Choose a week to share." };
  try {
    return { ok: true, roster: await loadShareRoster(mondayOfDateString(weekStartDate), roomId) };
  } catch {
    return { ok: false, error: "The roster couldn't be loaded in full, so no image was made. Check your connection and try again." };
  }
}
