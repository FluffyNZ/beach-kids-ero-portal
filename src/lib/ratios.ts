// The one rule for how many adults a group of children needs — used by Room
// Ratios, Coverage and Home so they always agree. Pure: no database access.
//
// Schedule 2, Education (Early Childhood Services) Regulations 2008, for an
// all-day education and care centre:
//   - Under 2 years old: 1 adult for 1–5 children, 2 for 6–10, 3 for 11–15 …
//   - 2 years old and over: 1 adult for 1–6 children, 2 for 7–20, 3 for
//     21–30, then one more for each further 10.
//   - Both ages together: up to 3 children in all need 1 adult; more than 3
//     need the under-2 figure plus the 2-and-over figure.
//
// Regulation 44A lets a mixed-age centre set spare under-2 places against
// the number of children aged 2 and over: with 1 under-two, one adult has 4
// under-2 places spare, so 8 over-twos count as 4. Beach Kids holds a
// mixed-age licence and works this way (Ethan, 12 December 2026) — the
// switch below; the plain table is still there for anything that asks for it.
//
// The figure is a minimum, not a target. It doesn't cover qualified-teacher
// requirements or breaks, and it goes by whichever children it's given —
// on Home and the Roster that means children BOOKED, not who turned up.

export type RatioOptions = {
  /** Apply regulation 44A (spare under-2 places offset the 2-and-over number). */
  offsetSpareUnder2: boolean;
};

/** How Beach Kids applies the ratios. */
export const CENTRE_RATIOS: RatioOptions = { offsetSpareUnder2: true };

function count(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Adults needed for children under 2. */
export function adultsForUnder2(children: number): number {
  return Math.ceil(count(children) / 5);
}

/** Adults needed for children aged 2 and over. */
export function adultsForOver2(children: number): number {
  const n = count(children);
  if (n === 0) return 0;
  if (n <= 6) return 1;
  return Math.max(2, Math.ceil(n / 10));
}

/** Minimum adults for the children present. */
export function minAdults(under2: number, over2: number, options: RatioOptions = CENTRE_RATIOS): number {
  const u = count(under2);
  const o = count(over2);
  if (u > 0 && o > 0 && u + o <= 3) return 1;
  const forUnder2 = adultsForUnder2(u);
  const spareUnder2Places = options.offsetSpareUnder2 ? forUnder2 * 5 - u : 0;
  return forUnder2 + adultsForOver2(Math.max(0, o - spareUnder2Places));
}
