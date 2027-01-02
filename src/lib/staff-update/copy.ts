// One person's copy of an update, worked out in the browser for previews. The
// database does the same for real sends (su_copy_for), with the same rules.
import type { Person, Snapshot, StaffCopy } from "./types";

export function copyFor(s: Snapshot, p: Pick<Person, "name" | "hasLogin" | "rooms" | "roles" | "assigned">): StaffCopy {
  return {
    edition: s.edition,
    person: { name: p.name, hasLogin: p.hasLogin },
    rounds: s.rounds.filter((r) => p.assigned[r.id]).map((r) => ({ ...r, assignmentId: p.assigned[r.id] })),
    items: s.items.filter((i) => (!(i.rooms ?? []).length && !(i.roles ?? []).length) || (i.rooms ?? []).some((x) => p.rooms.includes(x)) || (i.roles ?? []).some((x) => p.roles.includes(x))),
  };
}
/** Made-up details for a test: nobody's real name, address or tasks. */
export const samplePerson = (s: Snapshot): Person => ({ staffId: "sample", name: "Casey Sample", email: null, hasLogin: true, issue: null, rooms: s.items.flatMap((i) => i.rooms ?? []), roles: s.items.flatMap((i) => i.roles ?? []), assigned: Object.fromEntries(s.rounds.map((r) => [r.id, "sample"])) });
