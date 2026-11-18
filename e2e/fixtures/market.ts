import type { PrismaClient } from '../../backend/node_modules/@prisma/client/index.js';
import type Redis from 'ioredis';

export interface DeterministicPricePoint {
  label: string;
  yesPriceMillis: number;
  noPriceMillis: number;
  bidPriceMillis: number;
  askPriceMillis: number;
  volumeUsd: number;
}

/**
 * Fixed price series for deterministic accounting verification:
 *   Step 0 (Entry): 0.40 (400 mills)
 *   Step 1 (Partial exit): 0.60 (600 mills)
 *   Step 2 (Mark-to-market): 0.55 (550 mills)
 */
export const DETERMINISTIC_PRICE_SERIES: DeterministicPricePoint[] = [
  {
    label: 'ENTRY_040',
    yesPriceMillis: 400,
    noPriceMillis: 600,
    bidPriceMillis: 400,
    askPriceMillis: 400,
    volumeUsd: 1000000,
  },
  {
    label: 'PARTIAL_SELL_060',
    yesPriceMillis: 600,
    noPriceMillis: 400,
    bidPriceMillis: 600,
    askPriceMillis: 600,
    volumeUsd: 1500000,
  },
  {
    label: 'MARK_055',
    yesPriceMillis: 550,
    noPriceMillis: 450,
    bidPriceMillis: 550,
    askPriceMillis: 550,
    volumeUsd: 2000000,
  },
];

export const DETERMINISTIC_YES_TOKEN = 'g1-det-yes-token';
export const DETERMINISTIC_NO_TOKEN = 'g1-det-no-token';

export async function seedDeterministicOrderbook(
  redis: Redis,
  point: DeterministicPricePoint,
  options?: {
    yesTokenId?: string;
    noTokenId?: string;
    depthSizeMinor?: number;
  },
): Promise<void> {
  const yesTokenId = options?.yesTokenId ?? DETERMINISTIC_YES_TOKEN;
  const noTokenId = options?.noTokenId ?? DETERMINISTIC_NO_TOKEN;
  const depthSizeMinor = options?.depthSizeMinor ?? 100000; // $1,000.00 fixed depth per side

  const yesBook = {
    tokenId: yesTokenId,
    bids: [
      {
        side: 'BID',
        priceMillis: point.bidPriceMillis,
        qty: Math.round((depthSizeMinor * 10) / point.bidPriceMillis),
        sizeMinor: depthSizeMinor,
      },
    ],
    asks: [
      {
        side: 'ASK',
        priceMillis: point.askPriceMillis,
        qty: Math.round((depthSizeMinor * 10) / point.askPriceMillis),
        sizeMinor: depthSizeMinor,
      },
    ],
    capturedAt: new Date().toISOString(),
    timestamp: Date.now(),
  };

  const noBidMillis = 1000 - point.askPriceMillis;
  const noAskMillis = 1000 - point.bidPriceMillis;
  const noBook = {
    tokenId: noTokenId,
    bids: [
      {
        side: 'BID',
        priceMillis: noBidMillis,
        qty: Math.round((depthSizeMinor * 10) / noBidMillis),
        sizeMinor: depthSizeMinor,
      },
    ],
    asks: [
      {
        side: 'ASK',
        priceMillis: noAskMillis,
        qty: Math.round((depthSizeMinor * 10) / noAskMillis),
        sizeMinor: depthSizeMinor,
      },
    ],
    capturedAt: new Date().toISOString(),
    timestamp: Date.now(),
  };

  await redis.set(`book:${yesTokenId}`, JSON.stringify(yesBook), 'EX', 3600);
  await redis.set(`book:${noTokenId}`, JSON.stringify(noBook), 'EX', 3600);
}

export interface DeterministicMarketFixture {
  market: any;
  buyerAgent: any;
  sellerAgent: any;
  priceSeries: DeterministicPricePoint[];
  setPricePoint: (index: number) => Promise<void>;
  teardown: () => Promise<void>;
}

/**
 * Seeds a fully deterministic market with fixed Redis orderbooks, a fixed price series,
 * and two specialist agents (one buyer, one seller). No live Polymarket or live LLM calls.
 */
export async function seedDeterministicMarketFixture(
  prisma: PrismaClient,
  redis: Redis,
  params: {
    buyerOwnerId: string;
    sellerOwnerId?: string;
    suffix?: string;
  },
): Promise<DeterministicMarketFixture> {
  const tag = params.suffix ?? String(Date.now());
  const yesTokenId = `${DETERMINISTIC_YES_TOKEN}-${tag}`;
  const noTokenId = `${DETERMINISTIC_NO_TOKEN}-${tag}`;
  const sellerOwnerId = params.sellerOwnerId ?? params.buyerOwnerId;
  const initialPoint = DETERMINISTIC_PRICE_SERIES[0];

  const market = await prisma.market.create({
    data: {
      title: `Deterministic G1 Market (${tag})`,
      category: 'Crypto',
      status: 'ACTIVE',
      yesPrice: initialPoint.yesPriceMillis / 1000,
      yesPriceMillis: initialPoint.yesPriceMillis,
      noPrice: initialPoint.noPriceMillis / 1000,
      noPriceMillis: initialPoint.noPriceMillis,
      volume: initialPoint.volumeUsd,
      volumeUsd: initialPoint.volumeUsd,
      liquidity: 500000,
      liquidityUsd: 500000,
      source: 'DeterministicFixture',
      yesTokenId,
      noTokenId,
      snapshots: {
        create: DETERMINISTIC_PRICE_SERIES.map((pt, idx) => ({
          yesPrice: pt.yesPriceMillis / 1000,
          yesPriceMillis: pt.yesPriceMillis,
          noPrice: pt.noPriceMillis / 1000,
          noPriceMillis: pt.noPriceMillis,
          volumeUsd: pt.volumeUsd,
          liquidityUsd: 500000,
          timestamp: new Date(Date.now() - (DETERMINISTIC_PRICE_SERIES.length - idx) * 60000),
        })),
      },
    },
  });

  await seedDeterministicOrderbook(redis, initialPoint, { yesTokenId, noTokenId });

  const buyerAgent = await prisma.agent.create({
    data: {
      name: `Deterministic Buyer (${tag})`,
      slug: `g1-det-buyer-${tag}`,
      description: 'Deterministic buyer agent for G1 accounting verification',
      ownerId: params.buyerOwnerId,
      role: 'TRADING',
      specialty: 'MOMENTUM',
      isSystemAgent: false,
      isPlatform: false,
      status: 'PAPER_TRADING',
      executionMode: 'PAPER',
      strategy: {
        create: {
          marketCategories: ['Crypto'],
          minProbabilityEdge: 5.0,
          minConfidence: 60.0,
          liquidityPreference: 'HIGH',
        },
      },
      riskConfig: {
        create: {
          maxPositionSize: 500.0,
          maxPositionSizeMinor: 50000,
          maxDailyLoss: 1000.0,
          maxDailyLossMinor: 100000,
          maxDrawdown: 50.0,
          maxOpenPositions: 10,
        },
      },
    },
  });

  const sellerAgent = await prisma.agent.create({
    data: {
      name: `Deterministic Seller (${tag})`,
      slug: `g1-det-seller-${tag}`,
      description: 'Deterministic seller agent for G1 accounting verification',
      ownerId: sellerOwnerId,
      role: 'TRADING',
      specialty: 'MEAN_REVERSION',
      isSystemAgent: false,
      isPlatform: false,
      status: 'PAPER_TRADING',
      executionMode: 'PAPER',
      strategy: {
        create: {
          marketCategories: ['Crypto'],
          minProbabilityEdge: 5.0,
          minConfidence: 60.0,
          liquidityPreference: 'HIGH',
        },
      },
      riskConfig: {
        create: {
          maxPositionSize: 500.0,
          maxPositionSizeMinor: 50000,
          maxDailyLoss: 1000.0,
          maxDailyLossMinor: 100000,
          maxDrawdown: 50.0,
          maxOpenPositions: 10,
        },
      },
    },
  });

  const setPricePoint = async (index: number) => {
    const pt = DETERMINISTIC_PRICE_SERIES[index];
    if (!pt) throw new Error(`Invalid price series index: ${index}`);
    await prisma.market.update({
      where: { id: market.id },
      data: {
        yesPrice: pt.yesPriceMillis / 1000,
        yesPriceMillis: pt.yesPriceMillis,
        noPrice: pt.noPriceMillis / 1000,
        noPriceMillis: pt.noPriceMillis,
        volume: pt.volumeUsd,
        volumeUsd: pt.volumeUsd,
      },
    });
    await seedDeterministicOrderbook(redis, pt, { yesTokenId, noTokenId });
  };

  const teardown = async () => {
    const agentIds = [buyerAgent.id, sellerAgent.id];
    await prisma.reasoningEvent.deleteMany({ where: { agentId: { in: agentIds } } });
    await prisma.tradeProposal.deleteMany({ where: { agentId: { in: agentIds } } });
    await prisma.trade.deleteMany({ where: { agentId: { in: agentIds } } });
    await prisma.position.deleteMany({ where: { agentId: { in: agentIds } } });
    await prisma.agentStrategy.deleteMany({ where: { agentId: { in: agentIds } } });
    await prisma.agentRiskConfig.deleteMany({ where: { agentId: { in: agentIds } } });
    await prisma.agent.deleteMany({ where: { id: { in: agentIds } } });
    await prisma.marketSnapshot.deleteMany({ where: { marketId: market.id } });
    await prisma.bookSnapshot.deleteMany({ where: { marketId: market.id } });
    await prisma.market.deleteMany({ where: { id: market.id } });
    await redis.del(`book:${yesTokenId}`, `book:${noTokenId}`);
  };

  return {
    market,
    buyerAgent,
    sellerAgent,
    priceSeries: DETERMINISTIC_PRICE_SERIES,
    setPricePoint,
    teardown,
  };
}
