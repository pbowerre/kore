import { Injectable } from '@nestjs/common';

export type MetricCounterName =
  | 'NONCE_GAP'
  | 'USER_LIVE_CACHE'
  | 'TREASURY_LOW_BALANCE'
  | 'TREASURY_LOW_GAS';

@Injectable()
export class MetricsService {
  private static readonly counters = new Map<string, number>([
    ['NONCE_GAP', 0],
    ['USER_LIVE_CACHE', 0],
    ['TREASURY_LOW_BALANCE', 0],
    ['TREASURY_LOW_GAS', 0],
  ]);

  static getInstance(): MetricsService {
    return new MetricsService();
  }

  increment(name: MetricCounterName | string, delta = 1): number {
    const current = MetricsService.counters.get(name) ?? 0;
    const updated = current + delta;
    MetricsService.counters.set(name, updated);
    return updated;
  }

  get(name: MetricCounterName | string): number {
    return MetricsService.counters.get(name) ?? 0;
  }

  getAll(): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [key, value] of MetricsService.counters.entries()) {
      result[key] = value;
    }
    return result;
  }

  reset(): void {
    for (const key of MetricsService.counters.keys()) {
      MetricsService.counters.set(key, 0);
    }
  }
}
