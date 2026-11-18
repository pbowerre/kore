import { PrismaClient } from '../../backend/node_modules/@prisma/client/index.js';
import * as argon2 from 'argon2';
import Redis from 'ioredis';

export const USER_A_CREDENTIALS = {
  name: 'User Alpha E2E',
  email: 'user-a-phase-g2@kore.test',
  password: 'Password123!@#Test',
  plan: 'PREMIUM_PLUS',
  walletAddress: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
};

export const USER_B_CREDENTIALS = {
  name: 'User Beta E2E',
  email: 'user-b-phase-g2@kore.test',
  password: 'Password456!@#Test',
  plan: 'FREE',
};

export interface SeededEntities {
  userA: any;
  userB: any;
  market: any;
  agentA: any;
}

export async function hashTestPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19 * 1024,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function seedSuite(prisma: PrismaClient, redis: Redis): Promise<SeededEntities> {
  // Clean before seeding to guarantee deterministic starting state
  await teardownSuite(prisma, redis);

  const passwordHashA = await hashTestPassword(USER_A_CREDENTIALS.password);
  const passwordHashB = await hashTestPassword(USER_B_CREDENTIALS.password);

  // 1. Create User A
  const userA = await prisma.user.create({
    data: {
      name: USER_A_CREDENTIALS.name,
      email: USER_A_CREDENTIALS.email,
      password: passwordHashA,
      passwordAlgo: 'argon2id',
      plan: USER_A_CREDENTIALS.plan,
      mode: 'TEST',
      testBalance: 10000.0,
      testBalanceMinor: 1000000,
      liveBalance: 0.0,
      liveBalanceMinor: 0,
      wallets: {
        create: {
          address: USER_A_CREDENTIALS.walletAddress,
          balanceMinor: 1000000,
        },
      },
    },
    include: { wallets: true },
  });

  // 2. Create User B
  const userB = await prisma.user.create({
    data: {
      name: USER_B_CREDENTIALS.name,
      email: USER_B_CREDENTIALS.email,
      password: passwordHashB,
      passwordAlgo: 'argon2id',
      plan: USER_B_CREDENTIALS.plan,
      mode: 'TEST',
      testBalance: 10000.0,
      testBalanceMinor: 1000000,
      liveBalance: 0.0,
      liveBalanceMinor: 0,
    },
  });

  // 3. Ensure platform ledger accounts & fund User A's cash account
  const treasury = await prisma.ledgerAccount.upsert({
    where: {
      ownerType_ownerId_currency: {
        ownerType: 'PLATFORM',
        ownerId: 'treasury',
        currency: 'USD',
      },
    },
    update: {},
    create: {
      ownerType: 'PLATFORM',
      ownerId: 'treasury',
      currency: 'USD',
      kind: 'ASSET',
    },
  });

  const userCash = await prisma.ledgerAccount.upsert({
    where: {
      ownerType_ownerId_currency: {
        ownerType: 'USER',
        ownerId: userA.id,
        currency: 'USD',
      },
    },
    update: {},
    create: {
      ownerType: 'USER',
      ownerId: userA.id,
      currency: 'USD',
      kind: 'LIABILITY',
    },
  });

  await prisma.ledgerTransaction.create({
    data: {
      idempotencyKey: `seed-user-cash-${userA.id}-${Date.now()}`,
      currency: 'USD',
      refType: 'DEPOSIT',
      refId: userA.id,
      entries: {
        create: [
          {
            accountId: treasury.id,
            direction: 'DEBIT',
            amountMinor: 1000000,
          },
          {
            accountId: userCash.id,
            direction: 'CREDIT',
            amountMinor: 1000000,
          },
        ],
      },
    },
  });

  // 4. Seed active Market with price history snapshots
  const market = await prisma.market.create({
    data: {
      title: 'Will BTC exceed $100,000 before year end?',
      category: 'Crypto',
      status: 'ACTIVE',
      yesPrice: 0.65,
      yesPriceMillis: 650,
      noPrice: 0.35,
      noPriceMillis: 350,
      volume: 5000000.0,
      volumeUsd: 5000000,
      liquidity: 1000000.0,
      liquidityUsd: 1000000,
      source: 'Polymarket',
      yesTokenId: 'btc-100k-yes-token',
      noTokenId: 'btc-100k-no-token',
      snapshots: {
        create: [
          {
            yesPrice: 0.60,
            yesPriceMillis: 600,
            noPrice: 0.40,
            noPriceMillis: 400,
            volumeUsd: 4000000,
            liquidityUsd: 900000,
            timestamp: new Date(Date.now() - 3600000),
          },
          {
            yesPrice: 0.65,
            yesPriceMillis: 650,
            noPrice: 0.35,
            noPriceMillis: 350,
            volumeUsd: 5000000,
            liquidityUsd: 1000000,
            timestamp: new Date(),
          },
        ],
      },
    },
  });

  // Deactivate any legacy unconfigured markets so the cycle evaluates our seeded test market
  await prisma.market.updateMany({
    where: { id: { not: market.id } },
    data: { status: 'INACTIVE' },
  });

  // Seed Redis book cache so orderbook fetches succeed with fresh liquid levels
  await seedBookCache(redis);

  // 5. Seed User A's Agent
  const agentA = await prisma.agent.create({
    data: {
      name: 'Alpha Quant Strategy',
      slug: `alpha-quant-${Date.now()}`,
      description: 'Autonomous arbitrage and momentum strategy for prediction markets.',
      ownerId: userA.id,
      role: 'TRADING',
      specialty: 'ARBITRAGE',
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
          maxPositionSize: 100.0,
          maxPositionSizeMinor: 10000,
          maxDailyLoss: 500.0,
          maxDailyLossMinor: 50000,
          maxDrawdown: 15.0,
          maxOpenPositions: 5,
        },
      },
    },
  });

  // Seed baseline position for agentA with balanced Trade + LedgerTransaction so global invariants hold
  const seedPos = await prisma.position.create({
    data: {
      agentId: agentA.id,
      marketId: market.id,
      userId: userA.id,
      outcome: 'YES',
      qtyMilli: 100000,
      costMinor: 6500,
      sizeMinor: 6500,
      averageEntryPriceMillis: 650,
      currentPriceMillis: 650,
      unrealizedPnLMinor: 0,
      realizedPnLMinor: 0,
      status: 'OPEN',
    },
  });

  const seedFillId = `seed-baseline-${agentA.id}-${Date.now()}`;
  const seedTrade = await prisma.trade.create({
    data: {
      agentId: agentA.id,
      marketId: market.id,
      userId: userA.id,
      positionId: seedPos.id,
      fillId: seedFillId,
      action: 'BUY_YES',
      size: 65.0,
      sizeMinor: 6500,
      filledNotionalMinor: 6500,
      price: 0.65,
      priceMillis: 650,
      pnl: 0,
      pnlMinor: 0,
      filledQtyMilli: 100000,
      fillVwapMillis: 650,
      feeMinor: 0,
      slippageMinor: 0,
      partial: false,
      status: 'EXECUTED',
      executionMode: 'PAPER',
    },
  });

  const agentCash = await prisma.ledgerAccount.upsert({
    where: {
      ownerType_ownerId_currency: {
        ownerType: 'AGENT',
        ownerId: agentA.id,
        currency: 'USD',
      },
    },
    update: {},
    create: {
      ownerType: 'AGENT',
      ownerId: agentA.id,
      currency: 'USD',
      kind: 'LIABILITY',
    },
  });

  await prisma.ledgerTransaction.create({
    data: {
      idempotencyKey: `fill:${seedFillId}`,
      currency: 'USD',
      refType: 'TRADE_FILL',
      refId: seedTrade.id,
      entries: {
        create: [
          { accountId: userCash.id, direction: 'DEBIT', amountMinor: 6500 },
          { accountId: agentCash.id, direction: 'CREDIT', amountMinor: 6500 },
        ],
      },
    },
  });

  await prisma.user.update({
    where: { id: userA.id },
    data: { testBalanceMinor: { decrement: 6500 } },
  });

  // Ensure no ACTIVE agents (including platform agents) exist so CycleQueueService does not consume tokens during E2E
  await prisma.agent.updateMany({
    where: { status: 'ACTIVE' },
    data: { status: 'PAPER_TRADING' },
  });

  return { userA, userB, market, agentA };
}

export async function seedBookCache(redis: Redis): Promise<void> {
  const mappedBookYes = {
    tokenId: 'btc-100k-yes-token',
    bids: [{ side: 'BID', priceMillis: 640, qty: 500, sizeMinor: 32000 }],
    asks: [{ side: 'ASK', priceMillis: 660, qty: 500, sizeMinor: 33000 }],
    capturedAt: new Date().toISOString(),
    timestamp: Date.now(),
  };
  await redis.set('book:btc-100k-yes-token', JSON.stringify(mappedBookYes), 'EX', 3600);

  const mappedBookNo = {
    tokenId: 'btc-100k-no-token',
    bids: [{ side: 'BID', priceMillis: 340, qty: 500, sizeMinor: 17000 }],
    asks: [{ side: 'ASK', priceMillis: 360, qty: 500, sizeMinor: 18000 }],
    capturedAt: new Date().toISOString(),
    timestamp: Date.now(),
  };
  await redis.set('book:btc-100k-no-token', JSON.stringify(mappedBookNo), 'EX', 3600);
}

export async function teardownSuite(prisma: PrismaClient, redis: Redis): Promise<void> {
  const testEmails = [USER_A_CREDENTIALS.email, USER_B_CREDENTIALS.email, 'e2e-signup-user@kore.test'];

  const testUsers = await prisma.user.findMany({
    where: { email: { in: testEmails } },
    select: { id: true },
  });
  const userIds = testUsers.map((u) => u.id);

  if (userIds.length > 0) {
    const agents = await prisma.agent.findMany({
      where: { ownerId: { in: userIds } },
      select: { id: true },
    });
    const agentIds = agents.map((a) => a.id);

    // FK-safe deletion order:
    // 1. Reasoning events, proposals, positions, trades
    if (agentIds.length > 0) {
      await prisma.reasoningEvent.deleteMany({ where: { agentId: { in: agentIds } } });
      await prisma.tradeProposal.deleteMany({ where: { agentId: { in: agentIds } } });
      await prisma.position.deleteMany({ where: { agentId: { in: agentIds } } });
      await prisma.trade.deleteMany({ where: { agentId: { in: agentIds } } });
      await prisma.agentStrategy.deleteMany({ where: { agentId: { in: agentIds } } });
      await prisma.agentRiskConfig.deleteMany({ where: { agentId: { in: agentIds } } });
      await prisma.reasoningEvent.deleteMany({ where: { agentId: { in: agentIds } } });
      await prisma.tradeProposal.deleteMany({ where: { agentId: { in: agentIds } } });
      try {
        await prisma.agent.deleteMany({ where: { id: { in: agentIds } } });
      } catch {
        await prisma.reasoningEvent.deleteMany({ where: { agentId: { in: agentIds } } });
        await prisma.agent.deleteMany({ where: { id: { in: agentIds } } });
      }
    }

    // 2. Positions/trades tied directly to userId
    await prisma.position.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.trade.deleteMany({ where: { userId: { in: userIds } } });

    // 3. User & Agent Ledger Transactions, Entries, and Accounts (delete full txs to preserve double-entry balance)
    const ownerIds = [...userIds, ...agentIds];
    const accounts = await prisma.ledgerAccount.findMany({
      where: { ownerId: { in: ownerIds } },
      select: { id: true },
    });
    const accountIds = accounts.map((a) => a.id);
    if (accountIds.length > 0) {
      const affectedEntries = await prisma.ledgerEntry.findMany({
        where: { accountId: { in: accountIds } },
        select: { transactionId: true },
      });
      const txIds = Array.from(new Set(affectedEntries.map((e) => e.transactionId)));
      if (txIds.length > 0) {
        await prisma.ledgerEntry.deleteMany({ where: { transactionId: { in: txIds } } });
        await prisma.ledgerTransaction.deleteMany({ where: { id: { in: txIds } } });
      }
      await prisma.ledgerAccount.deleteMany({ where: { id: { in: accountIds } } });
    }

    // 4. Refresh tokens, wallets, subscriptions, payments
    await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.wallet.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.payment.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.creditBalance.deleteMany({ where: { userId: { in: userIds } } });

    // 5. Delete users
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }

  // Delete test markets and all dependent records FK-safely
  const testMarkets = await prisma.market.findMany({
    where: { title: 'Will BTC exceed $100,000 before year end?' },
    select: { id: true },
  });
  const testMarketIds = testMarkets.map((m) => m.id);

  if (testMarketIds.length > 0) {
    await prisma.tradeProposal.deleteMany({
      where: { marketId: { in: testMarketIds } },
    });
    await prisma.trade.deleteMany({
      where: { marketId: { in: testMarketIds } },
    });
    await prisma.position.deleteMany({
      where: { marketId: { in: testMarketIds } },
    });
    await prisma.marketSnapshot.deleteMany({
      where: { marketId: { in: testMarketIds } },
    });
    await prisma.market.deleteMany({
      where: { id: { in: testMarketIds } },
    });
  }

  // Drop Redis keys touched by run
  const keys = await redis.keys('tokens:*');
  const cycleKeys = await redis.keys('idempotency:cycle:*');
  const allKeys = [...keys, ...cycleKeys];
  if (allKeys.length > 0) {
    await redis.del(...allKeys);
  }
}
