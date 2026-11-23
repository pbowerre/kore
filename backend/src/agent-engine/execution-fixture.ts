import { AgentEngineService } from './agent-engine.service';
import { RiskService } from '../risk/risk.service';
import { AgentsService } from '../agents/agents.service';
import { MarketsService } from '../markets/markets.service';
import { QuantService } from '../trading/quant.service';
import { LedgerService } from '../ledger/ledger.service';
import { toMinor } from '../common/money';

export async function setupExecutionFixture(prisma: any) {
  const user = await prisma.user.create({
    data: {
      email: `rewire-user-${Date.now()}-${Math.random().toString(36).substring(2, 7)}@kore.test`,
      name: 'Rewiring Operator',
      plan: 'PREMIUM',
      mode: 'TEST',
      testBalance: 10000.0,
      testBalanceMinor: 1000000, // 10,000.00 USD
      liveBalance: 0.0,
      liveBalanceMinor: 0, // Mode is TEST; ledger cash tracks testBalanceMinor. liveBalanceMinor is 0 for unbonded test accounts.
    },
  });

  const agent = await prisma.agent.create({
    data: {
      name: 'Alpha Quant Execution Agent',
      slug: `alpha-quant-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      description: 'Deterministic execution agent for binary prediction books',
      role: 'TRADING',
      specialty: 'ARBITRAGE',
      status: 'ACTIVE',
      executionMode: 'PAPER',
      strategy: {
        create: {
          marketCategories: ['Crypto'],
          minProbabilityEdge: 10.0, // 10%
          minConfidence: 70.0,      // 70%
          liquidityPreference: 'High',
        },
      },
      riskConfig: {
        create: {
          maxPositionSize: 100.0,
          maxPositionSizeMinor: toMinor(100.0), // 10,000 cents
          maxDailyLoss: 500.0,
          maxDailyLossMinor: toMinor(500.0),
          maxDrawdown: 10.0,
          maxOpenPositions: 3,
        },
      },
    },
  });

  const market = await prisma.market.create({
    data: {
      title: 'Will BTC exceed $100,000 by year end?',
      category: 'Crypto',
      status: 'ACTIVE',
      yesPrice: 0.65,
      yesPriceMillis: 650, // 650 mills ($0.65)
      noPrice: 0.35,
      noPriceMillis: 350,  // 350 mills ($0.35)
      volume: 1000000.0,
      volumeUsd: 1000000,
      liquidity: 500000.0,
      liquidityUsd: 500000,
      source: 'Polymarket',
      yesTokenId: 'fixture-yes-token-id',
      noTokenId: 'fixture-no-token-id',
    },
  });

  const riskService = new RiskService(prisma);
  const agentsService = new AgentsService(prisma);
  const marketsService = new MarketsService(prisma);
  const quantService = new QuantService();
  const ledgerService = new LedgerService(prisma);
  await ledgerService.onModuleInit();

  const service = new AgentEngineService(
    prisma,
    riskService,
    agentsService,
    marketsService,
    quantService,
    ledgerService,
  );

  // Fund user in ledger
  const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
  const { treasury } = await ledgerService.ensurePlatformAccounts();
  await ledgerService.postTransfer(treasury.id, userCash.id, 1000000);

  // Default in-memory feed for fixture market so tests do not make unmocked external HTTP calls
  if (service.bookFeedService) {
    jest.spyOn(service.bookFeedService, 'fetchBook').mockImplementation(async (tokenId: string) => ({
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
  }

  return { user, agent, market, service, ledgerService, prisma };
}
