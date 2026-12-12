// Turning what someone types into a safe "contains" search, shared by Home's
// search and the "already in Earlydesk?" search on a child's contacts.
// Pure: no database access.

/** What to search for, made safe to put in a "contains" filter: null when
 * there's too little to search. `digits` is set when the text looks like a
 * phone number. */
export function searchTerm(raw: string): { text: string; digits: string } | null {
  const cleaned = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (cleaned.length < 2) return null;
  const digits = cleaned.replace(/\D/g, "");
  // The filter characters (, ( ) and quotes) would break the query's own
  // syntax, and * is read as "anything" by the database's web layer with no
  // way to escape it, so those are dropped; % _ and \ are wildcards and are
  // matched literally instead.
  const text = cleaned
    .replace(/[,()"'*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\%_]/g, (ch) => `\\${ch}`);
  if (text.length < 2) return null;
  return { text, digits: digits.length >= 4 ? digits : "" };
}

/** The part of a typed phone number that's the same however it was saved:
 * a full number loses its leading 0 or 64, so "021 555 0103" and
 * "+64 21 555 0103" find each other. A short run of digits is left alone. */
function phoneCore(digits: string): string {
  const stripped = digits.replace(/^(?:64|0)/, "");
  return digits.length >= 7 && stripped.length >= 6 ? stripped : digits;
}

/** A "contains" pattern that finds a phone number however it was typed in
 * (spaces, dashes, +64): the digits in order with anything between. It
 * over-matches on purpose; `phoneMatches` then decides. */
export function phonePattern(digits: string): string {
  return `%${phoneCore(digits).split("").join("%")}%`;
}

/** True when the saved number, with everything but digits removed, contains the digits typed. */
export function phoneMatches(saved: string | null | undefined, digits: string): boolean {
  if (!saved || !digits) return false;
  return saved.replace(/\D/g, "").includes(phoneCore(digits));
}
