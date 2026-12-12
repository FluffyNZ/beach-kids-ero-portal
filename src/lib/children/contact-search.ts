// Which people already in Earlydesk to offer when adding a contact to a
// child: the rule, kept free of database access so it can be tested.

export type ContactSearchRow = {
  id: string;
  child_id: string;
  person_id: string | null;
  full_name: string;
  relationship: string | null;
  phone: string | null;
  alt_phone: string | null;
  forbidden_access: boolean | null;
};

export type ContactSearchHit = {
  /** The contact record that would be linked from. */
  contactId: string;
  full_name: string;
  relationship: string | null;
  phone: string | null;
  /** The children whose records this person is already on. */
  children: string[];
  childIds: string[];
  /** Already a contact for one of this child's siblings. */
  fromSibling: boolean;
};

const name = (n: string | null | undefined) => (n ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const digits = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "");

/** The people found on OTHER children's records, as they should be offered:
 *  - never someone marked "no access" on the record they were found on;
 *  - never someone this child already has (the same linked person, or the
 *    same name and number);
 *  - one line per person, naming the children they're already a contact for
 *    (records linked as one person, or with the same name and number, are
 *    the same person; the same name with a different number is not). */
export function contactsToOffer(
  rows: ContactSearchRow[],
  own: Array<{ person_id: string | null; full_name: string; phone: string | null }>,
  childName: Map<string, string>,
  max = 8,
  siblingIds: Set<string> = new Set()
): ContactSearchHit[] {
  const ownPeople = new Set(own.map((c) => c.person_id).filter((id): id is string => Boolean(id)));
  const ownNameNumber = new Set(own.map((c) => `${name(c.full_name)}|${digits(c.phone)}`));
  const groups = new Map<string, { first: ContactSearchRow; children: Set<string>; childIds: Set<string> }>();
  for (const r of rows) {
    if (r.forbidden_access) continue;
    if (r.person_id && ownPeople.has(r.person_id)) continue;
    const nameNumber = `${name(r.full_name)}|${digits(r.phone)}`;
    if (ownNameNumber.has(nameNumber)) continue;
    const key = r.person_id ? `person:${r.person_id}` : `same:${nameNumber}`;
    const group = groups.get(key) ?? { first: r, children: new Set<string>(), childIds: new Set<string>() };
    const child = childName.get(r.child_id);
    if (child) group.children.add(child);
    group.childIds.add(r.child_id);
    groups.set(key, group);
  }
  return Array.from(groups.values())
    .map(({ first, children, childIds }) => ({
      contactId: first.id,
      full_name: first.full_name.replace(/\s+/g, " ").trim(),
      relationship: first.relationship?.trim() || null,
      phone: first.phone?.trim() || first.alt_phone?.trim() || null,
      children: Array.from(children).sort((a, b) => a.localeCompare(b, "en-NZ", { sensitivity: "base" })),
      childIds: Array.from(childIds),
      fromSibling: Array.from(childIds).some((id) => siblingIds.has(id)),
    }))
    .sort((a, b) => Number(b.fromSibling) - Number(a.fromSibling) || a.full_name.localeCompare(b.full_name, "en-NZ", { sensitivity: "base" }))
    .slice(0, max);
}

/** The list narrowed to what's typed: part of a name, a phone number (however
 * it's written), or the name of a child they're already a contact for. */
export function filterPeople(list: ContactSearchHit[], query: string): ContactSearchHit[] {
  const q = (query ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!q) return list;
  const digits = q.replace(/\D/g, "");
  const core = digits.length >= 7 ? digits.replace(/^(?:64|0)/, "") : digits;
  return list.filter(
    (h) =>
      h.full_name.toLowerCase().includes(q) ||
      h.children.some((c) => c.toLowerCase().includes(q)) ||
      (digits.length >= 4 && (h.phone ?? "").replace(/\D/g, "").includes(core))
  );
}
