// The reference families put on a bank transfer: their child's first name
// (e.g. "Oliver"), at most 12 characters so every NZ bank accepts it.
//
// - It comes from the youngest current child on the account (the one who'll
//   be enrolled longest), unless a different child is chosen in the
//   family's Billing & payment settings, or the reference is typed by hand.
// - When a child in another family has the same first name, the surname
//   initial is added ("Oliver M"); if that's still shared, more of the
//   surname ("Oliver Ma").
// - Once saved it stays the same on every invoice and statement; a new
//   family with the same first name gets the initial instead of changing it.
// - Earlier references (the BK numbers and any replaced reference) are kept
//   so Match payments still recognises payments that use them. Nothing is
//   ever approved because of a reference: a person still approves each match.

export const BANK_REFERENCE_MAX = 12;

export type ReferenceChild = {
  id: string;
  bill_payer_id: string | null;
  full_name: string;
  status: string;
  date_of_birth?: string | null;
  created_at?: string | null;
};

/** Plain letters, digits, spaces and hyphens: macrons and accents become plain letters ("Mānuka" → "Manuka"). */
export function plainReferenceText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 -]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (full: string) => full.trim().split(/\s+/).filter(Boolean);
const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : w);
const firstWord = (full: string) => cap(plainReferenceText(words(full)[0] ?? "").replace(/\s/g, ""));
const surnameWord = (full: string) => {
  const w = words(full);
  return w.length > 1 ? cap(plainReferenceText(w[w.length - 1]).replace(/\s/g, "")) : "";
};

/** For comparing references: case, spaces and punctuation don't matter. */
export function referenceKey(s: string | null | undefined): string {
  return plainReferenceText(s ?? "").replace(/[\s-]/g, "").toUpperCase();
}

/** The youngest current child on the account (or, with none current, the most recently added child). */
export function defaultReferenceChild(children: ReferenceChild[], billPayerId: string): ReferenceChild | null {
  const mine = children.filter((c) => c.bill_payer_id === billPayerId);
  const pool = mine.some((c) => c.status === "active") ? mine.filter((c) => c.status === "active") : mine;
  const sorted = [...pool].sort((a, b) => {
    const da = a.date_of_birth ?? "";
    const db = b.date_of_birth ?? "";
    if (da !== db) return da < db ? 1 : -1; // youngest first; no date last
    const ca = a.created_at ?? "";
    const cb = b.created_at ?? "";
    if (ca !== cb) return ca < cb ? 1 : -1;
    return a.id < b.id ? -1 : 1;
  });
  return sorted[0] ?? null;
}

/**
 * The reference for this family: from `childId` (or the default child),
 * made unique against references other families already use (`taken`) and
 * against first names of current children in other families.
 * Returns null when there's no child to name it after.
 */
export function suggestBankReference(opts: { billPayerId: string; children: ReferenceChild[]; taken: Array<string | null | undefined>; childId?: string | null }): string | null {
  return suggestBankReferenceFor(opts)?.reference ?? null;
}

/** As suggestBankReference, with the child it was named after. */
export function suggestBankReferenceFor(opts: { billPayerId: string; children: ReferenceChild[]; taken: Array<string | null | undefined>; childId?: string | null }): { reference: string; childId: string } | null {
  const { billPayerId, children } = opts;
  const child = (opts.childId && children.find((c) => c.id === opts.childId && c.bill_payer_id === billPayerId)) || defaultReferenceChild(children, billPayerId);
  if (!child) return null;
  const first = firstWord(child.full_name);
  if (!first) return null;
  const surname = surnameWord(child.full_name);
  const takenKeys = new Set(opts.taken.map(referenceKey).filter(Boolean));
  // A current child in another family with the same first name.
  const shared = children.some((c) => c.bill_payer_id && c.bill_payer_id !== billPayerId && c.status === "active" && firstWord(c.full_name).toUpperCase() === first.toUpperCase());
  const build = (n: number) => {
    const tail = n > 0 && surname ? ` ${surname.slice(0, n)}` : "";
    return `${first.slice(0, BANK_REFERENCE_MAX - tail.length)}${tail}`;
  };
  const start = shared && surname ? 1 : 0;
  for (let n = start; n <= Math.max(start, surname.length); n++) {
    const ref = build(n);
    if (!takenKeys.has(referenceKey(ref))) return { reference: ref, childId: child.id };
    if (!surname) break;
  }
  return null;
}

/** Checks a reference typed by hand. Returns the tidied reference, or why it can't be used. */
export function checkManualReference(input: string, taken: Array<string | null | undefined>): { ok: true; reference: string } | { ok: false; error: string } {
  const tidy = input.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!tidy) return { ok: false, error: "Enter a reference, or choose a child to use their first name." };
  const plain = plainReferenceText(tidy);
  if (plain !== tidy) return { ok: false, error: "Use only letters, numbers, spaces and hyphens — no macrons or symbols, so every bank accepts it." };
  if (plain.length > BANK_REFERENCE_MAX) return { ok: false, error: `Keep it to ${BANK_REFERENCE_MAX} characters or fewer (banks cut longer references off).` };
  if (new Set(taken.map(referenceKey)).has(referenceKey(plain))) return { ok: false, error: "Another family already uses that reference. Add a surname initial to tell them apart." };
  return { ok: true, reference: plain };
}

/** What families are asked to use: the child's-name reference once there is one, otherwise the older BK reference. */
export function bankReferenceOf(bp: { bank_reference?: string | null; payment_reference?: string | null } | null | undefined): string | null {
  return bp?.bank_reference?.trim() || bp?.payment_reference?.trim() || null;
}
