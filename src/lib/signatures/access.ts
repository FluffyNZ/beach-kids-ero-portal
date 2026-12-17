// Who may change and who may send with each email signature (0136). Pure,
// so the rules are tested on their own; the server applies them.

import type { SignatureDesign, SignatureScope } from "@/lib/signatures/design";

export type SignatureActor = { kind: "admin" | "own"; staffId: string | null } | null;

/** Why this person can't save or remove a signature, or null when they can. */
export function signatureEditRefusal(actor: SignatureActor, scope: SignatureScope, staffId: string | null): string | null {
  if (!actor) return "Only admins, or staff with Business Inbox access, can change email signatures.";
  if (actor.kind === "admin") return null;
  if (scope !== "staff" || !actor.staffId || staffId !== actor.staffId) return "You can only change your own signature. An admin looks after the centre and mailbox signatures.";
  return null;
}

/**
 * Whether someone sending from `from` may choose this signature: the centre
 * signature always; a mailbox default only from its own address; a staff
 * signature by that person, or by anyone when its owner allows it.
 */
export function maySendWith(d: Pick<SignatureDesign, "scope" | "staffId" | "mailbox" | "othersMayUse">, sender: { staffId: string | null }, from: string): boolean {
  if (d.scope === "centre") return true;
  if (d.scope === "mailbox") return (d.mailbox ?? "").toLowerCase() === from.trim().toLowerCase();
  return Boolean(d.staffId && (d.staffId === sender.staffId || d.othersMayUse));
}
