import { createTestDb, TestDbContext } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';
import { assertLedgerInvariants } from '../../scripts/assert-ledger-invariants';

describe('Execution Service — Fill & Close Paths', () => {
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

  afterEach(async () => {
    await assertLedgerInvariants(prisma);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Fill Path, Cost Minor & Size Splitting
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Fill Path & Cost Minor', () => {
    it('executes fill, posts cash from filledNotionalMinor, and records costMinor from the same value', async () => {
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

      expect(position!.costMinor).toBe(trade!.filledNotionalMinor);
      expect(position!.costMinor).toBe(10000);
      expect(trade!.filledNotionalMinor).toBe(10000);
      expect(trade!.sizeMinor).toBe(10000);
      expect(trade!.filledNotionalMinor <= trade!.sizeMinor).toBe(true);

      const derivedAvgCost = Math.round((position!.costMinor * 10000) / position!.qtyMilli);
      expect(position!.averageEntryPriceMillis).toBe(derivedAvgCost);
      expect(position!.averageEntryPriceMillis).toBe(650);

      const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
      const userBal = await ledgerService.balanceOf(userCash.id);
      expect(userBal).toBe(1000000 - 10000);
    });

    it('splits Trade.sizeMinor from filledNotionalMinor and proves partial fill leaves sizeMinor unchanged', async () => {
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Partial fill rationale');

      const partialSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 640, sizeMinor: 50000 }],
        asks: [{ priceMillis: 650, sizeMinor: 4000 }],
      };

      const result = await service.runAgentCycle(agent.id, user.id, 100, {
        proposalOverride: {
          marketId: market.id,
          action: 'BUY_YES',
          estimatedProbability: 0.85,
          confidence: 85.0,
          suggestedSizeMinor: 10000,
          snapshotInput: partialSnapshot,
        },
      });
      expect(result?.success).toBe(true);

      const trade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(trade).not.toBeNull();
      expect(trade!.sizeMinor).toBe(10000);
      expect(trade!.filledNotionalMinor).toBe(4000);
      expect(trade!.filledNotionalMinor <= trade!.sizeMinor).toBe(true);
      expect(trade!.partial).toBe(true);

      const position = await prisma.position.findFirst({
        where: { agentId: agent.id, marketId: market.id, status: 'OPEN' },
      });
      expect(position!.costMinor).toBe(4000);
      expect(position!.costMinor).toBe(trade!.filledNotionalMinor);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Close Path & Exact Realized PnL
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Close Path & Realized PnL', () => {
    it('open then close at a higher price yields exact positive realized PnL (+1500 cents)', async () => {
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
          status: 'OPEN',
        },
      });

      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
      const { treasury } = await ledgerService.ensurePlatformAccounts();
      await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

      const closeSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 800, sizeMinor: 10000 }],
        asks: [{ priceMillis: 810, sizeMinor: 10000 }],
      };

      const closeResult = await service.closePosition(position.id, {
        snapshot: closeSnapshot,
        feeBps: 0,
      });

      expect(closeResult.success).toBe(true);
      expect(closeResult.proceedsMinor).toBe(8000);
      expect(closeResult.costBasisMinor).toBe(6500);
      expect(closeResult.feeMinor).toBe(0);
      expect(closeResult.realizedPnLMinor).toBe(1500);

      const reloaded = await prisma.position.findUnique({ where: { id: position.id } });
      expect(reloaded!.status).toBe('CLOSED');
      expect(reloaded!.realizedPnLMinor).toBe(1500);
      expect(reloaded!.costMinor).toBe(0);
      expect(reloaded!.qtyMilli).toBe(0);

      const closeTrade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id, action: 'SELL_YES' },
      });
      expect(closeTrade).not.toBeNull();
      expect(closeTrade!.pnlMinor).toBe(1500);
      expect(closeTrade!.sizeMinor).toBe(8000);

      const updatedAgent = await prisma.agent.findUnique({ where: { id: agent.id } });
      expect(updatedAgent!.totalProfitMinor).toBe(1500);

      const { treasury: tProfit, pnl: pProfit } = await ledgerService.ensurePlatformAccounts('USD');
      const treasuryBal = await ledgerService.balanceOf(tProfit.id);
      const pnlBal = await ledgerService.balanceOf(pProfit.id);
      const totalClientLiability = await ledgerService.totalClientLiability('USD');
      expect(treasuryBal + pnlBal).toBe(totalClientLiability);
    });

    it('open then close at a lower price yields exact negative realized PnL (-1500 cents)', async () => {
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
          status: 'OPEN',
        },
      });

      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
      const { treasury } = await ledgerService.ensurePlatformAccounts();
      await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

      const closeSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 500, sizeMinor: 10000 }],
        asks: [{ priceMillis: 510, sizeMinor: 10000 }],
      };

      const closeResult = await service.closePosition(position.id, {
        snapshot: closeSnapshot,
        feeBps: 0,
      });

      expect(closeResult.success).toBe(true);
      expect(closeResult.proceedsMinor).toBe(5000);
      expect(closeResult.costBasisMinor).toBe(6500);
      expect(closeResult.feeMinor).toBe(0);
      expect(closeResult.realizedPnLMinor).toBe(-1500);

      const reloaded = await prisma.position.findUnique({ where: { id: position.id } });
      expect(reloaded!.status).toBe('CLOSED');
      expect(reloaded!.realizedPnLMinor).toBe(-1500);
      expect(reloaded!.costMinor).toBe(0);
      expect(reloaded!.qtyMilli).toBe(0);

      const closeTrade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id, action: 'SELL_YES' },
      });
      expect(closeTrade).not.toBeNull();
      expect(closeTrade!.pnlMinor).toBe(-1500);
      expect(closeTrade!.sizeMinor).toBe(5000);
      expect(closeTrade!.filledNotionalMinor).toBe(5000);
      expect(closeTrade!.filledNotionalMinor <= closeTrade!.sizeMinor).toBe(true);

      const updatedAgent = await prisma.agent.findUnique({ where: { id: agent.id } });
      expect(updatedAgent!.totalProfitMinor).toBe(-1500);

      const { treasury: tLoss, pnl: pLoss } = await ledgerService.ensurePlatformAccounts('USD');
      const tBal = await ledgerService.balanceOf(tLoss.id);
      const pBal = await ledgerService.balanceOf(pLoss.id);
      const totalClientLiability = await ledgerService.totalClientLiability('USD');
      expect(tBal + pBal).toBe(totalClientLiability);
    });
  });
});

