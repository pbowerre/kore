import { createTestDb, TestDbContext } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';

describe('Execution Service — Invariants & Rejections', () => {
  let testCtx: TestDbContext;
  let user: any;
  let agent: any;
  let market: any;
  let service: any;
  let ledgerService: any;
  let prisma: any;

  beforeAll(async () => {
    testCtx = await createTestDb();
    prisma = testCtx.prisma;
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  beforeEach(async () => {
    await prisma.reasoningEvent.deleteMany({});
    await prisma.tradeProposal.deleteMany({});
    await prisma.trade.deleteMany({});
    await prisma.position.deleteMany({});
    await prisma.agent.deleteMany({});
    await prisma.market.deleteMany({});
    await prisma.ledgerEntry.deleteMany({});
    await prisma.ledgerTransaction.deleteMany({});
    await prisma.ledgerAccount.deleteMany({});
    await prisma.user.deleteMany({});

    const fixture = await setupExecutionFixture(prisma);
    user = fixture.user;
    agent = fixture.agent;
    market = fixture.market;
    service = fixture.service;
    ledgerService = fixture.ledgerService;
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Invariants & Mark-to-Market
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Invariants & Mark-to-Market', () => {
    it('asserts treasuryBalance + pnlAccountBalance === totalClientLiability across funding sequence', async () => {
      const assertInvariant = async () => {
        const { treasury, pnl } = await ledgerService.ensurePlatformAccounts('USD');
        const tBal = await ledgerService.balanceOf(treasury.id);
        const pBal = await ledgerService.balanceOf(pnl.id);
        const cLiability = await ledgerService.totalClientLiability('USD');
        expect(tBal + pBal).toBe(cLiability);
      };

      await assertInvariant();

      await ledgerService.deposit(user.id, 5000);
      await ledgerService.withdraw(user.id, 2000);
      await ledgerService.adminAdjustBalance(user.id, 1500, 'Bonus award');
      await ledgerService.adminAdjustBalance(user.id, -500, 'Fee adjustment');

      await assertInvariant();
    });

    it('asserts the invariant while a position is open (non-zero agent-cash leg)', async () => {
      const fillProposalId = `open-inv-${Date.now()}`;
      await prisma.$transaction((tx: any) =>
        ledgerService.postExecutionFill({
          userId: user.id,
          agentId: agent.id,
          proposalId: fillProposalId,
          filledNotionalMinor: 10000,
          feeMinor: 0,
          tx,
        }),
      );

      const openPos = await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'YES',
          qtyMilli: 153846,
          costMinor: 10000,
          sizeMinor: 10000,
          averageEntryPriceMillis: 650,
          currentPriceMillis: 650,
          status: 'OPEN',
        },
      });
      expect(openPos.status).toBe('OPEN');
      expect(openPos.costMinor).toBe(10000);

      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id, 'USD');
      const agentCashBal = await ledgerService.balanceOf(agentCash.id);
      expect(agentCashBal).toBe(10000);
      expect(agentCashBal).toBeGreaterThan(0);

      const { treasury, pnl } = await ledgerService.ensurePlatformAccounts('USD');
      const tBal = await ledgerService.balanceOf(treasury.id);
      const pBal = await ledgerService.balanceOf(pnl.id);
      const totalClientLiability = await ledgerService.totalClientLiability('USD');

      expect(tBal + pBal).toBe(totalClientLiability);
      expect(await ledgerService.sumAllBalances()).toBe(0);
    });

    it('recomputes unrealizedPnLMinor from qtyMilli and current best bid, and reconcile checks position cost', async () => {
      const position = await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'YES',
          qtyMilli: 100000,
          costMinor: 6500,
          sizeMinor: 6500,
          averageEntryPriceMillis: 650,
          currentPriceMillis: 650,
          unrealizedPnLMinor: 0,
          status: 'OPEN',
        },
      });

      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
      const { treasury } = await ledgerService.ensurePlatformAccounts();
      await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

      const mtmResult = await service.markToMarket(position.id, 720);
      expect(mtmResult.unrealizedPnLMinor).toBe(700);

      const updatedPos = await prisma.position.findUnique({ where: { id: position.id } });
      expect(updatedPos!.unrealizedPnLMinor).toBe(700);
      expect(updatedPos!.currentPriceMillis).toBe(720);

      const report = await ledgerService.reconcile();
      expect(report.mismatchCount).toBe(0);
      expect(report.positionMismatches).toBeDefined();
      expect(report.positionMismatches!.length).toBe(0);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Persist Rejections (All 8 Codes)
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Persist Rejections (All 8 Codes)', () => {
    it('persists rejection code 1: EDGE_BELOW_MIN with rule minProbabilityEdge', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Edge test');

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

    it('persists rejection code 2: CONFIDENCE_BELOW_MIN with rule minConfidence', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Confidence test');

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

    it('persists rejection code 3: RISK_POSITION_LIMIT with rule maxPositionSizeMinor', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Position limit test');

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

    it('persists rejection code 4: RISK_DRAWDOWN with rule maxDrawdown', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Drawdown test');

      const agentsService = (service as any).agentsService;
      const findOneSpy = jest.spyOn(agentsService, 'findOne').mockResolvedValue({
        ...agent,
        riskConfig: {
          maxPositionSizeMinor: 10000,
          maxDailyLossMinor: 50000,
          maxDrawdown: 10.0,
          maxOpenPositions: 3,
        },
        currentDrawdownPct: 15.0,
      });

      try {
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
      } finally {
        findOneSpy.mockRestore();
      }
    });

    it('persists rejection code 5: RISK_OPEN_LIMIT with rule maxOpenPositions', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Open limit test');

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
            averageEntryPriceMillis: 650,
            currentPriceMillis: 650,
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

    it('persists rejection code 6: INSUFFICIENT_BALANCE with rule insufficientCashBalance', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Insufficient balance test');

      const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
      const userBal = await ledgerService.balanceOf(userCash.id);
      const { treasury } = await ledgerService.ensurePlatformAccounts();
      await ledgerService.postTransfer(userCash.id, treasury.id, userBal);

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

    it('persists rejection code 7: STALE_BOOK with rule staleAfterMs', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Stale book test');

      const now = Date.now();
      const staleSnapshot = {
        marketId: market.id,
        capturedAt: new Date(now - 120000),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 640, sizeMinor: 50000 }],
        asks: [{ priceMillis: 650, sizeMinor: 50000 }],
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

    it('persists rejection code 8: CROSSED_BOOK with rule crossedBookCheck', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Crossed book test');

      const crossedSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 700, sizeMinor: 50000 }],
        asks: [{ priceMillis: 650, sizeMinor: 50000 }],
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

