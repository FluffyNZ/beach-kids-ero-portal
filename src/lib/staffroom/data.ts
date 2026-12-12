import "server-only";
import type { RestrictionRow } from "@/lib/children/records";
import { contactEntriesByChild } from "@/lib/children/contact-entries";
import { nzTodayDateString } from "@/lib/utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasValidStaffroomSession } from "./session";
import type { ChildEntry, RoomGroup, StaffroomDirectory } from "./types";

// Reads children's contacts for the contacts (PIN) page, grouped by room.
//
// This uses the service-role (admin) client on purpose: the PIN page has no
// Supabase login of its own (see session.ts), so the normal RLS-governed
// client would see nothing. That makes this file the one place that bypasses
// RLS for this feature, so the guard rails are strict:
//   1. It refuses to run at all unless the request carries a valid, unexpired
//      contacts-PIN session — the page checks too, this is the backstop.
//   2. It only ever reads three things: active children's names and rooms,
//      room names, and those children's contacts. Every query names its
//      columns explicitly — no staff, fees, health or other records are read,
//      so none of it can ever reach the PIN page.
//   3. A Forbidden Access person's phone numbers are dropped here, before
//      anything is sent to the browser.

type ChildRow = { id: string; full_name: string; room_id: string | null };
type RoomRow = { id: string; name: string; sort_order: number | null };
type ChildContactRow = {
  id: string;
  child_id: string;
  full_name: string;
  relationship: string | null;
  phone: string | null;
  alt_phone: string | null;
  is_primary_caregiver: boolean;
  is_emergency_contact: boolean;
  can_pick_up: boolean;
  conditional_access: boolean;
  forbidden_access: boolean;
  notes: string | null;
};

const NO_ROOM_ID = "no-room";

function byName(a: string, b: string): number {
  return a.localeCompare(b, "en-NZ", { sensitivity: "base" });
}

export async function getStaffroomDirectory(): Promise<StaffroomDirectory> {
  if (!hasValidStaffroomSession()) {
    throw new Error("The contacts page is locked.");
  }

  const admin = createAdminClient();

  const [childResult, roomResult] = await Promise.all([
    admin.from("children").select("id, full_name, room_id").eq("status", "active"),
    admin.from("roster_rooms").select("id, name, sort_order"),
  ]);
  if (childResult.error) throw new Error(`Could not load children: ${childResult.error.message}`);
  if (roomResult.error) throw new Error(`Could not load rooms: ${roomResult.error.message}`);

  const childRows = (childResult.data ?? []) as ChildRow[];
  const roomRows = (roomResult.data ?? []) as RoomRow[];

  let contactRows: ChildContactRow[] = [];
  if (childRows.length > 0) {
    const contactResult = await admin
      .from("child_contacts")
      .select(
        "id, child_id, full_name, relationship, phone, alt_phone, is_primary_caregiver, is_emergency_contact, can_pick_up, conditional_access, forbidden_access, notes"
      )
      .in(
        "child_id",
        childRows.map((c) => c.id)
      );
    if (contactResult.error) throw new Error(`Could not load children's contacts: ${contactResult.error.message}`);
    contactRows = (contactResult.data ?? []) as ChildContactRow[];
  }

  // Access and collection restrictions (migration 0084) — only the
  // person's name, the kind and the staff instruction; private background
  // notes and documents are never loaded here.
  let restrictionRows: RestrictionRow[] = [];
  if (childRows.length > 0) {
    const r = await admin
      .from("child_access_restrictions")
      .select("id, child_id, person_name, contact_id, person_id, kind, restriction_text, staff_instructions, starts_on, ends_on, archived_at")
      .in("child_id", childRows.map((c) => c.id))
      .is("archived_at", null);
    if (!r.error) restrictionRows = (r.data ?? []) as RestrictionRow[];
  }
  const today = nzTodayDateString();
  const fullRows = await (async () => {
    // person_id isn't in the select above on older databases; fetch it
    // separately so linked restrictions still match.
    if (childRows.length === 0) return new Map<string, string | null>();
    const r = await admin.from("child_contacts").select("id, person_id").in("child_id", childRows.map((c) => c.id));
    return new Map<string, string | null>(((r.data ?? []) as any[]).map((x) => [x.id, x.person_id ?? null]));
  })();

  // Who may collect and whose number is shown: the shared rule in
  // lib/children/contact-entries.ts (forbidden and restricted people never
  // appear as able to collect, and their numbers are dropped here).
  const contactsByChild = contactEntriesByChild(
    contactRows.map((row) => ({ ...row, person_id: fullRows.get(row.id) ?? null })),
    restrictionRows,
    today
  );

  const roomById = new Map<string, RoomRow>(roomRows.map((r): [string, RoomRow] => [r.id, r]));
  const groups = new Map<string, RoomGroup>();

  childRows.forEach((child) => {
    const room = child.room_id ? roomById.get(child.room_id) : undefined;
    const groupId = room ? room.id : NO_ROOM_ID;
    const group = groups.get(groupId) ?? { id: groupId, name: room ? room.name : "No room set", children: [] };
    const entry: ChildEntry = {
      id: child.id,
      name: child.full_name.trim(),
      contacts: contactsByChild.get(child.id) ?? [],
    };
    group.children.push(entry);
    groups.set(groupId, group);
  });

  const rooms = Array.from(groups.values())
    .map((group) => ({ ...group, children: group.children.slice().sort((a, b) => byName(a.name, b.name)) }))
    .sort((a, b) => {
      // Rooms in the centre's own order (the roster's sort order); "No room
      // set" always last.
      if (a.id === NO_ROOM_ID) return 1;
      if (b.id === NO_ROOM_ID) return -1;
      const orderA = roomById.get(a.id)?.sort_order ?? Number.MAX_SAFE_INTEGER;
      const orderB = roomById.get(b.id)?.sort_order ?? Number.MAX_SAFE_INTEGER;
      return orderA - orderB || byName(a.name, b.name);
    });

  return { rooms };
}
