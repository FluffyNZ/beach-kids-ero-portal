"use server";

import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { phoneMatches, phonePattern, searchTerm } from "@/lib/home/desk";
import { displayName } from "@/lib/name-format";

export type SearchHit = { id: string; title: string; detail: string | null; href: string };
export type HomeSearchResult = { children: SearchHit[]; contacts: SearchHit[]; staff: SearchHit[] } | { error: string };

const PER_GROUP = 6;
/** Rows read per query before the best few are kept. */
const READ = 20;

type ChildHit = { id: string; full_name: string; preferred_name?: string | null; status: string; room_id: string | null };
type ContactHit = { id: string; child_id: string; full_name: string; relationship: string | null; phone: string | null; alt_phone: string | null; forbidden_access: boolean | null };
type StaffHit = { id: string; full_name: string; role: string | null; status: string; mobile_phone: string | null };

function unique<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

/** Search from Home: children, whānau and contacts, and staff, by name,
 * preferred name or phone number. Management logins only (the database
 * would return nothing to anyone else in any case). It reads; it never
 * changes anything, and it doesn't look in notes, emails or documents. */
export async function searchHome(query: string): Promise<HomeSearchResult> {
  const refused = await managementOnly();
  if (refused) return { error: refused };

  const term = searchTerm(query);
  if (!term) return { children: [], contacts: [], staff: [] };

  const supabase = createClient();
  const contains = `%${term.text}%`;
  const phone = term.digits ? phonePattern(term.digits) : null;
  const none = Promise.resolve({ data: [] as unknown[], error: null });
  const contactColumns = "id, child_id, full_name, relationship, phone, alt_phone, forbidden_access";
  const staffColumns = "id, full_name, role, status, mobile_phone";

  const [childByName, childByPreferred, contactByName, contactByPhone, contactByAltPhone, staffByName, staffByPhone] = await Promise.all([
    supabase.from("children").select("id, full_name, preferred_name, status, room_id").ilike("full_name", contains).limit(READ),
    supabase.from("children").select("id, full_name, preferred_name, status, room_id").ilike("preferred_name", contains).limit(READ),
    supabase.from("child_contacts").select(contactColumns).ilike("full_name", contains).limit(READ),
    phone ? supabase.from("child_contacts").select(contactColumns).ilike("phone", phone).limit(READ * 3) : none,
    phone ? supabase.from("child_contacts").select(contactColumns).ilike("alt_phone", phone).limit(READ * 3) : none,
    supabase.from("staff").select(staffColumns).ilike("full_name", contains).limit(READ),
    phone ? supabase.from("staff").select(staffColumns).ilike("mobile_phone", phone).limit(READ * 3) : none,
  ]);
  // Preferred names arrived in a later update; without it that one lookup is skipped.
  if (childByName.error || contactByName.error || contactByPhone.error || contactByAltPhone.error || staffByName.error || staffByPhone.error) {
    return { error: "Search couldn't be loaded. Try again in a moment." };
  }

  const byName = (a: { full_name: string }, b: { full_name: string }) => a.full_name.localeCompare(b.full_name, "en-NZ", { sensitivity: "base" });
  const activeFirst = (a: { status: string }, b: { status: string }) => Number(a.status !== "active") - Number(b.status !== "active");

  // --- Children -------------------------------------------------------------
  const childRows = unique([...((childByName.data ?? []) as ChildHit[]), ...(childByPreferred.error ? [] : ((childByPreferred.data ?? []) as ChildHit[]))])
    .sort((a, b) => activeFirst(a, b) || byName(a, b))
    .slice(0, PER_GROUP);

  // --- Whānau and contacts ----------------------------------------------------
  const contactRows = unique([
    ...((contactByName.data ?? []) as ContactHit[]),
    ...[...((contactByPhone.data ?? []) as ContactHit[]), ...((contactByAltPhone.data ?? []) as ContactHit[])].filter(
      (c) => phoneMatches(c.phone, term.digits) || phoneMatches(c.alt_phone, term.digits)
    ),
  ])
    .sort(byName)
    .slice(0, PER_GROUP);

  // --- Staff ------------------------------------------------------------------
  const staffRows = unique([
    ...((staffByName.data ?? []) as StaffHit[]),
    ...((staffByPhone.data ?? []) as StaffHit[]).filter((s) => phoneMatches(s.mobile_phone, term.digits)),
  ])
    .sort((a, b) => activeFirst(a, b) || byName(a, b))
    .slice(0, PER_GROUP);

  // Names to go with the hits: each child's room, and whose contact someone is.
  const contactChildIds = Array.from(new Set(contactRows.map((c) => c.child_id)));
  const [roomsResult, contactChildren] = await Promise.all([
    childRows.some((c) => c.room_id) ? supabase.from("roster_rooms").select("id, name") : none,
    contactChildIds.length > 0 ? supabase.from("children").select("id, full_name").in("id", contactChildIds) : none,
  ]);
  const roomName = new Map<string, string>(((roomsResult.data ?? []) as Array<{ id: string; name: string }>).map((r): [string, string] => [r.id, r.name]));
  const childName = new Map<string, string>(((contactChildren.data ?? []) as Array<{ id: string; full_name: string }>).map((c): [string, string] => [c.id, c.full_name]));

  return {
    children: childRows.map((c) => ({
      id: c.id,
      title: c.preferred_name?.trim() && c.preferred_name.trim() !== c.full_name ? `${c.full_name} (${c.preferred_name.trim()})` : c.full_name,
      detail: [c.room_id ? roomName.get(c.room_id) ?? null : null, c.status !== "active" ? "No longer enrolled" : null].filter(Boolean).join(" · ") || null,
      href: `/children/${c.id}`,
    })),
    contacts: contactRows.map((c) => {
      const child = childName.get(c.child_id);
      const whose = child ? (c.relationship?.trim() ? `${c.relationship.trim()} of ${displayName(child)}` : `Contact for ${displayName(child)}`) : c.relationship?.trim() || null;
      return {
        id: c.id,
        title: c.full_name,
        // Someone marked "no access" is found by name, with the warning and
        // without their number.
        detail: [whose, c.forbidden_access ? "Marked no access" : c.phone?.trim() || c.alt_phone?.trim() || null].filter(Boolean).join(" · ") || null,
        href: `/children/${c.child_id}?tab=contacts`,
      };
    }),
    staff: staffRows.map((s) => ({
      id: s.id,
      title: s.full_name,
      detail: [s.role?.trim() || null, s.status !== "active" ? "No longer working here" : null].filter(Boolean).join(" · ") || null,
      href: `/staff/${s.id}`,
    })),
  };
}
