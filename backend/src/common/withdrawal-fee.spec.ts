import { calculateWithdrawalFee, MIN_WITHDRAW_MINOR } from './withdrawal-fee';

describe('calculateWithdrawalFee', () => {
  it('rejects withdrawal amounts below MIN_WITHDRAW_MINOR (100 minor units)', () => {
    expect(() => calculateWithdrawalFee(0)).toThrow(/below minimum/);
    expect(() => calculateWithdrawalFee(50)).toThrow(/below minimum/);
    expect(() => calculateWithdrawalFee(99)).toThrow(/below minimum/);
    expect(() => calculateWithdrawalFee(-100)).toThrow(/below minimum/);
  });

  it('rejects non-integer or invalid numbers', () => {
    expect(() => calculateWithdrawalFee(100.5)).toThrow(/Must be an integer/);
    expect(() => calculateWithdrawalFee(NaN)).toThrow(/Invalid withdrawal amountMinor/);
  });

  describe('strict inequality tier boundaries', () => {
    // Tier 1: <= 100 -> 5%
    it('applies 5% fee at boundary 100 minor units', () => {
      const res = calculateWithdrawalFee(100);
      expect(res.rate).toBe(0.05);
      expect(res.feeMinor).toBe(5); // 100 * 0.05 = 5
      expect(res.netMinor).toBe(95);
      expect(res.feeMinor + res.netMinor).toBe(100);
    });

    // Tier 2: > 100 and <= 1000 -> 3%
    it('applies 3% fee at boundary 101 minor units', () => {
      const res = calculateWithdrawalFee(101);
      expect(res.rate).toBe(0.03);
      expect(res.feeMinor).toBe(4); // ceil(101 * 0.03 = 3.03) = 4
      expect(res.netMinor).toBe(97);
      expect(res.feeMinor + res.netMinor).toBe(101);
    });

    it('applies 3% fee at boundary 1000 minor units (strict inequality: 1000 is NOT > 1000)', () => {
      const res = calculateWithdrawalFee(1000);
      expect(res.rate).toBe(0.03);
      expect(res.feeMinor).toBe(30); // 1000 * 0.03 = 30
      expect(res.netMinor).toBe(970);
      expect(res.feeMinor + res.netMinor).toBe(1000);
    });

    // Tier 3: > 1000 -> 2%
    it('applies 2% fee at boundary 1001 minor units', () => {
      const res = calculateWithdrawalFee(1001);
      expect(res.rate).toBe(0.02);
      expect(res.feeMinor).toBe(21); // ceil(1001 * 0.02 = 20.02) = 21
      expect(res.netMinor).toBe(980);
      expect(res.feeMinor + res.netMinor).toBe(1001);
    });

    it('computes feeMinor 200 and netMinor 9800 for 10000 minor units ($100.00)', () => {
      const res = calculateWithdrawalFee(10000);
      expect(res.rate).toBe(0.02);
      expect(res.feeMinor).toBe(200);
      expect(res.netMinor).toBe(9800);
      expect(res.feeMinor + res.netMinor).toBe(10000);
    });
  });

  it('guarantees invariant netMinor + feeMinor === amountMinor across test amounts', () => {
    const testCases = [100, 101, 250, 500, 999, 1000, 1001, 2500, 5000, 10000, 50000, 100000];
    for (const amt of testCases) {
      const res = calculateWithdrawalFee(amt);
      expect(res.feeMinor + res.netMinor).toBe(amt);
      expect(res.netMinor).toBeGreaterThan(0);
      expect(res.feeMinor).toBeGreaterThanOrEqual(0);
    }
  });

  it('1.8 DoD: property test over amounts 100..100,000 checking net(a+1) >= net(a), net + fee === amount, and net > 0', () => {
    let prevNet = -1;
    for (let a = 100; a <= 100000; a++) {
      const res = calculateWithdrawalFee(a);
      // Invariant 1: net > 0
      if (res.netMinor <= 0) {
        throw new Error(`Invariant failed: netMinor <= 0 at amount ${a}`);
      }
      // Invariant 2: net + fee === amount
      if (res.netMinor + res.feeMinor !== a) {
        throw new Error(`Invariant failed: net + fee !== amount at amount ${a}`);
      }
      // Invariant 3: net(a+1) >= net(a)
      if (prevNet !== -1 && res.netMinor < prevNet) {
        throw new Error(`Monotonicity cliff violated: net(${a})=${res.netMinor} < net(${a - 1})=${prevNet}`);
      }
      prevNet = res.netMinor;
    }
    expect(prevNet).toBeGreaterThan(0);
  });
});
