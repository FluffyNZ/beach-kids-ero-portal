// National Student Number (NSN) — the Ministry of Education's number for a
// child. Earlydesk only ever stores the number exactly as it was recorded:
// it's never generated, guessed or reformatted. Blank means "not recorded".
//
// The full number is only shown to staff who manage enrolments (an admin
// login). Everyone else sees whether one is recorded, never the number.

export const NSN_MAX_DIGITS = 10;

export type NsnCheck = { ok: true; value: string | null } | { ok: false; error: string };

/** Checks an NSN typed into a form. Only spaces before or after it are
 * removed; anything else that isn't a digit is refused rather than
 * "fixed", so the saved number is always exactly what was entered. */
export function checkNsn(input: string | null | undefined): NsnCheck {
  const value = String(input ?? "").trim();
  if (!value) return { ok: true, value: null };
  if (!/^\d+$/.test(value)) return { ok: false, error: "Enter the NSN exactly as it's written — digits only, with no spaces or letters." };
  if (value.length > NSN_MAX_DIGITS) return { ok: false, error: `An NSN has at most ${NSN_MAX_DIGITS} digits. Check the number.` };
  return { ok: true, value };
}

/** For previews and lists: only the last three digits. */
export function maskNsn(nsn: string | null | undefined): string {
  const v = String(nsn ?? "");
  if (!v) return "";
  return `•••••${v.slice(-3)}`;
}

/** What the profile can show about a child's NSN. */
export type NsnView =
  /** Enrolment manager: the full number (or null when not recorded). */
  | { access: "full"; nsn: string | null }
  /** Everyone else: only whether one is recorded. */
  | { access: "restricted"; recorded: boolean }
  /** The NSN table isn't there yet (migration 0090 not applied). */
  | { access: "unavailable" };
