// Email signatures in the Business Inbox (stage 2): which signatures someone
// may choose when sending from an address, which one is picked first, and
// the signature drawn for that email. Pure, so the composer's preview and
// the server's send use the same steps (the server works it out again from
// the database; it never takes the HTML from the browser).

import { maySendWith } from "@/lib/signatures/access";
import { profileValues, resolveSignature, signatureHtml, signatureText, versionFor, type CentreProfile, type ResolvedSignature, type SignatureDesign, type StaffProfile } from "@/lib/signatures/design";

/** What the composer is given: the signatures this person may use, and what fills them in. */
export type SignatureSetup = {
  myStaffId: string | null;
  centre: CentreProfile;
  aiSignOff: string | null;
  /** Live signatures this person may use from some address (centre, mailbox defaults, their own, shared ones). */
  designs: SignatureDesign[];
  /** Profiles of the people whose signatures are listed. */
  staff: StaffProfile[];
};

export type EmailKind = "send" | "reply" | "reply_all" | "forward";
export const useOf = (kind: EmailKind): "new" | "replies" => (kind === "send" ? "new" : "replies");

export type SignatureChoice = { key: string; label: string; design: SignatureDesign };

const ownerKey = (d: Pick<SignatureDesign, "scope" | "staffId" | "mailbox">) => `${d.scope}:${d.staffId ?? d.mailbox ?? "centre"}`;

/** The signatures to offer for this address and kind of email, in order: mine, the mailbox's, the centre's, then others shared with me. */
export function signatureChoices(setup: SignatureSetup, from: string, kind: EmailKind): SignatureChoice[] {
  const sender = { staffId: setup.myStaffId };
  const usable = setup.designs.filter((d) => maySendWith(d, sender, from));
  const owners = new Map<string, SignatureDesign[]>();
  for (const d of usable) owners.set(ownerKey(d), [...(owners.get(ownerKey(d)) ?? []), d]);
  const out: Array<SignatureChoice & { rank: number }> = [];
  for (const [key, set] of Array.from(owners.entries())) {
    const design = versionFor(set, useOf(kind));
    if (!design) continue;
    const staff = design.staffId ? setup.staff.find((s) => s.id === design.staffId) : null;
    const mine = design.scope === "staff" && design.staffId === setup.myStaffId;
    const label = mine ? "My signature" : design.scope === "centre" ? "Centre signature" : design.scope === "mailbox" ? `${design.mailbox} signature` : `${staff?.name ?? "Staff"}'s signature`;
    out.push({ key, label, design, rank: mine ? 0 : design.scope === "mailbox" ? 1 : design.scope === "centre" ? 2 : 3 });
  }
  return out.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label)).map(({ rank, ...c }) => c);
}

/** The first choice: mine, else the mailbox default, else the centre's ("none" when there's nothing). */
export function defaultSignatureKey(choices: SignatureChoice[]): string {
  return choices[0]?.key ?? "none";
}

/** The signature drawn for one email. */
export function renderChoice(setup: SignatureSetup, design: SignatureDesign, from: string, kind: EmailKind, assetBase?: string | null): { resolved: ResolvedSignature; html: string; text: string } {
  const centres = setup.designs.filter((d) => d.scope === "centre");
  const centreDesign = design.scope === "centre" ? null : versionFor(centres, useOf(kind));
  const staff = design.staffId ? setup.staff.find((s) => s.id === design.staffId) ?? null : null;
  const profile = profileValues({ scope: design.scope, staff, centre: setup.centre, centreDesign, otherCentreDesigns: centres.filter((d) => d !== centreDesign), from, aiSignOff: setup.aiSignOff });
  const resolved = resolveSignature(design.fields, profile);
  return { resolved, html: signatureHtml(resolved, { assetBase }), text: signatureText(resolved) };
}
