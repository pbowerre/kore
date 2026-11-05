import { withTestDb } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';

describe('Execution Rewiring — Persist Rejections (All 8 Codes)', () => {
  it('persists rejection code 1: EDGE_BELOW_MIN with rule minProbabilityEdge', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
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
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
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
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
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
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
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
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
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
  });

  it('persists rejection code 6: INSUFFICIENT_BALANCE with rule insufficientCashBalance', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service, ledgerService } = await setupExecutionFixture(prisma);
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
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Stale book test');

      const now = Date.now();
      // Snapshot captured 120 seconds ago, staleAfterMs = 60000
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
  });

  it('persists rejection code 8: CROSSED_BOOK with rule crossedBookCheck', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Crossed book test');

      // Crossed book: best bid (700 mills) > best ask (650 mills)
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
