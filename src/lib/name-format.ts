// Display helpers for people's names. These only tidy what's shown — the
// stored name is never changed.

// Leading/trailing spaces, tabs, line breaks, non-breaking and zero-width spaces.
const EDGE_SPACE = /^[\s​⁠]+|[\s​⁠]+$/g;

/** A name as typed, minus any spaces at the start or end. Everything else —
 * spelling, inner spaces, macrons, hyphens, apostrophes — is kept exactly. */
export function displayName(name: string | null | undefined): string {
  return (name ?? "").replace(EDGE_SPACE, "");
}

/** "Malakai Frew's", without a stray space before the apostrophe. */
export function possessiveName(name: string | null | undefined): string {
  return `${displayName(name)}'s`;
}
