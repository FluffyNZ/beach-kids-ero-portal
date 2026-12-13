// The card fee added when a family chooses to pay by card (bank transfer
// has no fee). It is worked out so the centre receives the invoice amount
// after Stripe takes its fee, which Stripe charges on the whole payment
// including the fee itself:
//
//     total = (invoice amount + fixed fee) / (1 − percent)
//
// The fee is rounded DOWN to the cent, so a family is never charged more
// than the card payment costs at the rate in Settings. It is shown as its
// own line before paying, and is not a childcare fee: it never appears in
// invoice totals, family balances or FamilyBoost figures.

export type CardFeeRate = { percent: number; fixed: number };

/** Stripe's standard NZ price for NZ-issued cards (checked 13 Dec 2026). Overseas cards cost the centre more. */
export const DEFAULT_CARD_FEE: CardFeeRate = { percent: 2.65, fixed: 0.3 };

const cents = (n: number) => Math.round(n * 100);

export function cardFee(amount: number, rate: CardFeeRate = DEFAULT_CARD_FEE): { amount: number; fee: number; total: number } {
  const a = cents(amount);
  const p = Math.min(Math.max(Number(rate.percent) || 0, 0), 10) / 100;
  const f = cents(Math.min(Math.max(Number(rate.fixed) || 0, 0), 5));
  if (a <= 0) return { amount: 0, fee: 0, total: 0 };
  // Work in cents; the tiny epsilon stops 2.3500000001 flooring to 2.34's neighbour the wrong way.
  const fee = Math.max(0, Math.floor((a + f) / (1 - p) - a + 1e-9));
  return { amount: a / 100, fee: fee / 100, total: (a + fee) / 100 };
}

/** "2.65% + $0.30" */
export function cardFeeRateText(rate: CardFeeRate): string {
  const pct = Number(rate.percent.toFixed(3)).toString();
  return `${pct}% + $${rate.fixed.toFixed(2)}`;
}
