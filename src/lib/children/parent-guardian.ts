// Parents and guardians, ticked in one place (Children → Parents and
// guardians). Pure and client-safe. Marking someone a parent or guardian is
// always a person's decision: the "Mum or Dad" helper only ticks boxes on the
// page for a manager to look over and save. It never grants a family login,
// a pick-up right or anything else.

export type GuardianContact = {
  id: string;
  name: string;
  relationship: string | null;
  email: string | null;
  canPickUp: boolean;
  noAccess: boolean;
  guardian: boolean;
};
export type GuardianChild = { id: string; name: string; room: string | null; contacts: GuardianContact[] };

/** Relationships that say outright the person is the child's parent (exact words only, never a guess). */
const PARENT_WORDS = new Set(["mum", "mom", "mother", "māmā", "mama", "dad", "father", "pāpā", "papa", "parent"]);
export function saysParent(relationship: string | null | undefined): boolean {
  return PARENT_WORDS.has((relationship ?? "").trim().toLowerCase());
}

/** Mum and Dad first, then other family, then everyone else, by name. */
export function sortContacts(list: GuardianContact[]): GuardianContact[] {
  const rank = (c: GuardianContact) => (c.noAccess ? 3 : saysParent(c.relationship) ? 0 : c.guardian ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** What the page shows once the manager's unsaved ticks are applied. */
export function withChanges(children: GuardianChild[], changes: Record<string, boolean>): GuardianChild[] {
  return children.map((c) => ({ ...c, contacts: c.contacts.map((k) => (k.id in changes ? { ...k, guardian: changes[k.id] } : k)) }));
}

export function guardianCounts(children: GuardianChild[]): { contacts: number; ticked: number; childrenNone: number } {
  const all = children.flatMap((c) => c.contacts);
  return { contacts: all.length, ticked: all.filter((k) => k.guardian).length, childrenNone: children.filter((c) => !c.contacts.some((k) => k.guardian)).length };
}

/** Who "Tick everyone listed as Mum or Dad" would tick: not already ticked, and never someone marked no access. */
export function mumAndDadToTick(children: GuardianChild[]): string[] {
  return children.flatMap((c) => c.contacts).filter((k) => !k.guardian && !k.noAccess && saysParent(k.relationship)).map((k) => k.id);
}

/** Only real differences from what's saved are sent. */
export function realChanges(children: GuardianChild[], changes: Record<string, boolean>): Array<{ contactId: string; guardian: boolean }> {
  const saved = new Map(children.flatMap((c) => c.contacts).map((k) => [k.id, k.guardian]));
  return Object.entries(changes).filter(([id, v]) => saved.has(id) && saved.get(id) !== v).map(([contactId, guardian]) => ({ contactId, guardian }));
}
