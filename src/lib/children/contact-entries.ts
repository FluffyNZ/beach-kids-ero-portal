// One rule, used wherever staff look up who to call and who may collect a
// child (the PIN contacts page and the kaiako child card): a person marked
// Forbidden Access, or covered by a current access restriction, is never
// shown as able to collect and their phone number is never passed on.
// Pure — no database access here.

import { restrictionActive, restrictionFor, type RestrictionRow } from "@/lib/children/records";
import type { ChildContactEntry } from "@/lib/staffroom/types";

export type ContactEntryRow = {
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
  person_id?: string | null;
};

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function byName(a: string, b: string): number {
  return a.localeCompare(b, "en-NZ", { sensitivity: "base" });
}

/** Forbidden Access people first (so the warning is the first thing read),
 * then primary caregivers, then emergency contacts, then everyone else. */
function contactRank(contact: ChildContactEntry): number {
  if (contact.forbidden) return 0;
  if (contact.isPrimaryCaregiver) return 1;
  if (contact.isEmergency) return 2;
  return 3;
}

export function toContactEntry(row: ContactEntryRow): ChildContactEntry {
  const forbidden = Boolean(row.forbidden_access);
  return {
    id: row.id,
    name: row.full_name.trim(),
    relationship: clean(row.relationship),
    // A Forbidden Access person's number never leaves the server — the page
    // only needs their name, to warn staff.
    phone: forbidden ? null : clean(row.phone),
    altPhone: forbidden ? null : clean(row.alt_phone),
    isPrimaryCaregiver: Boolean(row.is_primary_caregiver),
    // Forbidden always wins over the other markers, even if a row were
    // somehow saved with both.
    isEmergency: !forbidden && Boolean(row.is_emergency_contact),
    canPickUp: !forbidden && Boolean(row.can_pick_up),
    conditionalAccess: Boolean(row.conditional_access),
    forbidden,
    notes: clean(row.notes),
  };
}

/** Each child's contacts as staff should see them today, keyed by child id
 * and already in reading order. `restrictions` are the children's
 * non-archived access restrictions (dates are checked here). */
export function contactEntriesByChild(contacts: ContactEntryRow[], restrictions: RestrictionRow[], today: string): Map<string, ChildContactEntry[]> {
  const byChild = new Map<string, ChildContactEntry[]>();
  contacts.forEach((row) => {
    const list = byChild.get(row.child_id) ?? [];
    const entry = toContactEntry(row);
    const restriction = restrictionFor({ id: row.id, child_id: row.child_id, full_name: row.full_name, person_id: row.person_id ?? null }, restrictions, today);
    if (restriction) {
      // Never shown as able to collect while a restriction applies.
      entry.canPickUp = false;
      entry.isEmergency = false;
      entry.notes = restriction.staff_instructions;
      if (restriction.kind === "conditional_only") entry.conditionalAccess = true;
      else {
        entry.forbidden = true;
        entry.phone = null;
        entry.altPhone = null;
      }
    }
    list.push(entry);
    byChild.set(row.child_id, list);
  });
  // Restricted people who aren't on the contact list still need a warning.
  restrictions
    .filter((r) => restrictionActive(r, today))
    .forEach((r) => {
      const list = byChild.get(r.child_id) ?? [];
      if (list.some((e) => e.name.toLowerCase().trim() === r.person_name.toLowerCase().trim())) return;
      list.push({
        id: `restriction-${r.id}`,
        name: r.person_name.trim(),
        relationship: null,
        phone: null,
        altPhone: null,
        isPrimaryCaregiver: false,
        isEmergency: false,
        canPickUp: false,
        conditionalAccess: r.kind === "conditional_only",
        forbidden: r.kind !== "conditional_only",
        notes: r.staff_instructions,
      });
      byChild.set(r.child_id, list);
    });
  byChild.forEach((list, childId) => {
    byChild.set(
      childId,
      list.slice().sort((a, b) => contactRank(a) - contactRank(b) || byName(a.name, b.name))
    );
  });
  return byChild;
}
