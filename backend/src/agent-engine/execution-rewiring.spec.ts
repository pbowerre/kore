import { withTestDb } from '../../test/test-db';
import { AgentEngineService } from './agent-engine.service';
import { RiskService } from '../risk/risk.service';
import { AgentsService } from '../agents/agents.service';
import { MarketsService } from '../markets/markets.service';
import { QuantService } from '../trading/quant.service';
import { LedgerService } from '../ledger/ledger.service';
import { toMinor } from '../common/money';

describe('Phase 1.6 — Execution Rewiring, Invariants & Persistence', () => {
  async function setupFixture(prisma: any) {
    const user = await prisma.user.create({
      data: {
        email: `rewire-user-${Date.now()}@kore.test`,
        name: 'Rewiring Operator',
        plan: 'PREMIUM',
        mode: 'TEST',
        testBalance: 10000.0,
        testBalanceMinor: 1000000, // 10,000.00 USD
        liveBalance: 0.0,
        liveBalanceMinor: 0,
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
        yesPriceMinor: 65, // 65 cents
        noPrice: 0.35,
        noPriceMinor: 35,  // 35 cents
        volume: 1000000.0,
        volumeUsd: 1000000,
        liquidity: 500000.0,
        liquidityUsd: 500000,
        source: 'Polymarket',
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

    return { user, agent, market, service, ledgerService, prisma };
  }

  describe('1.5a, 1.6 & 1.6a Execution Path, Cost Minor & Size Splitting', () => {
    it('executes fill, posts cash from filledNotionalMinor, and records costMinor from the same value (assert costMinor === filledNotionalMinor <= sizeMinor)', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service, ledgerService } = await setupFixture(prisma);

        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Deterministic edge rationale');

        const result = await service.runAgentCycle(agent.id, user.id, 100);
        expect(result?.success).toBe(true);

        const position = await prisma.position.findFirst({
          where: { agentId: agent.id, marketId: market.id, status: 'OPEN' },
        });
        expect(position).not.toBeNull();

        const trade = await prisma.trade.findFirst({
          where: { agentId: agent.id, marketId: market.id },
        });
        expect(trade).not.toBeNull();

        // Execution will post cash from filledNotionalMinor and record costMinor from the same value
        // Assert they are equal
        expect(position!.costMinor).toBe(trade!.filledNotionalMinor);
        expect(position!.costMinor).toBe(10000); // 10,000 cents ($100.00)
        expect(trade!.filledNotionalMinor).toBe(10000);
        expect(trade!.sizeMinor).toBe(10000); // requested sizeMinor
        expect(trade!.filledNotionalMinor <= trade!.sizeMinor).toBe(true);

        // Assert averageEntryPriceMinor is derived: costMinor / qtyMilli
        const derivedAvgCost = Math.round((position!.costMinor * 1000) / position!.qtyMilli);
        expect(position!.averageEntryPriceMinor).toBe(derivedAvgCost);
        expect(position!.averageEntryPriceMinor).toBe(65);

        // Assert ledger balance reflects the posted filledNotionalMinor
        const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
        const userBal = await ledgerService.balanceOf(userCash.id);
        expect(userBal).toBe(1000000 - 10000); // 990,000 cents
      });
    });

    it('splits Trade.sizeMinor (requested) from filledNotionalMinor (actual) and proves partial fill leaves sizeMinor unchanged', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);

        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Partial fill rationale');

        // Order book with limited ask depth of only 4,000 cents ($40.00)
        // Requested size is 10,000 cents ($100.00)
        const partialSnapshot = {
          marketId: market.id,
          capturedAt: new Date(),
          staleAfterMs: 60000,
          bids: [{ priceMinor: 64, sizeMinor: 50000 }],
          asks: [{ priceMinor: 65, sizeMinor: 4000 }], // only 4,000 cents available
        };

        const result = await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 85.0,
            suggestedSizeMinor: 10000, // Requested: 10,000 cents
            snapshotInput: partialSnapshot,
          },
        });
        expect(result?.success).toBe(true);

        const trade = await prisma.trade.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(trade).not.toBeNull();

        // Requested sizeMinor remains unchanged at 10,000 cents
        expect(trade!.sizeMinor).toBe(10000);
        // Actual filledNotionalMinor is the filled portion: 4,000 cents
        expect(trade!.filledNotionalMinor).toBe(4000);
        // Invariant: filledNotionalMinor <= sizeMinor
        expect(trade!.filledNotionalMinor <= trade!.sizeMinor).toBe(true);
        expect(trade!.partial).toBe(true);

        // Position cost basis matches filledNotionalMinor
        const position = await prisma.position.findFirst({
          where: { agentId: agent.id, marketId: market.id, status: 'OPEN' },
        });
        expect(position!.costMinor).toBe(4000);
        expect(position!.costMinor).toBe(trade!.filledNotionalMinor);
      });
    });
  });

  describe('Invariant 2 — Persist Rejections (All 8 Codes)', () => {
    it('persists rejection code 1: EDGE_BELOW_MIN with rule minProbabilityEdge', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Edge test');

        // Snapshot ask is 65 cents. If model probability is 0.67, edge is 2.0% (< minProbabilityEdge 10.0%)
        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.67,
            confidence: 85.0,
          },
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('EDGE_BELOW_MIN');
        expect(proposal!.failureRule).toBe('minProbabilityEdge');
      });
    });

    it('persists rejection code 2: CONFIDENCE_BELOW_MIN with rule minConfidence', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Confidence test');

        // Model probability 0.85 (edge = 20.0% > 10.0%), but confidence 55.0% (< minConfidence 70.0%)
        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 55.0,
          },
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('CONFIDENCE_BELOW_MIN');
        expect(proposal!.failureRule).toBe('minConfidence');
      });
    });

    it('persists rejection code 3: RISK_POSITION_LIMIT with rule maxPositionSizeMinor', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Position limit test');

        // Agent max position size is 10,000 cents ($100). Request 25,000 cents ($250).
        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 85.0,
            suggestedSizeMinor: 25000,
          },
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('RISK_POSITION_LIMIT');
        expect(proposal!.failureRule).toBe('maxPositionSizeMinor');
      });
    });

    it('persists rejection code 4: RISK_DRAWDOWN with rule maxDrawdown', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Drawdown test');

        // Agent maxDrawdown is 10.0%. Mock current drawdown at 15.0%.
        const agentsService = (service as any).agentsService;
        jest.spyOn(agentsService, 'findOne').mockResolvedValue({
          ...agent,
          riskConfig: {
            maxPositionSizeMinor: 10000,
            maxDailyLossMinor: 50000,
            maxDrawdown: 10.0,
            maxOpenPositions: 3,
          },
          currentDrawdownPct: 15.0,
        });

        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 85.0,
            suggestedSizeMinor: 5000,
          },
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('RISK_DRAWDOWN');
        expect(proposal!.failureRule).toBe('maxDrawdown');
      });
    });

    it('persists rejection code 5: RISK_OPEN_LIMIT with rule maxOpenPositions', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Open limit test');

        // Agent maxOpenPositions is 3. Pre-create 3 open positions.
        for (let i = 0; i < 3; i++) {
          await prisma.position.create({
            data: {
              agentId: agent.id,
              marketId: market.id,
              userId: user.id,
              outcome: 'YES',
              qtyMilli: 10000,
              costMinor: 650,
              sizeMinor: 650,
              averageEntryPriceMinor: 65,
              currentPriceMinor: 65,
              status: 'OPEN',
            },
          });
        }

        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 85.0,
            suggestedSizeMinor: 5000,
          },
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('RISK_OPEN_LIMIT');
        expect(proposal!.failureRule).toBe('maxOpenPositions');
      });
    });

    it('persists rejection code 6: INSUFFICIENT_BALANCE with rule insufficientCashBalance', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service, ledgerService } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Insufficient balance test');

        // Drain user's ledger cash account
        const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
        const userBal = await ledgerService.balanceOf(userCash.id);
        const { treasury } = await ledgerService.ensurePlatformAccounts();
        await ledgerService.postTransfer(userCash.id, treasury.id, userBal); // drain to 0

        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 85.0,
            suggestedSizeMinor: 5000,
          },
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('INSUFFICIENT_BALANCE');
        expect(proposal!.failureRule).toBe('insufficientCashBalance');
      });
    });

    it('persists rejection code 7: STALE_BOOK with rule staleAfterMs', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Stale book test');

        const now = Date.now();
        // Snapshot captured 120 seconds ago, staleAfterMs = 60000
        const staleSnapshot = {
          marketId: market.id,
          capturedAt: new Date(now - 120000),
          staleAfterMs: 60000,
          bids: [{ priceMinor: 64, sizeMinor: 50000 }],
          asks: [{ priceMinor: 65, sizeMinor: 50000 }],
        };

        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 85.0,
            suggestedSizeMinor: 5000,
            snapshotInput: staleSnapshot,
          },
          now,
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('STALE_BOOK');
        expect(proposal!.failureRule).toBe('staleAfterMs');
      });
    });

    it('persists rejection code 8: CROSSED_BOOK with rule crossedBookCheck', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service } = await setupFixture(prisma);
        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Crossed book test');

        // Crossed book: best bid (70 cents) > best ask (65 cents)
        const crossedSnapshot = {
          marketId: market.id,
          capturedAt: new Date(),
          staleAfterMs: 60000,
          bids: [{ priceMinor: 70, sizeMinor: 50000 }],
          asks: [{ priceMinor: 65, sizeMinor: 50000 }],
        };

        await service.runAgentCycle(agent.id, user.id, 100, {
          proposalOverride: {
            marketId: market.id,
            action: 'BUY_YES',
            estimatedProbability: 0.85,
            confidence: 85.0,
            suggestedSizeMinor: 5000,
            snapshotInput: crossedSnapshot,
          },
        });

        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id, marketId: market.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal!.status).toBe('REJECTED');
        expect(proposal!.failureCode).toBe('CROSSED_BOOK');
        expect(proposal!.failureRule).toBe('crossedBookCheck');
      });
    });
  });

  describe('Close Path: Exact Realized PnL (Higher Price & Lower Price, No Tolerance)', () => {
    it('open then close at a higher price yields exact positive realized PnL (+1500 cents); no tolerance', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service, ledgerService } = await setupFixture(prisma);

        // Pre-create an open position: 100 contracts bought at 65 cents (costMinor = 6500)
        const position = await prisma.position.create({
          data: {
            agentId: agent.id,
            marketId: market.id,
            userId: user.id,
            outcome: 'YES',
            qtyMilli: 100000, // 100 contracts
            costMinor: 6500,  // 6,500 cents ($65.00)
            sizeMinor: 6500,
            averageEntryPriceMinor: 65,
            currentPriceMinor: 65,
            status: 'OPEN',
          },
        });

        // Credit agent cash account with the 6,500 cents cost basis
        const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
        const { treasury } = await ledgerService.ensurePlatformAccounts();
        await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

        // Opposite book bid at 80 cents (higher price), available notional 10,000 cents
        const closeSnapshot = {
          marketId: market.id,
          capturedAt: new Date(),
          staleAfterMs: 60000,
          bids: [{ priceMinor: 80, sizeMinor: 10000 }], // 80 cents per contract
          asks: [{ priceMinor: 81, sizeMinor: 10000 }],
        };

        const closeResult = await service.closePosition(position.id, {
          snapshot: closeSnapshot,
          feeBps: 0,
        });

        expect(closeResult.success).toBe(true);
        expect(closeResult.proceedsMinor).toBe(8000);   // 100 contracts * 80 cents = 8,000 cents
        expect(closeResult.costBasisMinor).toBe(6500);  // 6,500 cents
        expect(closeResult.feeMinor).toBe(0);
        // Realized PnL = 8000 - 6500 - 0 = +1500 cents exact
        expect(closeResult.realizedPnLMinor).toBe(1500);

        // Position must be closed
        const reloaded = await prisma.position.findUnique({ where: { id: position.id } });
        expect(reloaded!.status).toBe('CLOSED');
        expect(reloaded!.realizedPnLMinor).toBe(1500);
        expect(reloaded!.costMinor).toBe(0);
        expect(reloaded!.qtyMilli).toBe(0);

        // Trade written
        const closeTrade = await prisma.trade.findFirst({
          where: { agentId: agent.id, marketId: market.id, action: 'SELL_YES' },
        });
        expect(closeTrade).not.toBeNull();
        expect(closeTrade!.pnlMinor).toBe(1500);
        expect(closeTrade!.sizeMinor).toBe(8000);

        // Agent total profit incremented
        const updatedAgent = await prisma.agent.findUnique({ where: { id: agent.id } });
        expect(updatedAgent!.totalProfitMinor).toBe(1500);

        // Invariant: treasuryBalance + pnlAccountBalance === totalClientLiability (PnL is debit-positive EXPENSE)
        const { treasury: tProfit, pnl: pProfit } = await ledgerService.ensurePlatformAccounts('USD');
        const treasuryBal = await ledgerService.balanceOf(tProfit.id);
        const pnlBal = await ledgerService.balanceOf(pProfit.id);
        const totalClientLiability = await ledgerService.totalClientLiability('USD');
        expect(treasuryBal + pnlBal).toBe(totalClientLiability);
      });
    });

    it('open then close at a lower price yields exact negative realized PnL (-1500 cents); no tolerance', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service, ledgerService } = await setupFixture(prisma);

        // Pre-create open position: 100 contracts bought at 65 cents (costMinor = 6500)
        const position = await prisma.position.create({
          data: {
            agentId: agent.id,
            marketId: market.id,
            userId: user.id,
            outcome: 'YES',
            qtyMilli: 100000, // 100 contracts
            costMinor: 6500,  // 6,500 cents ($65.00)
            sizeMinor: 6500,
            averageEntryPriceMinor: 65,
            currentPriceMinor: 65,
            status: 'OPEN',
          },
        });

        // Credit agent cash account with the 6,500 cents cost basis
        const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
        const { treasury } = await ledgerService.ensurePlatformAccounts();
        await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

        // Opposite book bid at 50 cents (lower price), available notional 10,000 cents
        const closeSnapshot = {
          marketId: market.id,
          capturedAt: new Date(),
          staleAfterMs: 60000,
          bids: [{ priceMinor: 50, sizeMinor: 10000 }], // 50 cents per contract
          asks: [{ priceMinor: 51, sizeMinor: 10000 }],
        };

        const closeResult = await service.closePosition(position.id, {
          snapshot: closeSnapshot,
          feeBps: 0,
        });

        expect(closeResult.success).toBe(true);
        expect(closeResult.proceedsMinor).toBe(5000);   // 100 contracts * 50 cents = 5,000 cents
        expect(closeResult.costBasisMinor).toBe(6500);  // 6,500 cents
        expect(closeResult.feeMinor).toBe(0);
        // Realized PnL = 5000 - 6500 - 0 = -1500 cents exact
        expect(closeResult.realizedPnLMinor).toBe(-1500);

        // Position must be closed
        const reloaded = await prisma.position.findUnique({ where: { id: position.id } });
        expect(reloaded!.status).toBe('CLOSED');
        expect(reloaded!.realizedPnLMinor).toBe(-1500);
        expect(reloaded!.costMinor).toBe(0);
        expect(reloaded!.qtyMilli).toBe(0);

        // Trade written
        const closeTrade = await prisma.trade.findFirst({
          where: { agentId: agent.id, marketId: market.id, action: 'SELL_YES' },
        });
        expect(closeTrade).not.toBeNull();
        expect(closeTrade!.pnlMinor).toBe(-1500);
        expect(closeTrade!.sizeMinor).toBe(5000);
        expect(closeTrade!.filledNotionalMinor).toBe(5000);
        expect(closeTrade!.filledNotionalMinor <= closeTrade!.sizeMinor).toBe(true);

        // Agent total profit decremented
        const updatedAgent = await prisma.agent.findUnique({ where: { id: agent.id } });
        expect(updatedAgent!.totalProfitMinor).toBe(-1500);

        // Invariant: treasuryBalance + pnlAccountBalance === totalClientLiability (PnL is debit-positive EXPENSE)
        const { treasury: tLoss, pnl: pLoss } = await ledgerService.ensurePlatformAccounts('USD');
        const tBal = await ledgerService.balanceOf(tLoss.id);
        const pBal = await ledgerService.balanceOf(pLoss.id);
        const totalClientLiability = await ledgerService.totalClientLiability('USD');
        expect(tBal + pBal).toBe(totalClientLiability);
      });
    });

    it('asserts treasuryBalance + pnlAccountBalance === totalClientLiability across every funding path', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, ledgerService } = await setupFixture(prisma);

        const assertInvariant = async () => {
          const { treasury, pnl } = await ledgerService.ensurePlatformAccounts('USD');
          const tBal = await ledgerService.balanceOf(treasury.id);
          const pBal = await ledgerService.balanceOf(pnl.id);
          const cLiability = await ledgerService.totalClientLiability('USD');
          expect(tBal + pBal).toBe(cLiability);
        };

        // 1. Initial funding from fixture setup (deposit 1,000,000 cents)
        await assertInvariant();

        // 2. Perform funding sequence
        await ledgerService.deposit(user.id, 5000);
        await ledgerService.withdraw(user.id, 2000);
        await ledgerService.adminAdjustBalance(user.id, 1500, 'Bonus award');
        await ledgerService.adminAdjustBalance(user.id, -500, 'Fee adjustment');

        // Assert invariant at completion of funding sequence
        await assertInvariant();
      });
    });

    it('asserts the invariant treasuryBalance + pnlAccountBalance === totalClientLiability while a position is open (non-zero agent-cash leg)', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service, ledgerService } = await setupFixture(prisma);

        jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Open position invariant rationale');

        // Check initial invariant before trade
        const { treasury: tInit, pnl: pInit } = await ledgerService.ensurePlatformAccounts('USD');
        const tBalInit = await ledgerService.balanceOf(tInit.id);
        const pBalInit = await ledgerService.balanceOf(pInit.id);
        const cLiabInit = await ledgerService.totalClientLiability('USD');
        expect(tBalInit + pBalInit).toBe(cLiabInit);

        // Open a position via execution fill with non-zero cost basis (10,000 cents)
        const fillProposalId = `open-inv-${Date.now()}`;
        await ledgerService.postExecutionFill({
          userId: user.id,
          agentId: agent.id,
          proposalId: fillProposalId,
          filledNotionalMinor: 10000,
          feeMinor: 0,
        });

        const openPos = await prisma.position.create({
          data: {
            agentId: agent.id,
            marketId: market.id,
            userId: user.id,
            outcome: 'YES',
            qtyMilli: 153846,
            costMinor: 10000,
            sizeMinor: 10000,
            averageEntryPriceMinor: 65,
            currentPriceMinor: 65,
            status: 'OPEN',
          },
        });
        expect(openPos.status).toBe('OPEN');
        expect(openPos.costMinor).toBe(10000);

        // Verify the agent-cash leg is strictly non-zero
        const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id, 'USD');
        const agentCashBal = await ledgerService.balanceOf(agentCash.id);
        expect(agentCashBal).toBe(10000);
        expect(agentCashBal).toBeGreaterThan(0);

        // Assert invariant while position is OPEN
        const { treasury, pnl } = await ledgerService.ensurePlatformAccounts('USD');
        const tBal = await ledgerService.balanceOf(treasury.id);
        const pBal = await ledgerService.balanceOf(pnl.id);
        const totalClientLiability = await ledgerService.totalClientLiability('USD');

        // Platform assets + expense equals total client liability (User cash + Agent cash)
        expect(tBal + pBal).toBe(totalClientLiability);
        expect(await ledgerService.sumAllBalances()).toBe(0);
      });
    });
  });

  describe('Mark-to-Market & Ledger Reconciliation', () => {
    it('recomputes unrealizedPnLMinor from qtyMilli and current best bid, and reconcile checks position cost against ledger spend', async () => {
      await withTestDb(async ({ prisma }) => {
        const { user, agent, market, service, ledgerService } = await setupFixture(prisma);

        // Create open position: 100 contracts at 65 cents = 6500 cents cost
        const position = await prisma.position.create({
          data: {
            agentId: agent.id,
            marketId: market.id,
            userId: user.id,
            outcome: 'YES',
            qtyMilli: 100000, // 100 contracts
            costMinor: 6500,
            sizeMinor: 6500,
            averageEntryPriceMinor: 65,
            currentPriceMinor: 65,
            unrealizedPnLMinor: 0,
            status: 'OPEN',
          },
        });

        // Fund agent cash account with exact position costMinor
        const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
        const { treasury } = await ledgerService.ensurePlatformAccounts();
        await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

        // Mark-to-market at current best bid = 72 cents
        // Current notional = 100 * 72 = 7,200 cents
        // Unrealized PnL = 7200 - 6500 = +700 cents
        const mtmResult = await service.markToMarket(position.id, 72);
        expect(mtmResult.unrealizedPnLMinor).toBe(700);

        const updatedPos = await prisma.position.findUnique({ where: { id: position.id } });
        expect(updatedPos!.unrealizedPnLMinor).toBe(700);
        expect(updatedPos!.currentPriceMinor).toBe(72);

        // Reconcile checks position cost against agent cash ledger spend
        const report = await ledgerService.reconcile();
        expect(report.mismatchCount).toBe(0);
        expect(report.positionMismatches).toBeDefined();
        // Agent balance (6500) matches position cost (6500), so delta = 0 and no position mismatches
        expect(report.positionMismatches!.length).toBe(0);
      });
    });
  });
});
