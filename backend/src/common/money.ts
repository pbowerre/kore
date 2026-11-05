/**
 * Money utilities for integer minor units (cents).
 * 
 * Invariant: All monetary calculations in the domain and ledger use integer cents.
 * Floating point conversions happen ONLY at external display or third-party API boundaries.
 */

/**
 * Converts standard currency dollars (or floating point amount) to integer minor units (cents).
 */
export function toMinor(dollars: number): number {
  if (!Number.isFinite(dollars)) {
    return 0;
  }
  return Math.round(dollars * 100);
}

/**
 * Converts integer minor units (cents) to standard currency dollars.
 */
export function fromMinor(cents: number): number {
  if (!Number.isFinite(cents)) {
    return 0;
  }
  return cents / 100;
}

/**
 * Converts floating point volume/liquidity to integer whole dollars (USD).
 * Prevents 32-bit integer overflow on large prediction markets ($50M+ volume).
 */
export function toUsd(dollars: number): number {
  if (!Number.isFinite(dollars)) {
    return 0;
  }
  return Math.round(dollars);
}

/**
 * Converts integer whole dollars (USD) to numeric dollars.
 */
export function fromUsd(usd: number): number {
  if (!Number.isFinite(usd)) {
    return 0;
  }
  return usd;
}

/**
 * Converts standard currency dollars (or probability [0..1]) to integer mills (1 USD = 1,000 mills).
 */
export function toMillis(dollars: number): number {
  if (!Number.isFinite(dollars)) {
    return 0;
  }
  return Math.round(dollars * 1000);
}

/**
 * Converts integer mills to standard currency dollars (or probability [0..1]).
 */
export function fromMillis(millis: number): number {
  if (!Number.isFinite(millis)) {
    return 0;
  }
  return millis / 1000;
}

