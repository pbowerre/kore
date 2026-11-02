import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { toMinor, toUsd } from '../common/money';

@Injectable()
export class MarketsService {
  private readonly logger = new Logger(MarketsService.name);

  constructor(private prisma: PrismaService) {}

  async findAll() {
    const count = await this.prisma.market.count();
    if (count === 0) {
      await this.syncLivePolymarketMarkets();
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
      this.logger.log('Fetching live prediction markets from Polymarket Gamma API...');
      const response = await fetch('https://gamma-api.polymarket.com/markets?limit=15&active=true&closed=false');
      if (!response.ok) {
        throw new Error(`Polymarket API returned status ${response.status}`);
      }
      const data = await response.json();
      if (!Array.isArray(data) || data.length === 0) {
        return { count: 0, message: 'No active markets returned by Polymarket' };
      }

      let count = 0;
      for (const item of data) {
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

        const category = item.events?.[0]?.category || item.groupItemTitle || 'Macro';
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
              yesPriceMinor: toMinor(yesPrice),
              noPriceMinor: toMinor(noPrice),
              volumeUsd: toUsd(volume),
              liquidityUsd: toUsd(liquidity),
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
              yesPriceMinor: toMinor(yesPrice),
              noPriceMinor: toMinor(noPrice),
              volumeUsd: toUsd(volume),
              liquidityUsd: toUsd(liquidity),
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
      this.logger.error(`Polymarket sync error: ${err.message}`);
      return { count: 0, error: err.message };
    }
  }

  // Alias for backward compatibility
  async seedMockMarkets() {
    return this.syncLivePolymarketMarkets();
  }
}
