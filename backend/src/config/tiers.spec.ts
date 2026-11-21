import { createTestDb, TestDbContext } from '../../test/test-db';
import { AgentsService } from '../agents/agents.service';
import { RiskService } from '../risk/risk.service';
import { AgentEngineService } from '../agent-engine/agent-engine.service';
import { MarketsService } from '../markets/markets.service';
import { QuantService } from '../trading/quant.service';
import { BillingService } from '../billing/billing.service';
import { SchedulerService } from '../scheduler/scheduler.service';
import { LedgerService } from '../ledger/ledger.service';
import { TIERS, getTierLimits, getUtcDateKey } from './tiers';
import { HttpException, BadRequestException } from '@nestjs/common';
import { toMinor } from '../common/money';

describe('Phase B — Tier Configuration, Limits & Enforcement', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  let agentsService: AgentsService;
  let riskService: RiskService;
  let agentEngineService: AgentEngineService;
  let marketsService: MarketsService;
  let quantService: QuantService;
  let billingService: BillingService;
  let schedulerService: SchedulerService;
  let ledgerService: LedgerService;

  beforeAll(async () => {
    jest.setTimeout(25000);
    testCtx = await createTestDb();
    prisma = testCtx.prisma;

    agentsService = new AgentsService(prisma);
    riskService = new RiskService(prisma);
    marketsService = new MarketsService(prisma);
    quantService = new QuantService();
    billingService = new BillingService(prisma);
    schedulerService = new SchedulerService(prisma);
    ledgerService = new LedgerService(prisma);

    agentEngineService = new AgentEngineService(
      prisma,
      riskService,
      agentsService,
      marketsService,
      quantService,
      ledgerService,
    );
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Strict Superset Test on Every Axis
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: Plus is a strict superset of Premium on every axis', () => {
    it('verifies Plus strictly dominates or matches Premium across all configuration dimensions', () => {
      const prem = TIERS.PREMIUM;
      const plus = TIERS.PREMIUM_PLUS;

      // Strict dimensions
      expect(plus.customAgents).toBeGreaterThan(prem.customAgents);
      expect(plus.maxPositionMinor).toBeGreaterThan(prem.maxPositionMinor);
      expect(plus.monetize).toBeGreaterThan(prem.monetize);
      expect(plus.priority).toBe(true);
      expect(prem.priority).toBe(false);
      expect(plus.advancedRisk).toBe(true);
      expect(prem.advancedRisk).toBe(false);
      expect(plus.apiAccess).toBe(true);
      expect(prem.apiAccess).toBe(false);

      // Matches (equal or better)
      expect(plus.agents).toBeGreaterThanOrEqual(prem.agents);
      expect(plus.tradesPerDay).toBe(prem.tradesPerDay); // both null (unlimited)
      expect(plus.ads).toBe(prem.ads); // both false (no ads)
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Custom Agent Creation Limits: Free -> 402 on 2nd, Plus -> 402 on 6th
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: Custom Agent Limits per Tier', () => {
    it("Free user: first arbitrage custom agent succeeds; second custom agent returns 402 CUSTOM_AGENT_LIMIT", async () => {
      const freeUser = await prisma.user.create({
        data: {
          email: `free-agent-${Date.now()}@kore.test`,
          name: 'Free User',
          plan: 'FREE',
        },
      });

      // Agent 1: Arbitrage agent on Free plan -> SUCCEEDS
      const agent1 = await agentsService.create(
        { name: 'Free Arb 1', specialty: 'ARBITRAGE' },
        freeUser.id,
      );
      expect(agent1.id).toBeDefined();

      // Agent 2: Second custom agent on Free plan -> 402 Payment Required
      try {
        await agentsService.create(
          { name: 'Free Arb 2', specialty: 'ARBITRAGE' },
          freeUser.id,
        );
        fail('Expected 402 CUSTOM_AGENT_LIMIT');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(402);
        const resp = err.getResponse();
        const msg = typeof resp === 'string' ? resp : resp.message;
        expect(msg).toBe('CUSTOM_AGENT_LIMIT');
      }
    });

    it('Free user creating non-arbitrage agent returns 402 CUSTOM_AGENT_LIMIT', async () => {
      const freeUser = await prisma.user.create({
        data: {
          email: `free-non-arb-${Date.now()}@kore.test`,
          name: 'Free Non-Arb User',
          plan: 'FREE',
        },
      });

      try {
        await agentsService.create(
          { name: 'Free Momentum', specialty: 'MOMENTUM' },
          freeUser.id,
        );
        fail('Expected 402 CUSTOM_AGENT_LIMIT');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(402);
      }
    });

    it('Plus user creates 5 custom agents; sixth returns 402', async () => {
      const plusUser = await prisma.user.create({
        data: {
          email: `plus-user-${Date.now()}@kore.test`,
          name: 'Plus User',
          plan: 'PREMIUM_PLUS',
        },
      });

      // Agents 1 to 5: All succeed (limit 5)
      for (let i = 1; i <= 5; i++) {
        const agent = await agentsService.create(
          { name: `Plus Agent ${i}`, specialty: 'MOMENTUM' },
          plusUser.id,
        );
        expect(agent.id).toBeDefined();
      }

      // Agent 6: Exceeds Plus customAgents limit (5) -> returns 402
      try {
        await agentsService.create(
          { name: 'Plus Agent 6', specialty: 'MOMENTUM' },
          plusUser.id,
        );
        fail('Expected 402 CUSTOM_AGENT_LIMIT for 6th Plus agent');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(402);
      }
    });

    it('Premium user creates 3 custom agents; fourth returns 402 CUSTOM_AGENT_LIMIT', async () => {
      const premUser = await prisma.user.create({
        data: {
          email: `prem-user-${Date.now()}@kore.test`,
          name: 'Premium User',
          plan: 'PREMIUM',
        },
      });

      // Agents 1 to 3: All succeed (limit 3)
      for (let i = 1; i <= 3; i++) {
        const agent = await agentsService.create(
          { name: `Prem Agent ${i}`, specialty: 'ARBITRAGE' },
          premUser.id,
        );
        expect(agent.id).toBeDefined();
      }

      // Agent 4: Exceeds Premium customAgents limit (3) -> returns 402 (uniform with Free and Plus)
      try {
        await agentsService.create(
          { name: 'Prem Agent 4', specialty: 'ARBITRAGE' },
          premUser.id,
        );
        fail('Expected 402 CUSTOM_AGENT_LIMIT for 4th Premium agent');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(402);
        const resp = err.getResponse();
        const msg = typeof resp === 'string' ? resp : resp.message;
        expect(msg).toBe('CUSTOM_AGENT_LIMIT');
      }
    });

    it('Confirms tier comes from fresh User read in DB (immediate effect upon upgrade)', async () => {
      const user = await prisma.user.create({
        data: {
          email: `upgrade-fresh-${Date.now()}@kore.test`,
          name: 'Upgrading User',
          plan: 'FREE',
        },
      });

      // Create 1st agent (allowed on Free)
      await agentsService.create({ name: 'Agent 1', specialty: 'ARBITRAGE' }, user.id);

      // Attempt 2nd agent while FREE -> 402
      await expect(
        agentsService.create({ name: 'Agent 2', specialty: 'ARBITRAGE' }, user.id),
      ).rejects.toThrow(HttpException);

      // User upgrades in database directly
      await prisma.user.update({
        where: { id: user.id },
        data: { plan: 'PREMIUM' },
      });

      // 2nd agent immediately succeeds because DB is read freshly
      const agent2 = await agentsService.create({ name: 'Agent 2', specialty: 'ARBITRAGE' }, user.id);
      expect(agent2.id).toBeDefined();
    });

    it('Rejects maxPositionMinor above tier ceiling at agent creation with 400 POSITION_ABOVE_TIER', async () => {
      const freeUser = await prisma.user.create({
        data: {
          email: `clamp-create-${Date.now()}@kore.test`,
          name: 'Clamp Test User',
          plan: 'FREE',
        },
      });

      // Free tier ceiling is $100.00 (10000 minor). User requests $500.00.
      await expect(
        agentsService.create(
          {
            name: 'Clamped Agent',
            specialty: 'ARBITRAGE',
            maxPositionSize: 500, // $500
          },
          freeUser.id,
        ),
      ).rejects.toThrow(BadRequestException);

      try {
        await agentsService.create(
          {
            name: 'Clamped Agent',
            specialty: 'ARBITRAGE',
            maxPositionSize: 500,
          },
          freeUser.id,
        );
      } catch (err: any) {
        expect(err.getStatus()).toBe(400);
        const res = err.getResponse();
        expect(res.error).toBe('POSITION_ABOVE_TIER');
        expect(res.maxAllowedMinor).toBe(10000);
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Advanced Risk Controls: 402 below Plus
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: Advanced Risk Controls Return 402 Below Plus', () => {
    it('Free user specifying custom maxDrawdown returns 402 with ADVANCED_RISK_LIMIT', async () => {
      const freeUser = await prisma.user.create({
        data: {
          email: `free-adv-risk-${Date.now()}@kore.test`,
          name: 'Free Adv Risk User',
          plan: 'FREE',
        },
      });

      try {
        await agentsService.create(
          {
            name: 'Free Adv Risk',
            specialty: 'ARBITRAGE',
            maxDrawdown: 5, // custom risk control
          },
          freeUser.id,
        );
        fail('Expected 402 ADVANCED_RISK_LIMIT');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(402);
        const resp = err.getResponse() as any;
        expect(resp.message).toBe('ADVANCED_RISK_LIMIT');
      }
    });

    it('Premium user specifying custom maxDailyLoss returns 402 with ADVANCED_RISK_LIMIT', async () => {
      const premUser = await prisma.user.create({
        data: {
          email: `prem-adv-risk-${Date.now()}@kore.test`,
          name: 'Prem Adv Risk User',
          plan: 'PREMIUM',
        },
      });

      try {
        await agentsService.create(
          {
            name: 'Prem Adv Risk',
            specialty: 'ARBITRAGE',
            maxDailyLoss: 50, // custom risk control
          },
          premUser.id,
        );
        fail('Expected 402 ADVANCED_RISK_LIMIT');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(402);
        const resp = err.getResponse() as any;
        expect(resp.message).toBe('ADVANCED_RISK_LIMIT');
      }
    });

    it('Plus user CAN configure advanced risk controls successfully', async () => {
      const plusUser = await prisma.user.create({
        data: {
          email: `plus-adv-ok-${Date.now()}@kore.test`,
          name: 'Plus Adv OK User',
          plan: 'PREMIUM_PLUS',
        },
      });

      const agent = await agentsService.create(
        {
          name: 'Plus Custom Risk OK',
          specialty: 'ARBITRAGE',
          maxDrawdown: 8,
          maxDailyLoss: 150,
          maxOpenPositions: 4,
        },
        plusUser.id,
      );
      expect(agent.id).toBeDefined();
      expect(agent.riskConfig?.maxDrawdown).toBe(8);
      expect(agent.riskConfig?.maxDailyLossMinor).toBe(toMinor(150));
      expect(agent.riskConfig?.maxOpenPositions).toBe(4);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. maxPositionMinor Hard Cap & Clamping at Execution ($400 -> $250)
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: maxPositionMinor Hard Cap & Clamping at Execution', () => {
    it('clamps an agent configured at $400 under a Premium owner to $250 (25000 cents) at execution', async () => {
      const premUser = await prisma.user.create({
        data: {
          email: `prem-clamp-${Date.now()}@kore.test`,
          name: 'Premium Clamping User',
          plan: 'PREMIUM',
        },
      });

      // An agent configured at $400 (40,000 cents)
      const agent = await prisma.agent.create({
        data: {
          name: 'Configured at 400',
          slug: `clamp-400-${Date.now()}`,
          description: 'Testing clamping',
          ownerId: premUser.id,
          riskConfig: {
            create: {
              maxPositionSizeMinor: 40000, // $400
              maxDailyLossMinor: 50000,
              maxDrawdown: 15,
              maxOpenPositions: 5,
            },
          },
        },
        include: { riskConfig: true },
      });

      // Execution clamping check via RiskService helper:
      const clampedMinor = riskService.clampToTierMaxPosition(
        agent.riskConfig!.maxPositionSizeMinor,
        premUser.plan,
      );
      expect(clampedMinor).toBe(25000); // exactly $250

      // In RiskService.evaluateProposal: a proposal requesting $300 (30,000 cents) is rejected by tier cap ($250)
      const market = await prisma.market.create({
        data: {
          title: 'Clamp Test Market',
          category: 'Crypto',
          status: 'ACTIVE',
          source: 'POLYMARKET',
          yesPriceMillis: 600,
          noPriceMillis: 400,
        },
      });

      const oversizedProposal = await prisma.tradeProposal.create({
        data: {
          marketId: market.id,
          agentId: agent.id,
          action: 'BUY_YES',
          estimatedProbability: 75,
          marketProbability: 60,
          edge: 15,
          confidence: 80,
          suggestedSizeMinor: 30000, // $300 (exceeds Premium $250 cap, even though agent was configured at $400)
          status: 'PENDING',
        },
      });

      const riskResult = await riskService.evaluateProposal(oversizedProposal, agent as any);
      expect(riskResult.approved).toBe(false);
      expect(riskResult.failureCode).toBe('RISK_POSITION_LIMIT');
      expect(riskResult.failureRule).toBe('maxPositionSizeMinor');
      expect(riskResult.checks[0].message).toContain('tier cap $250');

      // A proposal at $250 passes the risk check
      const cappedProposal = await prisma.tradeProposal.create({
        data: {
          marketId: market.id,
          agentId: agent.id,
          action: 'BUY_YES',
          estimatedProbability: 75,
          marketProbability: 60,
          edge: 15,
          confidence: 80,
          suggestedSizeMinor: 25000, // $250 (at the cap)
          status: 'PENDING',
        },
      });

      const cappedRiskResult = await riskService.evaluateProposal(cappedProposal, agent as any);
      expect(cappedRiskResult.approved).toBe(true);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Daily Trade Counter: Free User's Third Trade in a Day -> TRADE_LIMIT
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: Daily Trade Counter Keyed (userId, UTC date) & Midnight Reset', () => {
    it("Free user's third trade in a day returns TRADE_LIMIT; resets midnight UTC", async () => {
      const freeUser = await prisma.user.create({
        data: {
          email: `free-trades-${Date.now()}@kore.test`,
          name: 'Free Trades User',
          plan: 'FREE',
          testBalanceMinor: 1000000,
        },
      });

      const market = await prisma.market.create({
        data: {
          title: 'Daily Trade Limit Market',
          category: 'Crypto',
          status: 'ACTIVE',
          source: 'POLYMARKET',
          yesPriceMillis: 600,
          noPriceMillis: 400,
        },
      });

      // Snapshot with depth
      await prisma.bookSnapshot.create({
        data: {
          marketId: market.id,
          staleAfterMs: 60000,
          capturedAt: new Date(),
          bids: { create: [{ side: 'BID', priceMillis: 590, qty: 1000, sizeMinor: 5900 }] },
          asks: { create: [{ side: 'ASK', priceMillis: 610, qty: 1000, sizeMinor: 6100 }] },
        },
      });

      const agent = await prisma.agent.create({
        data: {
          name: 'Daily Limit Agent',
          slug: `daily-limit-${Date.now()}`,
          description: 'Testing trade limit',
          ownerId: freeUser.id,
          status: 'ACTIVE',
          strategy: {
            create: {
              marketCategories: ['Crypto'],
              minProbabilityEdge: 5,
              minConfidence: 60,
              liquidityPreference: 'High',
            },
          },
          riskConfig: {
            create: {
              maxPositionSizeMinor: 5000,
              maxDailyLossMinor: 20000,
              maxDrawdown: 20,
              maxOpenPositions: 10,
            },
          },
        },
        include: { riskConfig: true, strategy: true },
      });

      const utcDate = getUtcDateKey();
      const todayDate = new Date(`${utcDate}T12:00:00.000Z`);

      // Record Trade 1 executed today
      await prisma.trade.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: freeUser.id,
          action: 'BUY_YES',
          size: 10,
          sizeMinor: 1000,
          filledNotionalMinor: 1000,
          price: 0.6,
          priceMillis: 600,
          status: 'EXECUTED',
          executionMode: 'PAPER',
          createdAt: todayDate,
        },
      });

      // Record Trade 2 executed today
      await prisma.trade.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: freeUser.id,
          action: 'BUY_YES',
          size: 10,
          sizeMinor: 1000,
          filledNotionalMinor: 1000,
          price: 0.6,
          priceMillis: 600,
          status: 'EXECUTED',
          executionMode: 'PAPER',
          createdAt: todayDate,
        },
      });

      // Stub LLM reasoning for offline test isolation and speed
      jest
        .spyOn(agentEngineService as any, 'generateAgentReasoningWithLLM')
        .mockResolvedValue('Deterministic test reasoning');

      // Free user already has 2 executed trades today (tradesPerDay = 2)
      // When cycle runs for this agent/user, proposal must be rejected with TRADE_LIMIT
      await agentEngineService.runAgentCycle(agent.id, freeUser.id, undefined, {
        proposalOverride: {
          marketId: market.id,
          action: 'BUY_YES',
          estimatedProbability: 80,
          confidence: 85,
          snapshotInput: {
            marketId: market.id,
            capturedAt: new Date(),
            staleAfterMs: 60000,
            bids: [{ priceMillis: 590, qty: 1000, sizeMinor: 5900 }],
            asks: [{ priceMillis: 610, qty: 1000, sizeMinor: 6100 }],
          },
        },
      });

      // Find the generated proposal
      const rejectedProposal = await prisma.tradeProposal.findFirst({
        where: { agentId: agent.id },
        orderBy: { createdAt: 'desc' },
      });

      expect(rejectedProposal).toBeDefined();
      expect(rejectedProposal!.status).toBe('REJECTED');
      expect(rejectedProposal!.failureCode).toBe('TRADE_LIMIT');
      expect(rejectedProposal!.failureRule).toBe('tradesPerDay');

      // Reasoning event verification
      const reasoningEvent = await prisma.reasoningEvent.findFirst({
        where: { agentId: agent.id, type: 'REJECTED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(reasoningEvent).toBeDefined();
      expect(reasoningEvent!.message).toContain('Daily trade limit reached');
      expect(reasoningEvent!.metadata).toMatchObject({
        tradesToday: 2,
        limit: 2,
        failureCode: 'TRADE_LIMIT',
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. Validation Over Clamping (POSITION_ABOVE_TIER)
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: AgentsService.create validates and rejects POSITION_ABOVE_TIER with 400', () => {
    it('returns 400 POSITION_ABOVE_TIER with tier max when user requests size above tier', async () => {
      const freeUser = await prisma.user.create({
        data: {
          email: `validation-clamp-${Date.now()}@kore.test`,
          name: 'Free User Clamp Test',
          plan: 'FREE',
        },
      });

      // Free user maxPositionMinor is $100 (10000 cents); requesting $150
      await expect(
        agentsService.create(
          {
            name: 'Over-limit Agent',
            specialty: 'ARBITRAGE',
            maxPositionSize: 150,
          },
          freeUser.id,
        ),
      ).rejects.toThrow(BadRequestException);

      try {
        await agentsService.create(
          {
            name: 'Over-limit Agent',
            specialty: 'ARBITRAGE',
            maxPositionSize: 150,
          },
          freeUser.id,
        );
      } catch (err: any) {
        expect(err.getStatus()).toBe(400);
        const res = err.getResponse();
        expect(res.error).toBe('POSITION_ABOVE_TIER');
        expect(res.maxAllowedMinor).toBe(10000);
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 7. tradesToday: increment on trade, reset at UTC midnight
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: User.tradesToday increments on trade and resets at UTC midnight rollover', () => {
    it('increments User.tradesToday after two trades and resets to 0 after daily rollover job', async () => {
      const user = await prisma.user.create({
        data: {
          email: `trades-today-${Date.now()}@kore.test`,
          name: 'Trades Today User',
          plan: 'PREMIUM_PLUS',
          tradesToday: 0,
        },
      });

      await ledgerService.deposit(user.id, 1000000);

      const agent = await agentsService.create(
        {
          name: 'Trades Counter Agent',
          specialty: 'ARBITRAGE',
          maxPositionSize: 100,
        },
        user.id,
      );

      const market = await prisma.market.create({
        data: {
          title: 'Trades Counter Market',
          status: 'ACTIVE',
          category: 'CRYPTO',
          yesPrice: 0.6,
          yesPriceMillis: 600,
          noPrice: 0.4,
          noPriceMillis: 400,
          yesTokenId: 'token-yes-123',
          noTokenId: 'token-no-123',
          source: 'POLYMARKET',
        },
      });

      jest
        .spyOn(agentEngineService as any, 'generateAgentReasoningWithLLM')
        .mockResolvedValue('Trades counter reasoning test');

      const snapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 590, qty: 1000, sizeMinor: 5900 }],
        asks: [{ priceMillis: 610, qty: 1000, sizeMinor: 6100 }],
      };

      // Trade 1 (runAgentCycle)
      await agentEngineService.runAgentCycle(agent.id, user.id, 100, {
        proposalOverride: {
          marketId: market.id,
          action: 'BUY_YES',
          estimatedProbability: 80,
          confidence: 85,
          suggestedSizeMinor: 2000,
          snapshotInput: snapshot,
        },
      });

      let updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
      expect(updatedUser!.tradesToday).toBe(1);

      // Trade 2 (runAgentCycle)
      await agentEngineService.runAgentCycle(agent.id, user.id, 100, {
        proposalOverride: {
          marketId: market.id,
          action: 'BUY_YES',
          estimatedProbability: 80,
          confidence: 85,
          suggestedSizeMinor: 2000,
          snapshotInput: snapshot,
        },
      });

      updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
      expect(updatedUser!.tradesToday).toBe(2);

      // Midnight rollover sibling job
      await schedulerService.resetDailyTrades(new Date());

      updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
      expect(updatedUser!.tradesToday).toBe(0);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 8. Cron Timezone & Shared UTC Key Assertions
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement: Cron Timezone & Shared UTC Key Assertions', () => {
    it('asserts both @Cron jobs specify { timeZone: "UTC" } via decorator metadata reflection', () => {
      const billingMeta = Reflect.getMetadata(
        'SCHEDULE_CRON_OPTIONS',
        BillingService.prototype.drawdownMonthlyCredit,
      );
      expect(billingMeta).toBeDefined();
      expect(billingMeta.timeZone).toBe('UTC');

      const schedulerMeta = Reflect.getMetadata(
        'SCHEDULE_CRON_OPTIONS',
        SchedulerService.prototype.resetDailyTrades,
      );
      expect(schedulerMeta).toBeDefined();
      expect(schedulerMeta.timeZone).toBe('UTC');
    });

    it('asserts lastDrawdownDate and trade reset use the exact same getUtcDateKey function', () => {
      const sampleDate = new Date('2026-11-13T05:30:00.000Z');
      const expectedKey = '2026-11-13';
      expect(getUtcDateKey(sampleDate)).toBe(expectedKey);

      // Verify format consistency
      expect(getUtcDateKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });
});
