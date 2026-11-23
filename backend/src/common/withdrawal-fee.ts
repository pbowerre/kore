/**
 * Tiered withdrawal fee calculation:
 * Strict inequality:
 * - amountMinor > 1000 ($10.00): 2% (0.02)
 * - amountMinor > 100 ($1.00): 3% (0.03)
 * - else (<= 100): 5% (0.05)
 *
 * feeMinor = Math.ceil(amountMinor * rate) (platform never rounds itself into a loss)
 * Invariant: netMinor + feeMinor === amountMinor
 * MIN_WITHDRAW_MINOR = 100 (100 cents = $1.00)
 */

export const MIN_WITHDRAW_MINOR = 100;

export interface WithdrawalFeeResult {
  amountMinor: number;
  feeMinor: number;
  netMinor: number;
  rate: number;
}

export function calculateWithdrawalFee(amountMinor: number): WithdrawalFeeResult {
  if (typeof amountMinor !== 'number' || !Number.isFinite(amountMinor) || !Number.isInteger(amountMinor)) {
    throw new Error(`Invalid withdrawal amountMinor: ${amountMinor}. Must be an integer.`);
  }

  if (amountMinor < MIN_WITHDRAW_MINOR) {
    throw new Error(
      `Withdrawal amount ${amountMinor} minor units is below minimum ${MIN_WITHDRAW_MINOR} minor units ($1.00).`,
    );
  }

  let rate: number;
  if (amountMinor > 1000) {
    rate = 0.02;
  } else if (amountMinor > 100) {
    rate = 0.03;
  } else {
    rate = 0.05;
  }

  const feeMinor = Math.ceil(amountMinor * rate);
  const netMinor = amountMinor - feeMinor;

  if (netMinor <= 0) {
    throw new Error(
      `Net withdrawal must be greater than zero. amountMinor=${amountMinor}, feeMinor=${feeMinor}`,
    );
  }

  if (netMinor + feeMinor !== amountMinor) {
    throw new Error(
      `Fee invariant violated: netMinor (${netMinor}) + feeMinor (${feeMinor}) !== amountMinor (${amountMinor})`,
    );
  }

  return {
    amountMinor,
    feeMinor,
    netMinor,
    rate,
  };
}
