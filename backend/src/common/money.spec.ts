import { toMinor, fromMinor, toUsd, fromUsd } from './money';

describe('Money Conversion Utilities (Step 1.3)', () => {
  it('converts dollar amounts to integer cents (toMinor)', () => {
    expect(toMinor(1)).toBe(100);
    expect(toMinor(0.72)).toBe(72);
    expect(toMinor(0.28)).toBe(28);
    expect(toMinor(100.55)).toBe(10055);
    expect(toMinor(10000.0)).toBe(1000000);
    expect(toMinor(0)).toBe(0);
    expect(toMinor(-5.5)).toBe(-550);
  });

  it('correctly handles floating point precision issues', () => {
    // 0.1 + 0.2 in JS is 0.30000000000000004
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(toMinor(19.99)).toBe(1999);
  });

  it('converts cents back to dollar amounts (fromMinor)', () => {
    expect(fromMinor(100)).toBe(1.0);
    expect(fromMinor(72)).toBe(0.72);
    expect(fromMinor(28)).toBe(0.28);
    expect(fromMinor(10055)).toBe(100.55);
    expect(fromMinor(1000000)).toBe(10000.0);
    expect(fromMinor(0)).toBe(0);
  });

  it('round-trips without loss of precision', () => {
    const testCases = [0, 0.01, 0.5, 0.72, 1.25, 40, 100, 250.75, 10000];
    for (const val of testCases) {
      expect(fromMinor(toMinor(val))).toBeCloseTo(val, 2);
    }
  });

  it('handles non-finite edge cases gracefully', () => {
    expect(toMinor(NaN)).toBe(0);
    expect(toMinor(Infinity)).toBe(0);
    expect(fromMinor(NaN)).toBe(0);
    expect(fromMinor(Infinity)).toBe(0);
    expect(toUsd(NaN)).toBe(0);
    expect(toUsd(Infinity)).toBe(0);
    expect(fromUsd(NaN)).toBe(0);
    expect(fromUsd(Infinity)).toBe(0);
  });

  it('asserts a $50,000,000 volume round-trips without loss in whole dollars without 32-bit overflow', () => {
    const rawVolume = 50_000_000;
    const volumeUsd = toUsd(rawVolume);
    expect(volumeUsd).toBe(50_000_000);
    // 32-bit signed integer maximum is 2,147,483,647 (2.14B)
    expect(volumeUsd).toBeLessThan(2_147_483_647);
    expect(fromUsd(volumeUsd)).toBe(rawVolume);

    // Conversely, verify that in cents (minor), $50,000,000 would overflow a 32-bit signed integer:
    const overflowCents = rawVolume * 1e2; // 5,000,000,000 > 2,147,483,647
    expect(overflowCents).toBeGreaterThan(2_147_483_647);
  });

  describe('calculateSizeMinor and Int32 Guards', () => {
    it('boundary test: 20M shares x 999 mills fits Int32 without overflow', () => {
      const { calculateSizeMinor, INT32_MAX } = require('./money');
      const qty = 20_000_000; // 20M shares
      const priceMillis = 999; // 999 mills ($0.999)

      // Expected size: (20,000,000 * 999) / 10 = 1,998,000,000 cents ($19,980,000.00)
      const sizeMinor = calculateSizeMinor(qty, priceMillis);

      expect(sizeMinor).toBe(1_998_000_000);
      expect(sizeMinor).toBeLessThanOrEqual(INT32_MAX);
      expect(sizeMinor).toBeGreaterThan(0);
    });

    it('computes in BigInt and clamps to INT32_MAX when product exceeds 32-bit limit', () => {
      const { calculateSizeMinor, INT32_MAX } = require('./money');
      const qty = 30_000_000; // 30M shares
      const priceMillis = 999; // (30M * 999) / 10 = 2,997,000,000 > INT32_MAX (2,147,483,647)

      const sizeMinor = calculateSizeMinor(qty, priceMillis);
      expect(sizeMinor).toBe(INT32_MAX);
    });
  });
});

