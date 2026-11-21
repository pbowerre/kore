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
  maxBookAgeSec?: number;
  clobApiUrl?: string;
}

export type DegenerateBookCode =
  | 'EMPTY_BOOK'
  | 'ONE_SIDED_BOOK'
  | 'ZERO_TOUCH_SIZE'
  | 'CROSSED_BOOK'
  | 'SPREAD_WIDER_THAN_EDGE'
  | 'STALE_BOOK';

export interface BookValidationResult {
  valid: boolean;
  code?: DegenerateBookCode;
  message?: string;
}

/**
 * B3: Validates Level 2 Orderbook for degenerate scenarios.
 * Returns machine-readable error codes:
 * - EMPTY_BOOK: 0 bids and 0 asks
 * - ONE_SIDED_BOOK: missing liquidity on either bids or asks
 * - ZERO_TOUCH_SIZE: touch level resting size or quantity <= 0
 * - CROSSED_BOOK: best bid >= best ask
 * - SPREAD_WIDER_THAN_EDGE: spread exceeds agent edge
 */
export function validateOrderbook(
  book: {
    bids?: Array<{ priceMillis: number; sizeMinor?: number; qty?: number | null }>;
    asks?: Array<{ priceMillis: number; sizeMinor?: number; qty?: number | null }>;
  },
  agentEdgeMills?: number,
): BookValidationResult {
  const bids = book.bids || [];
  const asks = book.asks || [];

  if (bids.length === 0 && asks.length === 0) {
    return { valid: false, code: 'EMPTY_BOOK', message: 'Orderbook is empty (0 bids and 0 asks).' };
  }

  if (bids.length === 0 || asks.length === 0) {
    return {
      valid: false,
      code: 'ONE_SIDED_BOOK',
      message: `Orderbook is one-sided (bids=${bids.length}, asks=${asks.length}).`,
    };
  }

  // Find best bid (highest) and best ask (lowest)
  const bestBidMills = Math.max(...bids.map((b) => b.priceMillis));
  const bestAskMills = Math.min(...asks.map((a) => a.priceMillis));

  const touchBid = bids.find((b) => b.priceMillis === bestBidMills);
  const touchAsk = asks.find((a) => a.priceMillis === bestAskMills);

  if (
    !touchBid ||
    !touchAsk ||
    (touchBid.sizeMinor !== undefined && touchBid.sizeMinor <= 0) ||
    (touchAsk.sizeMinor !== undefined && touchAsk.sizeMinor <= 0) ||
    (touchBid.qty !== undefined && touchBid.qty !== null && touchBid.qty <= 0) ||
    (touchAsk.qty !== undefined && touchAsk.qty !== null && touchAsk.qty <= 0)
  ) {
    return {
      valid: false,
      code: 'ZERO_TOUCH_SIZE',
      message: 'Best price level at the touch has zero size or quantity.',
    };
  }

  if (bestBidMills >= bestAskMills) {
    return {
      valid: false,
      code: 'CROSSED_BOOK',
      message: `Book is crossed: best bid (${bestBidMills} mills) >= best ask (${bestAskMills} mills).`,
    };
  }

  if (agentEdgeMills !== undefined && agentEdgeMills > 0) {
    const spreadMills = bestAskMills - bestBidMills;
    if (spreadMills > agentEdgeMills) {
      return {
        valid: false,
        code: 'SPREAD_WIDER_THAN_EDGE',
        message: `Book spread (${spreadMills} mills) exceeds agent edge (${agentEdgeMills} mills).`,
      };
    }
  }

  return { valid: true };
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
  private readonly maxBookAgeSec: number;
  private readonly clobApiUrl: string;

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
    this.cacheTtlMs = config.cacheTtlMs ?? Number(process.env.CLOB_CACHE_TTL_MS || 10_000);
    this.perAttemptTimeoutMs = config.perAttemptTimeoutMs ?? Number(process.env.CLOB_TIMEOUT_MS || 2_000);
    this.maxCapMs = config.maxCapMs ?? Number(process.env.CLOB_MAX_CAP_MS || 4_000);
    this.maxRetries = config.maxRetries ?? Number(process.env.CLOB_MAX_RETRIES || 3);
    this.breakerFailureThreshold = config.breakerFailureThreshold ?? Number(process.env.CLOB_BREAKER_FAILURE_THRESHOLD || 5);
    this.breakerCooldownMs = config.breakerCooldownMs ?? Number(process.env.CLOB_BREAKER_COOLDOWN_MS || 30_000);
    this.maxBookAgeSec = config.maxBookAgeSec ?? Number(process.env.CLOB_MAX_BOOK_AGE_SEC || 5);
    this.clobApiUrl = config.clobApiUrl || process.env.CLOB_API_URL || process.env.POLYMARKET_CLOB_API_URL || 'https://clob.polymarket.com';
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
      throw new Error(`CLOB_CIRCUIT_BREAKER_OPEN: Polymarket host circuit breaker is OPEN (${this.failureCount} failures)`);
    }

    const startTime = Date.now();
    let lastError: Error | null = null;
    let rawResponse: PolymarketBookResponse | null = null;

    // 3. Retry loop with per-attempt timeout, full jitter exponential backoff on 429/5xx, and max cap
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const elapsed = Date.now() - startTime;
      if (elapsed >= this.maxCapMs) {
        lastError = new Error(`Total ${this.maxCapMs}ms timeout cap exceeded (${elapsed}ms elapsed)`);
        break;
      }

      try {
        const remainingCap = this.maxCapMs - elapsed;
        const timeout = Math.min(this.perAttemptTimeoutMs, remainingCap);

        const url = `${this.clobApiUrl}/book?token_id=${encodeURIComponent(tokenId)}`;
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (process.env.POLYMARKET_API_KEY) {
          headers['POLY_API_KEY'] = process.env.POLYMARKET_API_KEY;
        }
        if (process.env.POLYMARKET_PASSPHRASE) {
          headers['POLY_PASSPHRASE'] = process.env.POLYMARKET_PASSPHRASE;
        }

        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(timeout),
        });

        if (!res.ok) {
          if (res.status === 404) {
            throw new Error(`TOKEN_NOT_FOUND: Token ${tokenId} not found or delisted on Polymarket CLOB (HTTP 404)`);
          }
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }

        rawResponse = (await res.json()) as PolymarketBookResponse;
        break; // Successfully received response
      } catch (err: any) {
        lastError = err;
        if (err?.message?.includes('TOKEN_NOT_FOUND')) {
          // Delisted / missing token on exchange: do not retry, do not trip host circuit breaker
          throw err;
        }
        if (attempt < this.maxRetries) {
          // B1: Exponential backoff with full jitter on 429/5xx
          const baseDelay = 50;
          const maxBackoff = 1000;
          const expDelay = Math.min(maxBackoff, baseDelay * Math.pow(2, attempt));
          const jitterMs = Math.floor(Math.random() * expDelay) + 10;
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

    // Host call succeeded
    this.recordHostSuccess();

    // 4. Map the response to BookLevel
    const payloadTimestampMs = rawResponse.timestamp
      ? parseInt(rawResponse.timestamp, 10)
      : Date.now();
    const maxBookAgeMs = (Number(process.env.CLOB_MAX_BOOK_AGE_SEC || this.maxBookAgeSec)) * 1000;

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

    const capturedAt = new Date(payloadTimestampMs);
    const book: MappedBook = {
      tokenId,
      bids: mappedBids,
      asks: mappedAsks,
      capturedAt,
      staleAfterMs: process.env.CLOB_MAX_BOOK_AGE_SEC
        ? Number(process.env.CLOB_MAX_BOOK_AGE_SEC) * 1000
        : 60_000,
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
