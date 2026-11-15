import { Injectable, Logger, Optional } from '@nestjs/common';
import { calculateSizeMinor } from '../common/money';
import { RedisService } from '../redis/redis.service';

export interface PolymarketRawLevel {
  price: string;
  size: string;
}

export interface PolymarketBookResponse {
  market?: string;
  asset_id?: string;
  timestamp?: string;
  hash?: string;
  bids?: PolymarketRawLevel[];
  asks?: PolymarketRawLevel[];
}

export interface MappedBookLevel {
  side: 'BID' | 'ASK';
  priceMillis: number;
  qty: number;
  sizeMinor: number;
}

export interface MappedBook {
  tokenId: string;
  bids: MappedBookLevel[];
  asks: MappedBookLevel[];
  capturedAt: Date;
  staleAfterMs: number;
}

export interface BookFeedConfig {
  cacheTtlMs?: number;
  perAttemptTimeoutMs?: number;
  maxCapMs?: number;
  maxRetries?: number;
  breakerFailureThreshold?: number;
  breakerCooldownMs?: number;
}

@Injectable()
export class BookFeedService {
  private readonly logger = new Logger(BookFeedService.name);

  // CACHE: Per-instance in memory — note that this cache will not hold across load-balanced instances until BullMQ.
  private cache = new Map<string, { book: MappedBook; timestamp: number }>();
  private readonly cacheTtlMs: number;

  // Timeout & Retry Config: timeout 2s, three retries with jitter, 4s total cap
  private readonly perAttemptTimeoutMs: number;
  private readonly maxCapMs: number;
  private readonly maxRetries: number;

  // Host-level circuit breaker: shared across all tokens for clob.polymarket.com
  private failureCount = 0;
  private breakerOpen = false;
  private breakerOpenedAt?: number;
  private readonly breakerFailureThreshold: number;
  private readonly breakerCooldownMs: number;

  constructor(
    @Optional() config: BookFeedConfig = {},
    @Optional() private readonly redisService?: RedisService,
  ) {
    this.cacheTtlMs = config.cacheTtlMs ?? 10_000;
    this.perAttemptTimeoutMs = config.perAttemptTimeoutMs ?? 2_000;
    this.maxCapMs = config.maxCapMs ?? 4_000;
    this.maxRetries = config.maxRetries ?? 3;
    this.breakerFailureThreshold = config.breakerFailureThreshold ?? 5;
    this.breakerCooldownMs = config.breakerCooldownMs ?? 60_000;
  }

  isBreakerOpen(): boolean {
    if (!this.breakerOpen) return false;
    if (this.breakerOpenedAt && Date.now() - this.breakerOpenedAt >= this.breakerCooldownMs) {
      // Cooldown passed — allow trial request (half-open)
      return false;
    }
    return true;
  }

  recordHostFailure(): void {
    this.failureCount++;
    if (this.failureCount >= this.breakerFailureThreshold) {
      this.breakerOpen = true;
      this.breakerOpenedAt = Date.now();
      this.logger.warn(`Polymarket CLOB host circuit breaker OPENED after ${this.failureCount} consecutive failures`);
    }
  }

  recordHostSuccess(): void {
    this.failureCount = 0;
    this.breakerOpen = false;
    this.breakerOpenedAt = undefined;
  }

  clearCache(): void {
    this.cache.clear();
  }

  resetBreaker(): void {
    this.failureCount = 0;
    this.breakerOpen = false;
    this.breakerOpenedAt = undefined;
  }

  getBreakerState() {
    return {
      isOpen: this.isBreakerOpen(),
      failureCount: this.failureCount,
      breakerOpenedAt: this.breakerOpenedAt,
    };
  }

  async fetchBook(tokenId: string): Promise<MappedBook> {
    const now = Date.now();
    const cacheKey = `book:${tokenId}`;

    // 1. Check Redis cache first (SET key value EX 10), falling back to in-memory cache
    if (this.redisService) {
      try {
        const cachedStr = await this.redisService.get(cacheKey);
        if (cachedStr) {
          const parsed = JSON.parse(cachedStr) as MappedBook;
          parsed.capturedAt = new Date(parsed.capturedAt);
          return parsed;
        }
      } catch (err: any) {
        this.logger.warn(`Redis book cache get error: ${err.message}`);
      }
    } else {
      const cached = this.cache.get(tokenId);
      if (cached && now - cached.timestamp < this.cacheTtlMs) {
        return cached.book;
      }
    }

    // 2. Check host-level circuit breaker
    if (this.isBreakerOpen()) {
      throw new Error(`STALE_BOOK: Polymarket host circuit breaker is OPEN (${this.failureCount} failures)`);
    }

    const startTime = Date.now();
    let lastError: Error | null = null;
    let rawResponse: PolymarketBookResponse | null = null;

    // 3. Retry loop with per-attempt timeout and total 4s cap
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const elapsed = Date.now() - startTime;
      if (elapsed >= this.maxCapMs) {
        lastError = new Error(`Total 4s timeout cap exceeded (${elapsed}ms elapsed)`);
        break;
      }

      try {
        const remainingCap = this.maxCapMs - elapsed;
        const timeout = Math.min(this.perAttemptTimeoutMs, remainingCap);

        const url = `https://clob.polymarket.com/book?token_id=${encodeURIComponent(tokenId)}`;
        const res = await fetch(url, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(timeout),
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }

        rawResponse = (await res.json()) as PolymarketBookResponse;
        break; // Successfully received response
      } catch (err: any) {
        lastError = err;
        if (attempt < this.maxRetries) {
          const jitterMs = 20 + Math.floor(Math.random() * 30);
          if (Date.now() - startTime + jitterMs < this.maxCapMs) {
            await new Promise((resolve) => setTimeout(resolve, jitterMs));
          } else {
            break;
          }
        }
      }
    }

    if (!rawResponse) {
      this.recordHostFailure();
      throw new Error(`STALE_BOOK: Failed to fetch orderbook for token ${tokenId} (${lastError?.message || 'unknown error'})`);
    }

    // 4. Map the response to BookLevel
    // price -> priceMillis integer mills (e.g. "0.61" -> 610, "0.001" -> 1)
    // size -> qty (whole shares, e.g. "9794.84" -> 9795)
    // sizeMinor = Math.round(qty * priceMillis / 10)
    // side -> 'BID' for bids, 'ASK' for asks
    // Mapper sorts: asks ascending by priceMillis, bids descending by priceMillis
    const mappedBids: MappedBookLevel[] = (rawResponse.bids || [])
      .map((b) => {
        const priceMillis = Math.round(parseFloat(b.price) * 1000);
        const qty = Math.round(parseFloat(b.size));
        const sizeMinor = calculateSizeMinor(qty, priceMillis);
        return { side: 'BID' as const, priceMillis, qty, sizeMinor };
      })
      .filter((b) => b.priceMillis > 0 && b.qty > 0)
      .sort((a, b) => b.priceMillis - a.priceMillis); // Bids descending

    const mappedAsks: MappedBookLevel[] = (rawResponse.asks || [])
      .map((a) => {
        const priceMillis = Math.round(parseFloat(a.price) * 1000);
        const qty = Math.round(parseFloat(a.size));
        const sizeMinor = calculateSizeMinor(qty, priceMillis);
        return { side: 'ASK' as const, priceMillis, qty, sizeMinor };
      })
      .filter((a) => a.priceMillis > 0 && a.qty > 0)
      .sort((a, b) => a.priceMillis - b.priceMillis); // Asks ascending

    // 5. Open breaker or empty book -> throw
    if (mappedBids.length === 0 && mappedAsks.length === 0) {
      this.recordHostFailure();
      throw new Error(`STALE_BOOK: Orderbook for token ${tokenId} is empty (0 bids and 0 asks)`);
    }

    // Host call succeeded
    this.recordHostSuccess();

    // 6. Staleness validates against the payload timestamp, not local capture time
    const payloadTimestampMs = rawResponse.timestamp
      ? parseInt(rawResponse.timestamp, 10)
      : Date.now();
    const capturedAt = new Date(payloadTimestampMs);

    const book: MappedBook = {
      tokenId,
      bids: mappedBids,
      asks: mappedAsks,
      capturedAt,
      staleAfterMs: 60_000,
    };

    // Cache mapped book in Redis (SET key value EX 10) or in-memory map
    if (this.redisService) {
      try {
        await this.redisService.set(cacheKey, JSON.stringify(book), 'EX', 10);
      } catch (err: any) {
        this.logger.warn(`Redis book cache set error: ${err.message}`);
      }
    } else {
      this.cache.set(tokenId, { book, timestamp: Date.now() });
    }

    return book;
  }
}
