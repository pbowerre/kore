/**
 * Money and Currency Utilities (Step 5.3)
 * 
 * Invariant: Domain balances and ledger amounts are integer minor units (cents).
 * Formatting happens at render time only via formatMoney().
 */

export function formatMoney(minor: number | undefined | null, currency = 'USD'): string {
  if (minor === undefined || minor === null || !Number.isFinite(minor)) {
    return '$0.00';
  }
  const dollars = minor / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}

export function toMinor(dollars: number): number {
  if (!Number.isFinite(dollars)) return 0;
  return Math.round(dollars * 100);
}

export function fromMinor(minor: number): number {
  if (!Number.isFinite(minor)) return 0;
  return minor / 100;
}

export function toPercentString(fraction: number, decimals = 1): string {
  if (!Number.isFinite(fraction)) return '0%';
  return `${(fraction * 100).toFixed(decimals)}%`;
}
