import { Injectable } from '@nestjs/common';

export type MetricCounterName =
  | 'NONCE_GAP'
  | 'USER_LIVE_CACHE'
  | 'TREASURY_LOW_BALANCE'
  | 'TREASURY_LOW_GAS';

/**
 * MetricsService provides in-memory metric counters for launch observability:
 * - NONCE_GAP: on-chain nonce gaps detected during boot reconciliation or payout broadcast.
 * - USER_LIVE_CACHE: live balance cache mismatches detected and auto-corrected against ledger.
 * - TREASURY_LOW_BALANCE: pre-flight rejections when on-chain treasury USDC is insufficient.
 * - TREASURY_LOW_GAS: pre-flight rejections when on-chain treasury MATIC gas reserve is low.
 *
 * ARCHITECTURE NOTE:
 * These counters are currently maintained per-process in Node.js heap memory for zero latency
 * and zero external dependencies during single-replica launch.
 *
 * TODO(prod-scale): Upgrade to Redis-backed distributed atomic counters (e.g. HINCRBY
 * metrics:counters <counter_name> <delta>) when scaling horizontally across multi-pod clusters.
 */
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
