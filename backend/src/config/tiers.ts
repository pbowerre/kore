export interface TierLimits {
  agents: number;
  custom: number;
  customAgents: number;
  allowedSpecialties: string[] | null;
  tradesPerDay: number | null;
  maxPositionMinor: number;
  ads: boolean;
  monetize: number;
  priority: boolean;
  advancedRisk: boolean;
  apiAccess: boolean;
  monthlyPriceMinor: number;
}

export type PlanType = 'FREE' | 'PREMIUM' | 'PREMIUM_PLUS';

export const TIERS: Record<PlanType, TierLimits> = {
  FREE: {
    agents: 1, // arbitrage only
    custom: 1,
    customAgents: 1,
    allowedSpecialties: ['ARBITRAGE'],
    tradesPerDay: 2,
    maxPositionMinor: 10000, // $100.00
    ads: true,
    monetize: 0,
    priority: false,
    advancedRisk: false,
    apiAccess: false,
    monthlyPriceMinor: 0,
  },
  PREMIUM: {
    agents: 5,
    custom: 3,
    customAgents: 3,
    allowedSpecialties: null,
    tradesPerDay: null,
    maxPositionMinor: 25000, // $250.00
    ads: false,
    monetize: 1,
    priority: false,
    advancedRisk: false,
    apiAccess: false,
    monthlyPriceMinor: 4000, // $40.00
  },
  PREMIUM_PLUS: {
    agents: 5,
    custom: 5,
    customAgents: 5,
    allowedSpecialties: null,
    tradesPerDay: null,
    maxPositionMinor: 100000, // $1,000.00
    ads: false,
    monetize: 3,
    priority: true,
    advancedRisk: true,
    apiAccess: true,
    monthlyPriceMinor: 10000, // $100.00
  },
};

export function getTierLimits(plan?: string | null): TierLimits {
  if (!plan) return TIERS.FREE;
  const upper = plan.toUpperCase();
  if (upper === 'PREMIUM_PLUS' || upper === 'PLUS') return TIERS.PREMIUM_PLUS;
  if (upper === 'PREMIUM') return TIERS.PREMIUM;
  return TIERS.FREE;
}

export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
