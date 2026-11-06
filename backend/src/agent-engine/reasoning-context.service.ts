import { Injectable, NotFoundException, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BookFeedService } from '../trading/book-feed.service';
import { TIERS } from '../config/tiers';

/**
 * Single-letter key mapping for token discipline (<8,000 TPM limit):
 * t: timestamp (ISO now)
 * m: market title
 * v: 24h volume in whole USD
 * b: available user cash balance in minor cents
 * o: active open positions count
 * l: agent risk limits
 *    l.s: maxPositionSizeMinor (cents)
 *    l.d: maxDailyLossMinor (cents)
 *    l.p: maxOpenPositions
 * y: YES contract orderbook
 *    y.bb: best bid in mills
 *    y.ba: best ask in mills
 *    y.b: top 3 bids [[priceMillis, qty], ...] (descending)
 *    y.a: top 3 asks [[priceMillis, qty], ...] (ascending)
 * n: NO contract orderbook
 *    n.bb: best bid in mills
 *    n.ba: best ask in mills
 *    n.b: top 3 bids [[priceMillis, qty], ...] (descending)
 *    n.a: top 3 asks [[priceMillis, qty], ...] (ascending)
 */
export interface ReasoningContextPayload {
  t: string;
  m: string;
  v: number;
  b: number;
  o: number;
  l: {
    s: number;
    d: number;
    p: number;
  };
  y: {
    bb: number;
    ba: number;
    b: [number, number][];
    a: [number, number][];
  };
  n: {
    bb: number;
    ba: number;
    b: [number, number][];
    a: [number, number][];
  };
}

export function buildSystemPrompt(currentDate: string = new Date().toISOString()): string {
  return `Current date: ${currentDate}.
The payload is authoritative.
No recalled facts.
No invented probability shifts.
Respond only via schema.`;
}

export function countTokens(payload: any): number {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  // Conservative estimate: 1 token per 3.5 characters
  return Math.ceil(json.length / 3.5);
}

@Injectable()
export class ReasoningContextService {
  private readonly logger = new Logger(ReasoningContextService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly bookFeedService?: BookFeedService,
  ) {}

  /**
   * Builds the token-disciplined reasoning context payload via DB reads only.
   */
  async build(marketId: string, agentId: string, nowIso?: string): Promise<ReasoningContextPayload> {
    const market = await this.prisma.market.findUnique({
      where: { id: marketId },
    });
    if (!market) {
      throw new NotFoundException(`Market with ID ${marketId} not found`);
    }

    const agent = await this.prisma.agent.findUnique({
      where: { id: agentId },
      include: { riskConfig: true, owner: true },
    });
    if (!agent) {
      throw new NotFoundException(`Agent with ID ${agentId} not found`);
    }

    // DB read: open position count for this agent
    const openPositionsCount = await this.prisma.position.count({
      where: { agentId, status: 'OPEN' },
    });

    // DB read: available balance from agent owner
    let availableBalance = 1_000_000;
    if (agent.owner) {
      availableBalance = agent.owner.testBalanceMinor ?? 1_000_000;
    } else if (agent.ownerId) {
      const owner = await this.prisma.user.findUnique({
        where: { id: agent.ownerId },
      });
      if (owner) {
        availableBalance = owner.testBalanceMinor ?? 1_000_000;
      }
    }

    // DB read: latest orderbook snapshot with levels
    const snapshot = await this.prisma.bookSnapshot.findFirst({
      where: { marketId },
      orderBy: { capturedAt: 'desc' },
      include: { bids: true, asks: true },
    });

    let yBestBid = 0;
    let yBestAsk = 1000;
    let yTopBids: [number, number][] = [];
    let yTopAsks: [number, number][] = [];

    if (snapshot && (snapshot.bids.length > 0 || snapshot.asks.length > 0)) {
      const sortedBids = [...snapshot.bids].sort((a, b) => b.priceMillis - a.priceMillis);
      const sortedAsks = [...snapshot.asks].sort((a, b) => a.priceMillis - b.priceMillis);

      if (sortedBids.length > 0) {
        yBestBid = sortedBids[0].priceMillis;
      }
      if (sortedAsks.length > 0) {
        yBestAsk = sortedAsks[0].priceMillis;
      }

      yTopBids = sortedBids.slice(0, 3).map((b) => [b.priceMillis, b.qty]);
      yTopAsks = sortedAsks.slice(0, 3).map((a) => [a.priceMillis, a.qty]);
    } else {
      // Fallback if no snapshot in DB
      yBestAsk = market.yesPriceMillis;
      yBestBid = Math.max(0, market.yesPriceMillis - 20);
      yTopBids = [[yBestBid, 1000]];
      yTopAsks = [[yBestAsk, 1000]];
    }

    // NO book resolution: fetch real NO book via noTokenId. On failure, fall back to derived and log ONCE per cycle.
    let nBestBid = 0;
    let nBestAsk = 1000;
    let nTopBids: [number, number][] = [];
    let nTopAsks: [number, number][] = [];
    let realNoBookFetched = false;

    if (market.noTokenId && this.bookFeedService) {
      try {
        const noBook = await this.bookFeedService.fetchBook(market.noTokenId);
        if (noBook && (noBook.bids.length > 0 || noBook.asks.length > 0)) {
          if (noBook.bids.length > 0) {
            nBestBid = noBook.bids[0].priceMillis;
            nTopBids = noBook.bids.slice(0, 3).map((b) => [b.priceMillis, b.qty]);
          }
          if (noBook.asks.length > 0) {
            nBestAsk = noBook.asks[0].priceMillis;
            nTopAsks = noBook.asks.slice(0, 3).map((a) => [a.priceMillis, a.qty]);
          }
          realNoBookFetched = true;
        }
      } catch (err: any) {
        // Log once per cycle, never per level
        this.logger.warn(
          `Cycle [${market.id}]: Real NO book fetch failed for token ${market.noTokenId}, falling back to derived NO book from YES: ${err?.message || err}`,
        );
      }
    }

    if (!realNoBookFetched) {
      // Fallback: derive NO book from YES book
      nBestBid = Math.max(0, 1000 - yBestAsk);
      nBestAsk = Math.min(1000, 1000 - yBestBid);
      nTopBids = yTopAsks.map(([askPrice, qty]) => [
        Math.max(0, 1000 - askPrice),
        qty,
      ]);
      nTopAsks = yTopBids.map(([bidPrice, qty]) => [
        Math.min(1000, 1000 - bidPrice),
        qty,
      ]);
    }

    const payload: ReasoningContextPayload = {
      t: nowIso || new Date().toISOString(),
      m: market.title,
      v: market.volumeUsd,
      b: availableBalance,
      o: openPositionsCount,
      l: {
        s: agent.riskConfig?.maxPositionSizeMinor ?? TIERS.FREE.maxPositionMinor,
        d: agent.riskConfig?.maxDailyLossMinor ?? 50_000,
        p: agent.riskConfig?.maxOpenPositions ?? 3,
      },
      y: {
        bb: yBestBid,
        ba: yBestAsk,
        b: yTopBids,
        a: yTopAsks,
      },
      n: {
        bb: nBestBid,
        ba: nBestAsk,
        b: nTopBids,
        a: nTopAsks,
      },
    };

    return payload;
  }
}
