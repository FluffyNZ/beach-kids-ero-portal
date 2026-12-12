// Siblings in Earlydesk are children on the same family account (bill payer)
// — that's also what gives the sibling discount and puts both children's fees
// on one invoice. Agreed with Ethan, 12 December 2026: siblings are always
// on the same family account. Pure rules; the saving is in
// lib/actions/siblings.ts.

export type SiblingSide = { id: string; name: string; accountId: string | null; accountName: string | null };

export type SiblingPlan =
  | { kind: "move"; moveChildId: string; moveChildName: string; toAccountId: string; toAccountName: string; fromAccountName: string | null; leftBehind: string[] }
  | { kind: "choose"; options: Array<{ accountId: string; accountName: string; childName: string }> }
  | { kind: "already" }
  | { kind: "neither" }
  | { kind: "refused"; reason: string };

/**
 * What adding `sibling` as a sibling of `child` means: one of them moves onto
 * the other's family account. If only one has an account, the other joins
 * it; if both have different accounts, `chosenAccountId` says which to keep.
 * `everyone` is all children, so anyone left behind on the old account can
 * be named before anything is changed.
 */
export function siblingPlan(child: SiblingSide, sibling: SiblingSide, everyone: Array<{ id: string; name: string; accountId: string | null }>, chosenAccountId: string | null): SiblingPlan {
  if (child.id === sibling.id) return { kind: "refused", reason: "A child can't be their own sibling." };
  if (child.accountId && child.accountId === sibling.accountId) return { kind: "already" };
  if (!child.accountId && !sibling.accountId) return { kind: "neither" };

  let move: SiblingSide;
  let stay: SiblingSide;
  if (!child.accountId) [move, stay] = [child, sibling];
  else if (!sibling.accountId) [move, stay] = [sibling, child];
  else {
    if (!chosenAccountId) {
      return {
        kind: "choose",
        options: [
          { accountId: child.accountId, accountName: child.accountName ?? "This child's family account", childName: child.name },
          { accountId: sibling.accountId, accountName: sibling.accountName ?? "The sibling's family account", childName: sibling.name },
        ],
      };
    }
    if (chosenAccountId === sibling.accountId) [move, stay] = [child, sibling];
    else if (chosenAccountId === child.accountId) [move, stay] = [sibling, child];
    else return { kind: "refused", reason: "Choose one of the two children's family accounts." };
  }
  const leftBehind = move.accountId ? everyone.filter((k) => k.accountId === move.accountId && k.id !== move.id && k.id !== stay.id).map((k) => k.name) : [];
  return { kind: "move", moveChildId: move.id, moveChildName: move.name, toAccountId: stay.accountId!, toAccountName: stay.accountName ?? "the family account", fromAccountName: move.accountName, leftBehind };
}

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** The family account a typed name means: an exact match first; otherwise
 * the one account whose name is the same apart from capitals and spaces.
 * null when there's none — or more than one, rather than guessing. */
export function matchFamilyAccount<T extends { id: string; full_name: string }>(typed: string | null | undefined, accounts: T[]): T | null {
  const trimmed = (typed ?? "").trim();
  if (!trimmed) return null;
  const exact = accounts.filter((a) => a.full_name.trim() === trimmed);
  if (exact.length === 1) return exact[0];
  const loose = accounts.filter((a) => norm(a.full_name) === norm(trimmed));
  return loose.length === 1 ? loose[0] : null;
}
