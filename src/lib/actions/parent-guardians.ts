"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";

// Children → Parents and guardians. Changes only the "parent or guardian"
// tick on the contacts sent, and only for a manager or admin login. It never
// touches pick-up rights, access restrictions, family logins or anything else.

export type GuardianSaveResult = { ok: true; changed: number } | { ok: false; error: string };
const ID = /^[\w-]{1,64}$/;

export async function saveParentGuardians(changes: Array<{ contactId: string; guardian: boolean }>): Promise<GuardianSaveResult> {
  if (!(await isManagementLogin())) return { ok: false, error: "This needs a manager or admin login." };
  const wanted = new Map<string, boolean>();
  for (const c of Array.isArray(changes) ? changes : []) if (typeof c?.contactId === "string" && ID.test(c.contactId) && typeof c.guardian === "boolean") wanted.set(c.contactId, c.guardian);
  if (!wanted.size) return { ok: true, changed: 0 };
  if (wanted.size > 500) return { ok: false, error: "That's too many at once. Save in smaller lots." };
  const db = createClient() as any;
  const { data: found, error } = await db.from("child_contacts").select("id, child_id, is_parent_guardian").in("id", Array.from(wanted.keys()));
  if (error) return { ok: false, error: `Couldn't load the contacts: ${error.message}` };
  const rows = (found ?? []) as Array<{ id: string; child_id: string; is_parent_guardian: boolean | null }>;
  if (rows.length !== wanted.size) return { ok: false, error: "Some of those contacts have changed. Reload the page and try again." };
  const differs = rows.filter((r) => Boolean(r.is_parent_guardian) !== wanted.get(r.id));
  for (const value of [true, false]) {
    const ids = differs.filter((r) => wanted.get(r.id) === value).map((r) => r.id);
    if (!ids.length) continue;
    const { error: e } = await db.from("child_contacts").update({ is_parent_guardian: value }).in("id", ids);
    if (e) return { ok: false, error: `Couldn't save: ${e.message}` };
  }
  revalidatePath("/children/contacts/parents");
  revalidatePath("/children/welcome");
  for (const childId of Array.from(new Set(differs.map((r) => r.child_id)))) revalidatePath(`/children/${childId}`);
  return { ok: true, changed: differs.length };
}
