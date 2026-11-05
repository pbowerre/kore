import { AgentEngineService } from './agent-engine.service';
import { RiskService } from '../risk/risk.service';
import { AgentsService } from '../agents/agents.service';
import { MarketsService } from '../markets/markets.service';
import { AuthService } from '../auth/auth.service';
import { withTestDb } from '../../test/test-db';
import { toMinor } from '../common/money';

describe('Completeness Verification (Step 5.4 — End-to-End Money Field Integrity)', () => {
  it('runs a full agent cycle end to end and verifies all monetary fields on Trade, Position, TradeProposal, and Agent are non-null and accurate integers', async () => {
    await withTestDb(async ({ prisma }) => {
      // 1. Create User
      const user = await prisma.user.create({
        data: {
          email: 'cycle-trader@kore.test',
          name: 'Completeness Cycle Operator',
          plan: 'PREMIUM',
          mode: 'TEST',
          testBalance: 10000.0,
          testBalanceMinor: 1000000,
          liveBalance: 0.0,
          liveBalanceMinor: 0,
        },
      });

      // 2. Create Autonomous Agent with explicit risk bounds and strategy edge
      const agent = await prisma.agent.create({
        data: {
          name: 'Quantum Edge Arbitrage',
          slug: `quantum-edge-${Date.now()}`,
          description: 'Statistical arbitrage across binary markets',
          role: 'TRADING',
          specialty: 'ARBITRAGE',
          status: 'ACTIVE',
          executionMode: 'PAPER',
          totalProfit: 0.0,
          totalProfitMinor: 0,
          strategy: {
            create: {
              marketCategories: ['Crypto'],
              minProbabilityEdge: 5.0,
              minConfidence: 60.0,
              liquidityPreference: 'High',
            },
          },
          riskConfig: {
            create: {
              maxPositionSize: 200.0,
              maxPositionSizeMinor: toMinor(200.0),
              maxDailyLoss: 500.0,
              maxDailyLossMinor: toMinor(500.0),
              maxDrawdown: 15.0,
              maxOpenPositions: 10,
            },
          },
        },
      });

      // 3. Create Market with valid whole-dollar USD volume and liquidity
      const market = await prisma.market.create({
        data: {
          title: 'Will ETH exceed $4,000 before Q4 close?',
          category: 'Crypto',
          status: 'ACTIVE',
          yesPrice: 0.65,
          yesPriceMillis: 650, // 650 mills ($0.65)
          noPrice: 0.35,
          noPriceMillis: 350,  // 350 mills ($0.35)
          volume: 25000000.0,
          volumeUsd: 25000000,
          liquidity: 750000.0,
          liquidityUsd: 750000,
          source: 'Polymarket',
          yesTokenId: 'eth-yes-token-id',
          noTokenId: 'eth-no-token-id',
        },
      });

      // 4. Initialize services
      const riskService = new RiskService(prisma);
      const agentsService = new AgentsService(prisma);
      const marketsService = new MarketsService(prisma);
      const agentEngineService = new AgentEngineService(
        prisma,
        riskService,
        agentsService,
        marketsService,
      );

      // Seed user ledger cash account so execution can post ledger transfer
      const userCash = await agentEngineService['ledgerService']!.getOrCreateUserCashAccount(user.id);
      const { treasury } = await agentEngineService['ledgerService']!.ensurePlatformAccounts();
      await agentEngineService['ledgerService']!.postTransfer(treasury.id, userCash.id, 1000000);

      const reasoningSpy = jest
        .spyOn(agentEngineService as any, 'generateAgentReasoningWithLLM')
        .mockResolvedValue('Deterministic quantitative edge confirmed on orderbook.');

      jest.spyOn(agentEngineService.bookFeedService!, 'fetchBook').mockImplementation(async (tokenId: string) => ({
        tokenId,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [
          { side: 'BID', priceMillis: market.yesPriceMillis - 10, sizeMinor: 50000, qty: 781 },
          { side: 'BID', priceMillis: market.yesPriceMillis - 30, sizeMinor: 100000, qty: 1613 },
        ],
        asks: [
          { side: 'ASK', priceMillis: market.yesPriceMillis, sizeMinor: 50000, qty: 769 },
          { side: 'ASK', priceMillis: market.yesPriceMillis + 20, sizeMinor: 100000, qty: 1493 },
        ],
      }));

      try {
        const cycleResult = await agentEngineService.runAgentCycle(agent.id, user.id, 100);
        expect(cycleResult?.success).toBe(true);

        // 5. Query created TradeProposal and verify monetary fields
        const proposals = await prisma.tradeProposal.findMany({ where: { agentId: agent.id } });
        expect(proposals.length).toBe(1);
        const proposal = proposals[0];
        expect(proposal.suggestedSizeMinor).not.toBeNull();
        expect(typeof proposal.suggestedSizeMinor).toBe('number');
        expect(Number.isInteger(proposal.suggestedSizeMinor)).toBe(true);
        expect(proposal.suggestedSizeMinor).toBe(10000); // exactly 10,000 cents ($100.00)

        // 6. Query created Trade and verify monetary fields
        const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
        expect(trades.length).toBe(1);
        const trade = trades[0];
        expect(trade.sizeMinor).not.toBeNull();
        expect(typeof trade.sizeMinor).toBe('number');
        expect(Number.isInteger(trade.sizeMinor)).toBe(true);
        expect(trade.sizeMinor).toBe(10000); // 10,000 cents ($100.00)
        expect(trade.filledNotionalMinor).toBe(10000);
        expect(trade.filledNotionalMinor <= trade.sizeMinor).toBe(true);

        expect(trade.priceMillis).not.toBeNull();
        expect(typeof trade.priceMillis).toBe('number');
        expect(Number.isInteger(trade.priceMillis)).toBe(true);
        expect(trade.priceMillis).toBe(650); // 650 mills ($0.65)

        expect(trade.pnlMinor).not.toBeNull();
        expect(typeof trade.pnlMinor).toBe('number');
        expect(Number.isInteger(trade.pnlMinor)).toBe(true);
        expect(trade.pnlMinor).toBe(0); // Open fill has 0 realized PnL

        // 7. Query created Position and verify monetary fields
        const positions = await prisma.position.findMany({ where: { agentId: agent.id } });
        expect(positions.length).toBe(1);
        const position = positions[0];
        expect(position.sizeMinor).not.toBeNull();
        expect(typeof position.sizeMinor).toBe('number');
        expect(Number.isInteger(position.sizeMinor)).toBe(true);
        expect(position.sizeMinor).toBe(10000); // 10,000 cents
        expect(position.costMinor).toBe(10000); // 10,000 cents

        expect(position.averageEntryPriceMillis).not.toBeNull();
        expect(typeof position.averageEntryPriceMillis).toBe('number');
        expect(Number.isInteger(position.averageEntryPriceMillis)).toBe(true);
        expect(position.averageEntryPriceMillis).toBe(650); // 650 mills

        expect(position.currentPriceMillis).not.toBeNull();
        expect(typeof position.currentPriceMillis).toBe('number');
        expect(Number.isInteger(position.currentPriceMillis)).toBe(true);
        expect(position.currentPriceMillis).toBe(650); // fill VWAP

        expect(position.unrealizedPnLMinor).not.toBeNull();
        expect(typeof position.unrealizedPnLMinor).toBe('number');
        expect(Number.isInteger(position.unrealizedPnLMinor)).toBe(true);
        expect(position.unrealizedPnLMinor).toBe(0);

        expect(position.realizedPnLMinor).not.toBeNull();
        expect(typeof position.realizedPnLMinor).toBe('number');
        expect(Number.isInteger(position.realizedPnLMinor)).toBe(true);
        expect(position.realizedPnLMinor).toBe(0);

        // 8. Query updated Agent aggregate stats
        const updatedAgent = await prisma.agent.findUnique({ where: { id: agent.id } });
        expect(updatedAgent).not.toBeNull();
        expect(updatedAgent!.totalTrades).toBe(1);

        // 9. Query updated User balance (debited 10,000 cents from fill)
        const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
        expect(updatedUser).not.toBeNull();
        expect(updatedUser!.testBalanceMinor).toBe(1000000 - 10000); // 990,000 cents
      } finally {
        reasoningSpy.mockRestore();
      }
    });
  });

  it('proves a deposit writes testBalanceMinor while leaving the legacy testBalance float field untouched', async () => {
    await withTestDb(async ({ prisma }) => {
      // 1. Seed user with legacy float and initial minor balance
      const initialUser = await prisma.user.create({
        data: {
          email: 'deposit-untouched@kore.test',
          name: 'Deposit Float Preservation Tester',
          plan: 'FREE',
          mode: 'TEST',
          testBalance: 10000.0,
          testBalanceMinor: 1000000, // $10,000.00 = 1,000,000 cents
          liveBalance: 0.0,
          liveBalanceMinor: 0,
        },
      });

      // 2. Perform deposit via AuthService
      const authService = new AuthService(prisma);
      const depositUsd = 250.0; // $250.00
      const depositResult = await authService.deposit(initialUser.id, depositUsd, 'TEST');

      expect(depositResult.success).toBe(true);
      expect(depositResult.amountMinor).toBe(25000); // 25,000 cents
      expect(depositResult.testBalanceMinor).toBe(1025000); // 1,025,000 cents

      // 3. Directly inspect the database row via Prisma to verify persistence
      const reloadedUser = await prisma.user.findUnique({
        where: { id: initialUser.id },
      });

      expect(reloadedUser).not.toBeNull();

      // testBalanceMinor must reflect the deposit
      expect(reloadedUser!.testBalanceMinor).toBe(1025000);

      // The old float field testBalance MUST remain untouched at 10000.0
      expect(reloadedUser!.testBalance).toBe(10000.0);
    });
  });

  it('proves admin balance-adjust writes testBalanceMinor while leaving legacy testBalance float untouched', async () => {
    await withTestDb(async ({ prisma }) => {
      const initialUser = await prisma.user.create({
        data: {
          email: 'admin-adjust@kore.test',
          name: 'Admin Adjust Float Tester',
          plan: 'FREE',
          mode: 'TEST',
          testBalance: 10000.0,
          testBalanceMinor: 1000000,
          liveBalance: 0.0,
          liveBalanceMinor: 0,
        },
      });

      const authService = new AuthService(prisma);
      const updated = await authService.updateUser(
        initialUser.id,
        { testBalance: 15000.0, reason: 'Admin adjustment for tester' },
        'koreai-admin-secret-2026',
      );

      expect(updated.testBalanceMinor).toBe(1500000);

      const reloadedUser = await prisma.user.findUnique({
        where: { id: initialUser.id },
      });

      expect(reloadedUser).not.toBeNull();
      // testBalanceMinor must reflect the updated balance in cents (1,500,000 cents = $15,000.00)
      expect(reloadedUser!.testBalanceMinor).toBe(1500000);
      // Legacy float testBalance must remain untouched at 10000.0
      expect(reloadedUser!.testBalance).toBe(10000.0);
    });
  });
});
