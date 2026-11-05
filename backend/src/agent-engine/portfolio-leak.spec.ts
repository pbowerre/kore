import { AgentEngineService } from './agent-engine.service';
import { withTestDb } from '../../test/test-db';
import { PrismaService } from '../prisma/prisma.service';
import { toMinor, toMillis } from '../common/money';

describe('Portfolio Isolation / Scope Leak (Step 1.2 — In-Memory Test Harness)', () => {
  // Helper to seed standard multi-tenant test data into the isolated in-memory DB
  async function seedMultiTenantFixture(prisma: PrismaService) {
    // 1. Create User A and User B
    const userA = await prisma.user.create({
      data: {
        email: 'user-a@kore.test',
        name: 'User A',
        plan: 'FREE',
        mode: 'TEST',
        testBalanceMinor: 1000000,
        liveBalanceMinor: 0,
      },
    });

    const userB = await prisma.user.create({
      data: {
        email: 'user-b@kore.test',
        name: 'User B',
        plan: 'FREE',
        mode: 'TEST',
        testBalanceMinor: 1000000,
        liveBalanceMinor: 0,
      },
    });

    // 2. Create Agent
    const agent = await prisma.agent.create({
      data: {
        name: 'Test Arbitrage Agent',
        slug: `test-agent-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        description: 'Test agent for portfolio isolation',
        role: 'TRADING',
        specialty: 'ARBITRAGE',
        status: 'ACTIVE',
        executionMode: 'PAPER',
      },
    });

    // 3. Create Market
    const market = await prisma.market.create({
      data: {
        title: 'Will BTC reach $100k by year end?',
        category: 'Crypto',
        status: 'ACTIVE',
        yesPriceMillis: toMillis(0.72),
        noPriceMillis: toMillis(0.28),
        volumeUsd: 15000000,
        liquidityUsd: 500000,
        source: 'Polymarket',
      },
    });

    // 4. Create Positions: 2 for User A, 1 for User B
    const posA1 = await prisma.position.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: userA.id,
        outcome: 'YES',
        sizeMinor: toMinor(100),
        averageEntryPriceMillis: toMillis(0.70),
        currentPriceMillis: toMillis(0.72),
        unrealizedPnLMinor: toMinor(20),
        realizedPnLMinor: 0,
        status: 'OPEN',
      },
    });

    const posA2 = await prisma.position.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: userA.id,
        outcome: 'NO',
        sizeMinor: toMinor(50),
        averageEntryPriceMillis: toMillis(0.25),
        currentPriceMillis: toMillis(0.28),
        unrealizedPnLMinor: toMinor(6),
        realizedPnLMinor: 0,
        status: 'OPEN',
      },
    });

    const posB1 = await prisma.position.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: userB.id,
        outcome: 'YES',
        sizeMinor: toMinor(200),
        averageEntryPriceMillis: toMillis(0.65),
        currentPriceMillis: toMillis(0.72),
        unrealizedPnLMinor: toMinor(70),
        realizedPnLMinor: 0,
        status: 'OPEN',
      },
    });

    // 5. Create Trades: 1 for User A, 1 for User B
    const tradeA1 = await prisma.trade.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: userA.id,
        action: 'BUY_YES',
        sizeMinor: toMinor(100),
        priceMillis: toMillis(0.70),
        pnlMinor: toMinor(20),
        status: 'EXECUTED',
        executionMode: 'PAPER',
      },
    });

    const tradeB1 = await prisma.trade.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: userB.id,
        action: 'BUY_YES',
        sizeMinor: toMinor(200),
        priceMillis: toMillis(0.65),
        pnlMinor: toMinor(70),
        status: 'EXECUTED',
        executionMode: 'PAPER',
      },
    });

    return { userA, userB, agent, market, posA1, posA2, posB1, tradeA1, tradeB1 };
  }

  it("proves user A's request returns zero of user B's positions under in-memory isolation", async () => {
    await withTestDb(async ({ prisma }) => {
      const { userA, userB, posA1, posA2 } = await seedMultiTenantFixture(prisma);
      const service = new AgentEngineService(prisma, {} as any, {} as any, {} as any);

      const resultA = await service.getPositions(userA.id);

      // Verify user A receives only user A's positions
      expect(resultA).toHaveLength(2);
      const returnedIds = resultA.map((p) => p.id);
      expect(returnedIds).toContain(posA1.id);
      expect(returnedIds).toContain(posA2.id);

      // Assert zero user B rows are present in user A's result
      const userBLeaked = resultA.filter((p) => p.userId === userB.id);
      expect(userBLeaked).toHaveLength(0);
    });
  });

  it('returns empty array when unauthenticated/no userId is provided (positions)', async () => {
    await withTestDb(async ({ prisma }) => {
      await seedMultiTenantFixture(prisma);
      const service = new AgentEngineService(prisma, {} as any, {} as any, {} as any);

      const result = await service.getPositions();
      expect(result).toEqual([]);
    });
  });

  it("proves user A's request returns zero of user B's trades under in-memory isolation", async () => {
    await withTestDb(async ({ prisma }) => {
      const { userA, userB, tradeA1 } = await seedMultiTenantFixture(prisma);
      const service = new AgentEngineService(prisma, {} as any, {} as any, {} as any);

      const resultA = await service.getTrades(userA.id);

      // Verify user A receives only user A's trades
      expect(resultA).toHaveLength(1);
      expect(resultA[0].id).toBe(tradeA1.id);

      // Assert zero user B rows are present in user A's result
      const userBLeaked = resultA.filter((t) => t.userId === userB.id);
      expect(userBLeaked).toHaveLength(0);
    });
  });

  it('returns empty array when unauthenticated/no userId is provided (trades)', async () => {
    await withTestDb(async ({ prisma }) => {
      await seedMultiTenantFixture(prisma);
      const service = new AgentEngineService(prisma, {} as any, {} as any, {} as any);

      const result = await service.getTrades();
      expect(result).toEqual([]);
    });
  });

  it("counter-proof: proves that removing the userId filter leaks user B's records into the response", async () => {
    await withTestDb(async ({ prisma }) => {
      const { userA, userB } = await seedMultiTenantFixture(prisma);

      // Demonstrate what the codebase did before step 1.0 (unfiltered query)
      const unfilteredPositions = await prisma.position.findMany({
        where: { status: 'OPEN' },
      });

      // In an unfiltered query, all users' positions are returned
      expect(unfilteredPositions).toHaveLength(3);

      // Proves that without the userId filter, User B's rows actively leak
      const leakedUserBPositions = unfilteredPositions.filter((p) => p.userId === userB.id);
      expect(leakedUserBPositions).toHaveLength(1);

      // Same check for trades
      const unfilteredTrades = await prisma.trade.findMany({});
      expect(unfilteredTrades).toHaveLength(2);
      const leakedUserBTrades = unfilteredTrades.filter((t) => t.userId === userB.id);
      expect(leakedUserBTrades).toHaveLength(1);
    });
  });
});
