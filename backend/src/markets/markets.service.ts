import { Injectable, NotFoundException, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { toMinor, toMillis, toUsd } from '../common/money';
import { hardenedFetch, CircuitBreakerOpenError } from '../common/hardened-fetch';
import { defaultHostCircuitBreaker } from '../common/circuit-breaker';

@Injectable()
export class MarketsService {
  private readonly logger = new Logger(MarketsService.name);
  private lastLoggedColdStartMs = 0;
  private readonly coldStartCooldownMs = 60_000;

  constructor(private prisma: PrismaService) {}

  private logColdStartBreakerOpen() {
    const now = Date.now();
    if (now - this.lastLoggedColdStartMs >= this.coldStartCooldownMs) {
      this.logger.warn('UPSTREAM_UNAVAILABLE');
      this.lastLoggedColdStartMs = now;
    }
  }

  async findAll() {
    const count = await this.prisma.market.count();
    if (count === 0) {
      if (defaultHostCircuitBreaker.isHostOpen('gamma-api.polymarket.com')) {
        this.logColdStartBreakerOpen();
      } else {
        try {
          await this.syncLivePolymarketMarkets();
        } catch (err: any) {
          if (
            err instanceof CircuitBreakerOpenError ||
            err.name === 'CircuitBreakerOpenError' ||
            (err instanceof HttpException && err.getStatus() === HttpStatus.SERVICE_UNAVAILABLE)
          ) {
            this.logColdStartBreakerOpen();
          } else {
            throw err;
          }
        }
      }
    }
    return this.prisma.market.findMany({
      orderBy: { volumeUsd: 'desc' },
    });
  }

  async findOne(id: string) {
    const market = await this.prisma.market.findUnique({
      where: { id },
      include: { snapshots: { take: 10, orderBy: { timestamp: 'desc' } } },
    });
    
    if (!market) {
      throw new NotFoundException(`Market with ID ${id} not found`);
    }
    
    return market;
  }

  // Live Prediction Market Ingestion from Polymarket Gamma API (100% Free Public API)
  async syncLivePolymarketMarkets() {
    try {
      this.logger.log('Fetching live crypto & active prediction markets from Polymarket Gamma API...');
      const [cryptoRes, generalRes] = await Promise.allSettled([
        hardenedFetch(
          'https://gamma-api.polymarket.com/markets?limit=25&active=true&closed=false&tag_slug=crypto&order=volume24hr&ascending=false',
          undefined,
          { host: 'gamma-api.polymarket.com' },
        ),
        hardenedFetch(
          'https://gamma-api.polymarket.com/markets?limit=25&active=true&closed=false&order=volume24hr&ascending=false',
          undefined,
          { host: 'gamma-api.polymarket.com' },
        ),
      ]);

      const merged: Array<{ item: any; isCryptoTag: boolean }> = [];
      const seenQuestions = new Set<string>();

      const appendFromResponse = async (
        settled: PromiseSettledResult<Response>,
        isCryptoTag: boolean,
      ) => {
        if (settled.status !== 'fulfilled' || !settled.value.ok) return;
        const json = await settled.value.json().catch(() => []);
        if (!Array.isArray(json)) return;
        for (const item of json) {
          if (!item?.question || seenQuestions.has(item.question)) continue;
          seenQuestions.add(item.question);
          merged.push({ item, isCryptoTag });
        }
      };

      await appendFromResponse(cryptoRes, true);
      await appendFromResponse(generalRes, false);

      if (merged.length === 0) {
        return { count: 0, message: 'No active markets returned by Polymarket' };
      }

      let count = 0;
      for (const { item, isCryptoTag } of merged) {
        if (!item.question) continue;

        let yesPrice = 0.5;
        let noPrice = 0.5;
        try {
          if (typeof item.outcomePrices === 'string') {
            const parsed = JSON.parse(item.outcomePrices);
            yesPrice = parseFloat(parsed[0]) || 0.5;
            noPrice = parseFloat(parsed[1]) || +(1 - yesPrice).toFixed(4);
          } else if (Array.isArray(item.outcomePrices)) {
            yesPrice = parseFloat(item.outcomePrices[0]) || 0.5;
            noPrice = parseFloat(item.outcomePrices[1]) || +(1 - yesPrice).toFixed(4);
          }
        } catch {
          yesPrice = 0.5;
          noPrice = 0.5;
        }

        // Ingestion: Parse clobTokenIds, persist yesTokenId and noTokenId on Market.
        // Markets missing either are rejected at ingestion with a logged reason.
        let tokens: string[] = [];
        if (Array.isArray(item.clobTokenIds)) {
          tokens = item.clobTokenIds;
        } else if (typeof item.clobTokenIds === 'string') {
          try {
            tokens = JSON.parse(item.clobTokenIds);
          } catch {
            tokens = [];
          }
        }
        const yesTokenId = typeof tokens[0] === 'string' && tokens[0].trim().length > 0 ? tokens[0].trim() : undefined;
        const noTokenId = typeof tokens[1] === 'string' && tokens[1].trim().length > 0 ? tokens[1].trim() : undefined;

        if (!yesTokenId || !noTokenId) {
          this.logger.warn(`Rejected market "${item.question}" at ingestion: missing yesTokenId or noTokenId`);
          continue;
        }

        const looksCrypto =
          isCryptoTag ||
          /\b(bitcoin|btc|ethereum|eth|solana|sol|crypto|xrp|doge|bnb|ada|avax|sui|ton|token|defi)\b/i.test(
            item.question,
          );
        const category = looksCrypto
          ? 'Crypto'
          : item.events?.[0]?.category || item.groupItemTitle || 'Macro';
        const volume = parseFloat(item.volume) || parseFloat(item.volumeNum) || 0;
        const liquidity = parseFloat(item.liquidity) || parseFloat(item.liquidityNum) || 0;
        const title = item.question;
        const description = item.description || item.question;
        const endDate = item.endDate ? new Date(item.endDate) : undefined;

        const existing = await this.prisma.market.findFirst({
          where: { title },
        });

        if (existing) {
          await this.prisma.market.update({
            where: { id: existing.id },
            data: {
              category,
              endDate,
              yesPriceMillis: toMillis(yesPrice),
              noPriceMillis: toMillis(noPrice),
              volumeUsd: toUsd(volume),
              liquidityUsd: toUsd(liquidity),
              yesTokenId,
              noTokenId,
              status: item.active ? 'ACTIVE' : 'RESOLVED',
              source: 'Polymarket Live',
            },
          });
        } else {
          await this.prisma.market.create({
            data: {
              title,
              description,
              category,
              status: 'ACTIVE',
              yesPriceMillis: toMillis(yesPrice),
              noPriceMillis: toMillis(noPrice),
              volumeUsd: toUsd(volume),
              liquidityUsd: toUsd(liquidity),
              yesTokenId,
              noTokenId,
              endDate,
              source: 'Polymarket Live',
            },
          });
        }
        count++;
      }

      this.logger.log(`Successfully synced ${count} live markets from Polymarket.`);
      return { count, message: `Synced ${count} live markets from Polymarket Gamma API` };
    } catch (err: any) {
      if (err instanceof CircuitBreakerOpenError || err.name === 'CircuitBreakerOpenError') {
        throw new HttpException('UPSTREAM_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
      }
      this.logger.error(`Polymarket sync error: ${err.message}`);
      return { count: 0, error: err.message };
    }
  }

  // Alias for syncLivePolymarketMarkets
  async sync() {
    return this.syncLivePolymarketMarkets();
  }

  // Alias for backward compatibility
  async seedMockMarkets() {
    return this.syncLivePolymarketMarkets();
  }
}
