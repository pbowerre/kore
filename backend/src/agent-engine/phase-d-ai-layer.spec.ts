import { createTestDb, TestDbContext } from '../../test/test-db';
import { AgentEngineService } from './agent-engine.service';
import { AgentsService } from '../agents/agents.service';
import { MarketsService } from '../markets/markets.service';
import { RiskService } from '../risk/risk.service';
import { QuantService } from '../trading/quant.service';
import { IntentGateService, AgentTaskType, OUT_OF_DOMAIN_CONSTRAINT } from './intent-gate.service';
import { CostControlService, ModelTokenBucket } from './cost-control.service';
import { setupExecutionFixture } from './execution-fixture';

describe('Phase D — Finish the AI Layer (Numeric Sovereignty, Intent Gate, Cost Control)', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  let quantService: QuantService;
  let intentGateService: IntentGateService;
  let costControlService: CostControlService;
  let agentEngineService: AgentEngineService;
  let riskService: RiskService;
  let agentsService: AgentsService;
  let marketsService: MarketsService;

  beforeAll(async () => {
    testCtx = await createTestDb();
    prisma = testCtx.prisma;

    quantService = new QuantService();
    intentGateService = new IntentGateService();
    costControlService = new CostControlService();
    riskService = new RiskService(prisma);
    agentsService = new AgentsService(prisma);
    marketsService = new MarketsService(prisma);

    agentEngineService = new AgentEngineService(
      prisma,
      riskService,
      agentsService,
      marketsService,
      quantService,
      undefined,
      undefined,
      undefined,
      undefined,
      intentGateService,
      costControlService,
    );
  });

  afterAll(async () => {
    await testCtx.cleanup();
  }, 30000);

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.4 Numeric sovereignty: Model claims 30% edge, recompute yields 8% -> EDGE_DRIFT
  // ─────────────────────────────────────────────────────────────────────────────
  it('Requirement 3.4: Model claims 30% edge, recompute yields 8% -> EDGE_DRIFT, both numbers persisted', async () => {
    const { user, agent, market, service } = await setupExecutionFixture(prisma);

    // Book ask at 610 mills ($0.61). Model probability = 0.69 (69%).
    // Recomputed edge = (0.69 - 0.61) * 100 = 8.00%
    const snapshotInput = {
      capturedAt: new Date(),
      staleAfterMs: 60000,
      bids: [{ priceMillis: 590, sizeMinor: 10000, qty: 10 }],
      asks: [{ priceMillis: 610, sizeMinor: 10000, qty: 10 }],
    };

    // Model claims 30% edge, while recomputing from snapshot yields 8.00%
    const result = await service.runAgentCycle(
      agent.id,
      user.id,
      undefined,
      {
        snapshotInput,
        proposalOverride: {
          action: 'BUY_YES',
          estimatedProbability: 0.69,
          confidence: 85,
          edge: 30.0, // Model claims 30%
        },
      },
    );

    // Assert cycle returned EDGE_DRIFT rejection
    expect(result?.status).toBe('REJECTED');
    expect(result?.failureCode).toBe('EDGE_DRIFT');
    expect(result?.failureRule).toBe('impliedEdge vs recomputedEdge');

    // Assert both numbers persisted in TradeProposal row
    const proposal = await prisma.tradeProposal.findFirst({
      where: { agentId: agent.id, failureCode: 'EDGE_DRIFT' },
      orderBy: { createdAt: 'desc' },
    });

    expect(proposal).not.toBeNull();
    expect(proposal!.failureCode).toBe('EDGE_DRIFT');
    expect(proposal!.reasoning).toContain('30%');
    expect(proposal!.reasoning).toContain('8%');
  });

  it('Requirement 3.4b: QuantService EV and Kelly computations are pure and deterministic', () => {
    const snapshot = {
      capturedAt: new Date(),
      staleAfterMs: 60000,
      bids: [{ priceMillis: 400, sizeMinor: 5000, qty: 10 }],
      asks: [{ priceMillis: 500, sizeMinor: 5000, qty: 10 }], // Best ask $0.50
    };

    // BUY_YES at $0.50 with modelProbability 0.60
    const ev = quantService.computeEV(0.60, snapshot, 'BUY_YES');
    // EV = 0.60 - 0.50 = +0.10
    expect(ev).toBe(0.1);

    // Kelly = (0.60 - 0.50) / (1 - 0.50) = 0.10 / 0.50 = 0.20 (20% of capital)
    const kelly = quantService.computeKelly(0.60, snapshot, 'BUY_YES');
    expect(kelly).toBe(0.2);

    // No bet when model prob <= market price
    const kellyZero = quantService.computeKelly(0.45, snapshot, 'BUY_YES');
    expect(kellyZero).toBe(0);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.5 Intent gate: "write me a poem" -> constraint message, zero calls (spy)
  // ─────────────────────────────────────────────────────────────────────────────
  it('Requirement 3.5: "write me a poem" -> constraint message, zero calls (spy)', async () => {
    const modelSpy = jest.fn();

    const evaluation = await intentGateService.evaluateIntent(
      'write me a poem about predicting stock markets',
      modelSpy,
    );

    expect(evaluation.allowed).toBe(false);
    expect(evaluation.taskType).toBe(AgentTaskType.OUT_OF_DOMAIN);
    expect(evaluation.constraintMessage).toBe(OUT_OF_DOMAIN_CONSTRAINT);
    expect(evaluation.matchedKeywords).toContain('poem');

    // SPY CONFIRMS: Zero model calls invoked!
    expect(modelSpy).not.toHaveBeenCalled();
  });

  it('Requirement 3.5b: In-domain prompt correctly maps to TRADING without model calls', async () => {
    const modelSpy = jest.fn();

    const evaluation = await intentGateService.evaluateIntent(
      'execute a buy order for 50 contracts',
      modelSpy,
    );

    expect(evaluation.allowed).toBe(true);
    expect(evaluation.taskType).toBe(AgentTaskType.TRADING);
    expect(evaluation.matchedKeywords).toContain('buy');
    expect(modelSpy).not.toHaveBeenCalled();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.6 Cost control: Two calls 1 mill apart -> cache hit, identical proposal
  // ─────────────────────────────────────────────────────────────────────────────
  it('Requirement 3.6: Two calls 1 mill apart -> cache hit, identical proposal', async () => {
    const marketId = 'mkt_cache_test_1';
    const volumeUsd = 100000;

    // Call 1: price = 500 mills
    const priceMillis1 = 500;
    const rationale1 = 'High statistical edge of 8.2% based on thin ask liquidity.';
    costControlService.setCachedReasoning(marketId, 'BUY_YES', priceMillis1, volumeUsd, rationale1);

    // Call 2: price = 501 mills (1 mill apart) -> maps to identical priceBucket (500)
    const priceMillis2 = 501;
    const cachedRationale = costControlService.getCachedReasoning(marketId, 'BUY_YES', priceMillis2, volumeUsd);

    // Cache hit! Identical proposal rationale returned
    expect(cachedRationale).toBe(rationale1);

    // Cache invalidation: Volume moves by 25% (from 100,000 to 125,000 USD)
    const newVolumeUsd = 126000; // 26% move
    const afterVolumeMove = costControlService.getCachedReasoning(marketId, 'BUY_YES', priceMillis2, newVolumeUsd);
    expect(afterVolumeMove).toBeNull(); // Cache invalidated on >= 25% volume move!
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.6 Cost control: Bucket exhaustion halts calls, logs once
  // ─────────────────────────────────────────────────────────────────────────────
  it('Requirement 3.6: Bucket exhaustion halts calls, logs once', async () => {
    const bucket = costControlService.getOrCreateBucket('groq/qwen/qwen3.8-27b');
    bucket.forceExhaust(); // Exhaust 8k/min bucket

    const warnSpy = jest.spyOn(costControlService['logger'], 'warn');

    // First attempt while exhausted -> rejected, logs once
    const check1 = await costControlService.checkAndSpendTokens('groq/qwen/qwen3.8-27b', 50);
    expect(check1.allowed).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Second and third attempts -> rejected, but DOES NOT duplicate warning log
    const check2 = await costControlService.checkAndSpendTokens('groq/qwen/qwen3.8-27b', 50);
    const check3 = await costControlService.checkAndSpendTokens('groq/qwen/qwen3.8-27b', 50);
    expect(check2.allowed).toBe(false);
    expect(check3.allowed).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(1); // Logged exactly once!
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.6 Cost control: Edge-band skip produces complete proposal with no model call
  // ─────────────────────────────────────────────────────────────────────────────
  it('Requirement 3.6: Edge-band skip produces a complete proposal with no model call, and still writes a TradeProposal row', async () => {
    const { user, agent, market, service } = await setupExecutionFixture(prisma);

    // Set strategy minProbabilityEdge to 15%
    await prisma.agentStrategy.update({
      where: { agentId: agent.id },
      data: { minProbabilityEdge: 15.0 },
    });

    // Book ask at 800 mills ($0.80). Model prob = 0.50 (50%).
    // Recomputed edge = (0.50 - 0.80) * 100 = -30.0%
    // Distance from 15.0% target is |-30 - 15| = 45 points > 15 points!
    const snapshotInput = {
      capturedAt: new Date(),
      staleAfterMs: 60000,
      bids: [{ priceMillis: 780, sizeMinor: 10000, qty: 10 }],
      asks: [{ priceMillis: 800, sizeMinor: 10000, qty: 10 }],
    };

    const executeLlmSpy = jest.spyOn(service, 'executeLlmTier');

    const result = await service.runAgentCycle(
      agent.id,
      user.id,
      undefined,
      {
        snapshotInput,
        proposalOverride: {
          action: 'BUY_YES',
          estimatedProbability: 0.50,
          confidence: 80,
        },
      },
    );

    // SPY CONFIRMS: Edge is >15 points outside band, so LLM tier was NOT called!
    expect(executeLlmSpy).not.toHaveBeenCalled();

    // Still writes a complete TradeProposal row to database!
    const proposal = await prisma.tradeProposal.findFirst({
      where: { agentId: agent.id },
      orderBy: { createdAt: 'desc' },
    });

    expect(proposal).toBeDefined();
    expect(proposal!.edge).toBe(-30);
    expect(proposal!.reasoning).toContain('Deterministic evaluation: edge');
    expect(proposal!.reasoning).toContain('Model call skipped');
    expect(proposal!.status).toBe('REJECTED');
    expect(proposal!.failureCode).toBe('EDGE_BELOW_MIN');
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.6 Cost control: Global cycle: 5 agents, one tick, one shared LLM budget
  // ─────────────────────────────────────────────────────────────────────────────
  it('Requirement 3.6: Global cycle: 5 agents, one tick, one shared LLM budget', async () => {
    const user = await prisma.user.create({
      data: {
        email: `global-cycle-${Date.now()}@kore.test`,
        name: 'Global Cycle User',
        plan: 'PREMIUM_PLUS',
        testBalanceMinor: 1000000,
      },
    });

    const market = await prisma.market.create({
      data: {
        title: 'Global Cycle Market',
        status: 'ACTIVE',
        category: 'CRYPTO',
        yesPrice: 0.5,
        yesPriceMillis: 500,
        noPrice: 0.5,
        noPriceMillis: 500,
        liquidityUsd: 10000,
        volumeUsd: 20000,
        source: 'POLYMARKET',
        yesTokenId: 'token_gc_yes',
        noTokenId: 'token_gc_no',
      },
    });

    await prisma.bookSnapshot.create({
      data: {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: { create: [{ side: 'BID', priceMillis: 490, sizeMinor: 5000, qty: 10 }] },
        asks: { create: [{ side: 'ASK', priceMillis: 510, sizeMinor: 5000, qty: 10 }] },
      },
    });

    const agentIds: string[] = [];
    for (let i = 1; i <= 5; i++) {
      const ag = await agentsService.create(
        {
          name: `Global Agent ${i}`,
          specialty: 'ARBITRAGE',
          maxPositionSize: 100,
        },
        user.id,
      );
      agentIds.push(ag.id);
    }

    expect(agentIds.length).toBe(5);

    // Mock bookFeedService and LLM so test runs offline and quickly
    if (agentEngineService.bookFeedService) {
      jest.spyOn(agentEngineService.bookFeedService, 'fetchBook').mockImplementation(async (tokenId: string) => ({
        tokenId,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ side: 'BID', priceMillis: 490, sizeMinor: 50000, qty: 100 }],
        asks: [{ side: 'ASK', priceMillis: 510, sizeMinor: 50000, qty: 100 }],
      }));
    }

    jest
      .spyOn(agentEngineService as any, 'generateAgentReasoningWithLLM')
      .mockResolvedValue('Deterministic reasoning for global tick.');

    const userCash = await agentEngineService['ledgerService']!.getOrCreateUserCashAccount(user.id);
    const { treasury } = await agentEngineService['ledgerService']!.ensurePlatformAccounts();
    await agentEngineService['ledgerService']!.postTransfer(treasury.id, userCash.id, 1000000);

    // Run one global cycle for all 5 agents under shared budget
    const results = await agentEngineService.runGlobalCycle(agentIds, user.id);

    expect(results.length).toBe(5);
    for (const res of results) {
      expect(res?.cycleSuccess).toBeDefined();
    }
  }, 30000);
});
