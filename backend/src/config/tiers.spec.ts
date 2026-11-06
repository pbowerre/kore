import { TIERS, TierLimits } from './tiers';

describe('Phase B — Tier Configuration & Strict Superset Verification', () => {
  const premium = TIERS.PREMIUM;
  const plus = TIERS.PREMIUM_PLUS;
  const free = TIERS.FREE;

  it('asserts that Premium Plus is a strict superset of Premium on every axis', () => {
    // 1. custom / customAgents: Plus must strictly exceed Premium
    expect(plus.custom).toBeGreaterThan(premium.custom);
    expect(plus.customAgents).toBeGreaterThan(premium.customAgents);
    expect(plus.customAgents).toBe(5);
    expect(premium.customAgents).toBe(3);

    // 2. maxPositionMinor: Plus must strictly exceed Premium
    expect(plus.maxPositionMinor).toBeGreaterThan(premium.maxPositionMinor);
    expect(plus.maxPositionMinor).toBe(100000); // $1000
    expect(premium.maxPositionMinor).toBe(25000);  // $250

    // 3. monetize: Plus must strictly exceed Premium
    expect(plus.monetize).toBeGreaterThan(premium.monetize);
    expect(plus.monetize).toBe(3);
    expect(premium.monetize).toBe(1);

    // 4. priority execution: Plus has priority, Premium does not
    expect(plus.priority).toBe(true);
    expect(premium.priority).toBe(false);
    expect(plus.priority).not.toBe(premium.priority);

    // 5. advancedRisk: Plus has advanced risk controls, Premium does not
    expect(plus.advancedRisk).toBe(true);
    expect(premium.advancedRisk).toBe(false);
    expect(plus.advancedRisk).not.toBe(premium.advancedRisk);

    // 6. apiAccess: Plus has API access, Premium does not
    expect(plus.apiAccess).toBe(true);
    expect(premium.apiAccess).toBe(false);
    expect(plus.apiAccess).not.toBe(premium.apiAccess);

    // 7. agents: Plus >= Premium (both allow 5 active agents)
    expect(plus.agents).toBeGreaterThanOrEqual(premium.agents);
    expect(plus.agents).toBe(5);
    expect(premium.agents).toBe(5);

    // 8. tradesPerDay: both unlimited (null)
    expect(plus.tradesPerDay).toBeNull();
    expect(premium.tradesPerDay).toBeNull();

    // 9. ads: both ad-free (false)
    expect(plus.ads).toBe(false);
    expect(premium.ads).toBe(false);

    // 10. monthlyPriceMinor: Plus ($100) > Premium ($40)
    expect(plus.monthlyPriceMinor).toBeGreaterThan(premium.monthlyPriceMinor);
    expect(plus.monthlyPriceMinor).toBe(10000);
    expect(premium.monthlyPriceMinor).toBe(4000);

    // 11. allowedSpecialties: both unrestricted (null)
    expect(plus.allowedSpecialties).toBeNull();
    expect(premium.allowedSpecialties).toBeNull();
  });

  it('iterates all keys in TierLimits and asserts Plus >= Premium on every single dimension', () => {
    const keys = Object.keys(plus) as (keyof TierLimits)[];
    expect(keys.length).toBeGreaterThanOrEqual(10);

    for (const key of keys) {
      const plusVal = plus[key];
      const premVal = premium[key];

      if (typeof plusVal === 'number' && typeof premVal === 'number') {
        expect(plusVal).toBeGreaterThanOrEqual(premVal);
      } else if (typeof plusVal === 'boolean' && typeof premVal === 'boolean') {
        if (key === 'ads') {
          // Less ads is better: false is equal to false
          expect(plusVal).toBe(false);
          expect(premVal).toBe(false);
        } else {
          // Feature booleans: true is >= false
          expect(Number(plusVal)).toBeGreaterThanOrEqual(Number(premVal));
        }
      } else if (plusVal === null && premVal === null) {
        expect(plusVal).toBe(premVal);
      }
    }
  });

  it('verifies Free tier invariants against paid tiers', () => {
    expect(free.agents).toBe(1);
    expect(free.customAgents).toBe(1);
    expect(free.allowedSpecialties).toEqual(['ARBITRAGE']);
    expect(free.tradesPerDay).toBe(2);
    expect(free.maxPositionMinor).toBe(10000);
    expect(free.ads).toBe(true);
    expect(free.monetize).toBe(0);
    expect(free.priority).toBe(false);
    expect(free.advancedRisk).toBe(false);
    expect(free.apiAccess).toBe(false);
    expect(free.monthlyPriceMinor).toBe(0);
  });
});
