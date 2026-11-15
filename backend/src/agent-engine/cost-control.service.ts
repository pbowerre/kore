import { Injectable, Logger, Optional } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

export interface CachedProposalReasoning {
  rationale: string;
  volumeUsd: number;
  timestamp: number;
  priceBucket: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export class ModelTokenBucket {
  private tokens: number;
  private lastRefill: number;
  private hasLoggedExhaustion = false;

  constructor(
    public readonly model: string,
    public readonly capacity = 8000,
    public readonly refillPerMinute = 8000,
  ) {
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }

  refill(): void {
    const now = Date.now();
    const elapsedMinutes = (now - this.lastRefill) / 60000;
    if (elapsedMinutes > 0) {
      const addedTokens = elapsedMinutes * this.refillPerMinute;
      this.tokens = Math.min(this.capacity, this.tokens + addedTokens);
      this.lastRefill = now;
      if (this.tokens >= 100) {
        this.hasLoggedExhaustion = false;
      }
    }
  }

  canConsume(required = 50): boolean {
    this.refill();
    return this.tokens >= required;
  }

  consume(amount: number): boolean {
    this.refill();
    if (this.tokens >= amount) {
      this.tokens -= amount;
      return true;
    }
    this.tokens = 0;
    return false;
  }

  getAvailableTokens(): number {
    this.refill();
    return Math.floor(this.tokens);
  }

  shouldLogExhaustion(): boolean {
    if (!this.hasLoggedExhaustion) {
      this.hasLoggedExhaustion = true;
      return true;
    }
    return false;
  }

  // Helper for testing
  forceExhaust(): void {
    this.tokens = 0;
  }
}

@Injectable()
export class CostControlService {
  private readonly logger = new Logger(CostControlService.name);

  // Proposal cache: (marketId:action:priceBucket) -> CachedProposalReasoning
  private readonly cache = new Map<string, CachedProposalReasoning>();
  private readonly CACHE_TTL_MS = 30 * 60 * 1000; // 30 min

  // Token buckets per model at 8,000/min
  private readonly buckets = new Map<string, ModelTokenBucket>();
  private readonly loggedExhaustionRedis = new Set<string>();

  constructor(@Optional() private readonly redisService?: RedisService) {}

  getOrCreateBucket(model: string): ModelTokenBucket {
    if (!this.buckets.has(model)) {
      this.buckets.set(model, new ModelTokenBucket(model, 8000, 8000));
    }
    return this.buckets.get(model)!;
  }

  /**
   * Generates cache key (marketId, action, priceBucket in mills).
   * Buckets priceMillis into 10-mill (1-cent) intervals.
   * Two calls 1 mill apart (e.g. 500 and 501) map to the same bucket (500).
   */
  getCacheKey(marketId: string, action: string, priceMillis: number): string {
    const priceBucket = Math.floor(priceMillis / 10) * 10;
    return `${marketId}:${action}:${priceBucket}`;
  }

  /**
   * Checks the reasoning cache with TTL 30 min and 25% volume move invalidation.
   */
  getCachedReasoning(
    marketId: string,
    action: string,
    priceMillis: number,
    currentVolumeUsd: number,
  ): string | null {
    const key = this.getCacheKey(marketId, action, priceMillis);
    const entry = this.cache.get(key);
    if (!entry) return null;

    const now = Date.now();
    // 1. Check TTL
    if (now - entry.timestamp > this.CACHE_TTL_MS) {
      this.cache.delete(key);
      return null;
    }

    // 2. Invalidate on 25% volume move
    if (entry.volumeUsd > 0 && currentVolumeUsd > 0) {
      const volumeDelta = Math.abs(currentVolumeUsd - entry.volumeUsd);
      const moveFraction = volumeDelta / entry.volumeUsd;
      if (moveFraction >= 0.25) {
        this.logger.log(`Cache invalidated for ${key}: volume moved by ${(moveFraction * 100).toFixed(1)}% (>= 25%)`);
        this.cache.delete(key);
        return null;
      }
    }

    return entry.rationale;
  }

  setCachedReasoning(
    marketId: string,
    action: string,
    priceMillis: number,
    currentVolumeUsd: number,
    rationale: string,
  ): void {
    const key = this.getCacheKey(marketId, action, priceMillis);
    const priceBucket = Math.floor(priceMillis / 10) * 10;
    this.cache.set(key, {
      rationale,
      volumeUsd: currentVolumeUsd,
      timestamp: Date.now(),
      priceBucket,
    });
  }

  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Spends real usage from response or checks if call is permitted.
   * Backed by Redis atomic Lua script (INCRBY + EXPIRE on first increment)
   * or in-memory bucket when Redis is not configured.
   */
  async checkAndSpendTokens(
    model: string,
    usageOrEstimated = 50,
  ): Promise<{ allowed: boolean; available: number }> {
    if (this.redisService) {
      try {
        const key = `tokens:${model}`;
        const LUA_TOKEN_BUCKET = `
local current = redis.call('INCRBY', KEYS[1], ARGV[1])
if current == tonumber(ARGV[1]) then
  redis.call('EXPIRE', KEYS[1], ARGV[2])
end
if current > tonumber(ARGV[3]) then
  return {0, current}
else
  return {1, current}
end
`;
        const res = (await this.redisService.eval(
          LUA_TOKEN_BUCKET,
          1,
          key,
          usageOrEstimated,
          60, // 60s TTL
          8000, // 8,000/min ceiling
        )) as [number, number];

        const allowed = res[0] === 1;
        const currentSpent = Number(res[1]);
        const available = Math.max(0, 8000 - currentSpent);

        if (!allowed) {
          if (!this.loggedExhaustionRedis.has(model)) {
            this.loggedExhaustionRedis.add(model);
            this.logger.warn(
              `Token bucket exhausted for model [${model}]. 8,000/min ceiling reached. Halting calls.`,
            );
          }
        } else {
          this.loggedExhaustionRedis.delete(model);
        }

        return { allowed, available };
      } catch (err: any) {
        this.logger.warn(`Redis token bucket error: ${err.message}, falling back to memory bucket`);
      }
    }

    const bucket = this.getOrCreateBucket(model);
    if (!bucket.canConsume(usageOrEstimated)) {
      if (bucket.shouldLogExhaustion()) {
        this.logger.warn(`Token bucket exhausted for model [${model}]. 8,000/min ceiling reached. Halting calls.`);
      }
      return { allowed: false, available: bucket.getAvailableTokens() };
    }
    bucket.consume(usageOrEstimated);
    return { allowed: true, available: bucket.getAvailableTokens() };
  }

  /**
   * Evaluates whether edge is more than 15 points outside the agent's target band.
   * If outside: skips model call, saving LLM budget.
   */
  isEdgeOutsideBand(recomputedEdge: number, targetEdge: number, maxBandDistance = 15.0): boolean {
    const distance = Math.abs(recomputedEdge - targetEdge);
    return distance > maxBandDistance;
  }
}
