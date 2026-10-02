import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MarketsService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    return this.prisma.market.findMany({
      orderBy: { liquidity: 'desc' }
    });
  }

  async findOne(id: string) {
    const market = await this.prisma.market.findUnique({
      where: { id },
      include: { snapshots: { take: 10, orderBy: { timestamp: 'desc' } } }
    });
    
    if (!market) {
      throw new NotFoundException(`Market with ID ${id} not found`);
    }
    
    return market;
  }

  // Development / Mock Data Utility
  async seedMockMarkets() {
    const count = await this.prisma.market.count();
    if (count > 0) return { message: 'Markets already seeded' };

    await this.prisma.market.createMany({
      data: [
        {
          title: 'BTC above $100k by December?',
          description: 'Will Bitcoin cross $100,000 USD before Dec 31st?',
          category: 'Crypto',
          status: 'ACTIVE',
          yesPrice: 0.54,
          noPrice: 0.46,
          volume: 2500000,
          liquidity: 500000,
          source: 'MockProvider'
        },
        {
          title: 'ETH ETF Approval?',
          description: 'Will a Spot ETH ETF be fully approved next month?',
          category: 'Crypto',
          status: 'ACTIVE',
          yesPrice: 0.61,
          noPrice: 0.39,
          volume: 1200000,
          liquidity: 300000,
          source: 'MockProvider'
        },
        {
          title: 'Federal Reserve rate cut in September?',
          description: 'Will the Fed cut interest rates by at least 25 bps?',
          category: 'Finance',
          status: 'ACTIVE',
          yesPrice: 0.85,
          noPrice: 0.15,
          volume: 8500000,
          liquidity: 1500000,
          source: 'MockProvider'
        }
      ]
    });

    return { message: 'Mock markets seeded' };
  }
}
