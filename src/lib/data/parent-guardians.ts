import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isManagementLogin } from "@/lib/data/profiles";
import { displayName } from "@/lib/name-format";
import { sortContacts, type GuardianChild } from "@/lib/children/parent-guardian";

// Children → Parents and guardians: every current child's contacts with the
// "parent or guardian" tick, for a manager to go through in one sitting.

export type ParentGuardianData = { state: "not_authorised" } | { state: "error"; message: string } | { state: "ready"; children: GuardianChild[] };

export async function getParentGuardianList(): Promise<ParentGuardianData> {
  if (!(await isManagementLogin())) return { state: "not_authorised" };
  const db = createClient() as any;
  const [kids, rooms] = await Promise.all([
    db.from("children").select("id, full_name, room_id").eq("status", "active").is("archived_at", null),
    db.from("roster_rooms").select("id, name"),
  ]);
  if (kids.error) return { state: "error", message: kids.error.message };
  const list = (kids.data ?? []) as Array<{ id: string; full_name: string; room_id: string | null }>;
  const roomName = new Map<string, string>(((rooms.data ?? []) as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]));
  const contacts = list.length
    ? await db.from("child_contacts").select("id, child_id, full_name, relationship, email, can_pick_up, forbidden_access, is_parent_guardian").in("child_id", list.map((k) => k.id))
    : { data: [], error: null };
  if (contacts.error) return { state: "error", message: contacts.error.message };
  const rows = (contacts.data ?? []) as any[];
  const children: GuardianChild[] = list
    .map((k) => ({
      id: k.id,
      name: displayName(k.full_name),
      room: k.room_id ? roomName.get(k.room_id) ?? null : null,
      contacts: sortContacts(
        rows.filter((r) => r.child_id === k.id).map((r) => ({
          id: r.id, name: displayName(r.full_name), relationship: r.relationship?.trim() || null, email: r.email?.trim() || null,
          canPickUp: Boolean(r.can_pick_up), noAccess: Boolean(r.forbidden_access), guardian: Boolean(r.is_parent_guardian),
        }))
      ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { state: "ready", children };
}
