import { createTestDb, TestDbContext } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';
import { AgentEngineController } from './agent-engine.controller';
import {
  assertLedgerInvariants,
  checkLedgerInvariants,
  formatInvariantReport,
} from '../../scripts/assert-ledger-invariants';
import { ExecutionMode } from '@prisma/client';

describe('Phase G1 — Ledger Correctness & Position Accounting', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  let user: any;
  let agent: any;
  let market: any;
  let service: any;
  let ledgerService: any;
  let controller: AgentEngineController;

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
    await prisma.agentStrategy.deleteMany({});
    await prisma.agentRiskConfig.deleteMany({});
    await prisma.agent.deleteMany({});
    await prisma.marketSnapshot.deleteMany({});
    await prisma.bookSnapshot.deleteMany({});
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
    controller = new AgentEngineController(service);
  });

  // Wire invariant checker into afterEach so any violation fails the test that caused it
  afterEach(async () => {
    await assertLedgerInvariants(prisma);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 1. Deterministic 2-Agent Market (Buyer + Seller, Fixed Book, No Live LLM)
  // ───────────────────────────────────────────────────────────────────────────
  it('runs deterministic buyer and seller fills against a fixed orderbook with balanced double-entry postings', async () => {
    jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Deterministic G1 rationale');

    // Create second agent (seller) owned by same user
    const sellerAgent = await prisma.agent.create({
      data: {
        name: 'Deterministic Seller Agent',
        slug: `g1-seller-${Date.now()}`,
        description: 'Seller agent for deterministic G1 test',
        ownerId: user.id,
        role: 'TRADING',
        specialty: 'MEAN_REVERSION',
        status: 'PAPER_TRADING',
        executionMode: ExecutionMode.PAPER,
      },
    });

    // Fixed book at 0.40 (400 mills) ask, 0.39 bid
    const entrySnapshot = {
      marketId: market.id,
      capturedAt: new Date(),
      staleAfterMs: 60000,
      bids: [{ priceMillis: 390, sizeMinor: 50000 }],
      asks: [{ priceMillis: 400, sizeMinor: 50000 }],
    };

    // Buyer agent buys $40.00 (100 shares @ 0.40) through runAgentCycle
    const buyCycle = await service.runAgentCycle(agent.id, user.id, 40, {
      proposalOverride: {
        marketId: market.id,
        action: 'BUY_YES',
        estimatedProbability: 0.70,
        confidence: 85.0,
        suggestedSizeMinor: 4000,
        snapshotInput: entrySnapshot,
      },
      feeBps: 0,
    });
    expect(buyCycle?.success).toBe(true);

    // Seller agent opens 50 shares @ 0.40 and sells 50 shares @ 0.60 via deterministic fills
    await service.applyFill({
      fillId: 'g1-det-seller-open',
      agentId: sellerAgent.id,
      marketId: market.id,
      userId: user.id,
      action: 'BUY_YES',
      sizeMinor: 2000,
      filledNotionalMinor: 2000,
      filledQtyMilli: 50000,
      priceMillis: 400,
      feeMinor: 0,
    });
    const sellerClose = await service.applyFill({
      fillId: 'g1-det-seller-sell',
      agentId: sellerAgent.id,
      marketId: market.id,
      userId: user.id,
      action: 'SELL_YES',
      sizeMinor: 3000,
      filledNotionalMinor: 3000,
      filledQtyMilli: 50000,
      priceMillis: 600,
      feeMinor: 0,
    });

    // Hand-computed expectations:
    // Buyer spent 4000 cents -> holds 100_000 qtyMilli @ 400 mills
    // Seller spent 2000 cents, sold for 3000 cents -> closed with +1000 cents realized PnL
    // Net user cash = 1,000,000 - 4000 - 2000 + 3000 = 997,000 cents
    expect(sellerClose.position.status).toBe('CLOSED');
    expect(sellerClose.realizedPnLMinor).toBe(1000);

    const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
    expect(await ledgerService.balanceOf(userCash.id)).toBe(997000);

    const report = await assertLedgerInvariants(prisma);
    console.log(formatInvariantReport(report));
    expect(report.passed).toBe(true);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Hand-Computed PnL: Buy 100 @ 0.40, Sell 50 @ 0.60, Mark 50 @ 0.55
  //    Expected Realized   = 50 * (0.60 - 0.40) = $10.00 (1000 cents)
  //    Expected Unrealized = 50 * (0.55 - 0.40) =  $7.50 ( 750 cents)
  // ───────────────────────────────────────────────────────────────────────────
  it('reconciles hand-computed realized ($10.00) and unrealized ($7.50) PnL to the cent in DB and API', async () => {
    // 1. Buy 100 shares (100,000 qtyMilli) @ 0.40 (400 mills) = 4,000 cents ($40.00)
    const buy = await service.applyFill({
      fillId: 'g1-pnl-buy-100-at-040',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'BUY_YES',
      sizeMinor: 4000,
      filledNotionalMinor: 4000,
      filledQtyMilli: 100000,
      priceMillis: 400,
      feeMinor: 0,
    });
    expect(buy.idempotentReplay).toBe(false);

    // 2. Sell 50 shares (50,000 qtyMilli) @ 0.60 (600 mills) = 3,000 cents ($30.00)
    const partialSell = await service.applyFill({
      fillId: 'g1-pnl-sell-50-at-060',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'SELL_YES',
      sizeMinor: 3000,
      filledNotionalMinor: 3000,
      filledQtyMilli: 50000,
      priceMillis: 600,
      feeMinor: 0,
    });
    expect(partialSell.idempotentReplay).toBe(false);

    // 3. Mark remaining 50 shares at 0.55 (550 mills)
    await service.markToMarket(buy.position.id, 550);

    // Assert directly against the DB (hardcoded hand-computed literals only)
    const dbPos = await prisma.position.findUnique({ where: { id: buy.position.id } });
    expect(dbPos).not.toBeNull();
    expect(dbPos.status).toBe('OPEN');
    expect(dbPos.qtyMilli).toBe(50000);
    expect(dbPos.costMinor).toBe(2000);
    expect(dbPos.averageEntryPriceMillis).toBe(400);
    expect(dbPos.currentPriceMillis).toBe(550);
    expect(dbPos.realizedPnLMinor).toBe(1000);   // $10.00
    expect(dbPos.unrealizedPnLMinor).toBe(750);  // $7.50

    // Verify ledger account balances directly against hand-computed literals
    const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
    const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
    const { pnl } = await ledgerService.ensurePlatformAccounts('USD');
    expect(await ledgerService.balanceOf(userCash.id)).toBe(999000); // 1,000,000 - 4,000 + 3,000
    expect(await ledgerService.balanceOf(agentCash.id)).toBe(2000);  // 4,000 - 2,000
    expect(await ledgerService.balanceOf(pnl.id)).toBe(1000);        // $10.00 realized profit

    // Assert against the GET /portfolio/positions API response + exact float == minor/100 parity
    const apiPositions = await controller.getPositions({ user: { sub: user.id } });
    const apiPos = apiPositions.find((p: any) => p.id === buy.position.id);
    expect(apiPos).toBeDefined();
    expect(apiPos!.qtyMilli).toBe(50000);
    expect(apiPos!.costMinor).toBe(2000);
    expect(apiPos!.realizedPnLMinor).toBe(1000);
    expect(apiPos!.realizedPnL).toBe(10);
    expect(apiPos!.realizedPnL).toBe(apiPos!.realizedPnLMinor / 100);
    expect(apiPos!.unrealizedPnLMinor).toBe(750);
    expect(apiPos!.unrealizedPnL).toBe(7.5);
    expect(apiPos!.unrealizedPnL).toBe(apiPos!.unrealizedPnLMinor / 100);
    expect(dbPos.realizedPnL).toBe(dbPos.realizedPnLMinor / 100);
    expect(dbPos.unrealizedPnL).toBe(dbPos.unrealizedPnLMinor / 100);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3b. Portfolio-Level Invariant [f] — Non-Canceling Cash & Realized PnL
  //     Scenario: buy 100 @ 0.40 (4000c), sell 100 @ 0.50 (5000c)
  //     Expected: netCashChange = +1000c == ledgerPnL = +1000c == posPnL = +1000c
  // ───────────────────────────────────────────────────────────────────────────
  it('proves portfolio-level invariant [f] with non-zero cash change and realized PnL (buy 100@0.40, sell 100@0.50)', async () => {
    const buy = await service.applyFill({
      fillId: 'g1-invf-buy-100-at-040',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'BUY_YES',
      sizeMinor: 4000,
      filledNotionalMinor: 4000,
      filledQtyMilli: 100000,
      priceMillis: 400,
      feeMinor: 0,
    });
    const sell = await service.applyFill({
      fillId: 'g1-invf-sell-100-at-050',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'SELL_YES',
      sizeMinor: 5000,
      filledNotionalMinor: 5000,
      filledQtyMilli: 100000,
      priceMillis: 500,
      feeMinor: 0,
    });

    expect(sell.position.status).toBe('CLOSED');
    expect(sell.realizedPnLMinor).toBe(1000);
    expect(sell.position.realizedPnL).toBe(10);
    expect(sell.position.realizedPnL).toBe(sell.position.realizedPnLMinor / 100);
    expect(sell.position.unrealizedPnL).toBe(0);
    expect(sell.position.unrealizedPnL).toBe(sell.position.unrealizedPnLMinor / 100);

    const report = await assertLedgerInvariants(prisma);
    expect(report.checks.f_portfolioConservation).toBe(true);
    expect(report.portfolio.treasuryBalanceMinor).toBe(1000000);
    expect(report.portfolio.clientCashBalanceMinor).toBe(1001000);
    expect(report.portfolio.netCashChangeMinor).toBe(1000);
    expect(report.portfolio.realizedPnlLedgerMinor).toBe(1000);
    expect(report.portfolio.positionsRealizedPnlMinor).toBe(1000);
    expect(report.portfolio.agentEscrowBalanceMinor).toBe(0);
    expect(report.portfolio.openPositionsCostBasisMinor).toBe(0);
    expect(buy.position.id).toBe(sell.position.id);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4a. Two-Lot Weighted-Average Cost Basis:
  //     Lot 1: buy 50 @ 0.30 ($15.00 = 1500c)
  //     Lot 2: buy 50 @ 0.50 ($25.00 = 2500c) -> 100 shares @ avg 0.40 ($40.00 = 4000c)
  //     Sell 60 @ 0.65 ($39.00 = 3900c):
  //       Released basis = 60/100 * 4000 = 2400c ($24.00)
  //       Realized PnL   = 3900 - 2400   = 1500c ($15.00)
  //       Remaining      = 40 shares @ avg 0.40, cost = 1600c ($16.00)
  //     Mark remaining 40 @ 0.55:
  //       Unrealized PnL = 40 * (0.55 - 0.40) = 600c ($6.00)
  // ───────────────────────────────────────────────────────────────────────────
  it('computes two-lot weighted-average basis release ($24.00) and realized PnL ($15.00) to the cent', async () => {
    const lot1 = await service.applyFill({
      fillId: 'g1-twolot-buy-50-at-030',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'BUY_YES',
      sizeMinor: 1500,
      filledNotionalMinor: 1500,
      filledQtyMilli: 50000,
      priceMillis: 300,
      feeMinor: 0,
    });
    const lot2 = await service.applyFill({
      fillId: 'g1-twolot-buy-50-at-050',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'BUY_YES',
      sizeMinor: 2500,
      filledNotionalMinor: 2500,
      filledQtyMilli: 50000,
      priceMillis: 500,
      feeMinor: 0,
    });
    expect(lot2.position.id).toBe(lot1.position.id);
    expect(lot2.position.qtyMilli).toBe(100000);
    expect(lot2.position.costMinor).toBe(4000);
    expect(lot2.position.averageEntryPriceMillis).toBe(400);

    const sell60 = await service.applyFill({
      fillId: 'g1-twolot-sell-60-at-065',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'SELL_YES',
      sizeMinor: 3900,
      filledNotionalMinor: 3900,
      filledQtyMilli: 60000,
      priceMillis: 650,
      feeMinor: 0,
    });

    expect(sell60.costBasisMinor).toBe(2400);    // $24.00 released basis
    expect(sell60.realizedPnLMinor).toBe(1500);  // $15.00 realized PnL

    await service.markToMarket(lot1.position.id, 550);

    const dbPos = await prisma.position.findUnique({ where: { id: lot1.position.id } });
    expect(dbPos.status).toBe('OPEN');
    expect(dbPos.qtyMilli).toBe(40000);
    expect(dbPos.costMinor).toBe(1600);
    expect(dbPos.averageEntryPriceMillis).toBe(400);
    expect(dbPos.realizedPnLMinor).toBe(1500);
    expect(dbPos.realizedPnL).toBe(15);
    expect(dbPos.realizedPnL).toBe(dbPos.realizedPnLMinor / 100);
    expect(dbPos.unrealizedPnLMinor).toBe(600);
    expect(dbPos.unrealizedPnL).toBe(6);
    expect(dbPos.unrealizedPnL).toBe(dbPos.unrealizedPnLMinor / 100);

    // Cross-check ledger balances against hand-computed literals
    const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
    const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
    const { pnl } = await ledgerService.ensurePlatformAccounts('USD');
    expect(await ledgerService.balanceOf(userCash.id)).toBe(999900); // 1,000,000 - 1500 - 2500 + 3900
    expect(await ledgerService.balanceOf(agentCash.id)).toBe(1600);  // 4000 - 2400
    expect(await ledgerService.balanceOf(pnl.id)).toBe(1500);        // $15.00

    // Cross-check read-time derived API response
    const apiPositions = await controller.getPositions({ user: { sub: user.id } });
    const apiPos = apiPositions.find((p: any) => p.id === lot1.position.id);
    expect(apiPos).toBeDefined();
    expect(apiPos!.realizedPnLMinor).toBe(1500);
    expect(apiPos!.realizedPnL).toBe(15);
    expect(apiPos!.unrealizedPnLMinor).toBe(600);
    expect(apiPos!.unrealizedPnL).toBe(6);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4b. Over-Sell Rejection:
  //     Sell 150 against a 100 position -> rejects with OVERSELL_REJECTED,
  //     leaves position/trades/ledger untouched, all invariants green.
  // ───────────────────────────────────────────────────────────────────────────
  it('rejects over-sell (150 against 100 position) with OVERSELL_REJECTED without breaking any invariant', async () => {
    const buy = await service.applyFill({
      fillId: 'g1-oversell-buy-100',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'BUY_YES',
      sizeMinor: 4000,
      filledNotionalMinor: 4000,
      filledQtyMilli: 100000,
      priceMillis: 400,
      feeMinor: 0,
    });

    await expect(
      service.applyFill({
        fillId: 'g1-oversell-sell-150',
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        action: 'SELL_YES',
        sizeMinor: 9000,
        filledNotionalMinor: 9000,
        filledQtyMilli: 150000,
        priceMillis: 600,
        feeMinor: 0,
      }),
    ).rejects.toThrow(/OVERSELL_REJECTED/);

    const dbPos = await prisma.position.findUnique({ where: { id: buy.position.id } });
    expect(dbPos.status).toBe('OPEN');
    expect(dbPos.qtyMilli).toBe(100000);
    expect(dbPos.costMinor).toBe(4000);
    expect(dbPos.realizedPnLMinor).toBe(0);
    expect(dbPos.realizedPnL).toBe(0);

    const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
    expect(trades).toHaveLength(1);

    const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
    const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
    const { pnl } = await ledgerService.ensurePlatformAccounts('USD');
    expect(await ledgerService.balanceOf(userCash.id)).toBe(996000);
    expect(await ledgerService.balanceOf(agentCash.id)).toBe(4000);
    expect(await ledgerService.balanceOf(pnl.id)).toBe(0);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Fill Idempotency & Net-to-Zero Closing
  // ───────────────────────────────────────────────────────────────────────────
  it('enforces fill idempotency on duplicate apply and closes cleanly with single realized PnL when fills net to zero', async () => {
    const buyPayload = {
      fillId: 'g1-idem-buy-fill-1',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'BUY_YES' as const,
      sizeMinor: 4000,
      filledNotionalMinor: 4000,
      filledQtyMilli: 100000,
      priceMillis: 400,
      feeMinor: 0,
    };

    // Apply the exact same BUY fill twice
    const first = await service.applyFill(buyPayload);
    const second = await service.applyFill(buyPayload);

    expect(first.idempotentReplay).toBe(false);
    expect(second.idempotentReplay).toBe(true);
    expect(second.trade.id).toBe(first.trade.id);

    // Assert: ONE trade, ONE position delta, ONE pair of postings
    const tradesAfterDup = await prisma.trade.findMany({ where: { agentId: agent.id } });
    expect(tradesAfterDup).toHaveLength(1);

    const posAfterDup = await prisma.position.findUnique({ where: { id: first.position.id } });
    expect(posAfterDup.qtyMilli).toBe(100000);
    expect(posAfterDup.costMinor).toBe(4000);

    const fillTxsAfterDup = await prisma.ledgerTransaction.findMany({
      where: { refType: 'TRADE_FILL' },
      include: { entries: true },
    });
    expect(fillTxsAfterDup).toHaveLength(1);
    expect(fillTxsAfterDup[0].entries).toHaveLength(2);

    // Now apply a SELL fill that nets the position to zero (sell 100 @ 0.60 = 6000 cents -> +2000 cents PnL)
    // and replay that SELL fill a second time to prove realized PnL lands exactly once
    const sellPayload = {
      fillId: 'g1-idem-sell-fill-1',
      agentId: agent.id,
      marketId: market.id,
      userId: user.id,
      action: 'SELL_YES' as const,
      sizeMinor: 6000,
      filledNotionalMinor: 6000,
      filledQtyMilli: 100000,
      priceMillis: 600,
      feeMinor: 0,
    };

    const closeFirst = await service.applyFill(sellPayload);
    const closeSecond = await service.applyFill(sellPayload);

    expect(closeFirst.idempotentReplay).toBe(false);
    expect(closeSecond.idempotentReplay).toBe(true);
    expect(closeSecond.trade.id).toBe(closeFirst.trade.id);

    const closedPos = await prisma.position.findUnique({ where: { id: first.position.id } });
    expect(closedPos.status).toBe('CLOSED');
    expect(closedPos.qtyMilli).toBe(0);
    expect(closedPos.costMinor).toBe(0);
    expect(closedPos.unrealizedPnLMinor).toBe(0);
    expect(closedPos.realizedPnLMinor).toBe(2000); // Landed ONCE (6000 - 4000 = 2000 cents)

    const allTrades = await prisma.trade.findMany({ where: { agentId: agent.id } });
    expect(allTrades).toHaveLength(2); // 1 buy + 1 sell

    const { pnl } = await ledgerService.ensurePlatformAccounts('USD');
    expect(await ledgerService.balanceOf(pnl.id)).toBe(2000);
    const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
    expect(await ledgerService.balanceOf(userCash.id)).toBe(1002000); // 1,000,000 + 2,000
    const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
    expect(await ledgerService.balanceOf(agentCash.id)).toBe(0);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Partial Failure — Invariant Checker Catches Orphan; Mongo Transaction Rolls Back
  // ───────────────────────────────────────────────────────────────────────────
  it('detects orphan trade via invariant checker on non-atomic write, and rolls back cleanly via Mongo transaction on mid-fill throw', async () => {
    // Part A: Prove invariant checker catches an orphan trade when a posting is missing
    const orphanTrade = await prisma.trade.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        fillId: 'simulated-non-atomic-orphan',
        action: 'BUY_YES',
        sizeMinor: 4000,
        filledNotionalMinor: 4000,
        priceMillis: 400,
        pnlMinor: 0,
        filledQtyMilli: 100000,
        fillVwapMillis: 400,
        feeMinor: 0,
        status: 'EXECUTED',
        executionMode: ExecutionMode.PAPER,
      },
    });

    const orphanReport = await checkLedgerInvariants(prisma);
    expect(orphanReport.passed).toBe(false);
    expect(orphanReport.checks.d_fillPostingBijection).toBe(false);
    expect(
      orphanReport.violations.some(
        (v) => v.code === 'D_FILL_POSTING_MISMATCH' && v.details?.tradeId === orphanTrade.id,
      ),
    ).toBe(true);

    // Clean up the simulated non-atomic orphan before proving the transactional fix
    await prisma.trade.delete({ where: { id: orphanTrade.id } });

    // Part B: Inject a throw BETWEEN the trade write and the posting write inside production applyFill
    const postSpy = jest
      .spyOn(ledgerService, 'postExecutionFill')
      .mockRejectedValueOnce(new Error('INJECTED_THROW_BETWEEN_TRADE_AND_POSTING'));

    await expect(
      service.applyFill({
        fillId: 'g1-tx-rollback-fill',
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        action: 'BUY_YES',
        sizeMinor: 4000,
        filledNotionalMinor: 4000,
        filledQtyMilli: 100000,
        priceMillis: 400,
        feeMinor: 0,
      }),
    ).rejects.toThrow('INJECTED_THROW_BETWEEN_TRADE_AND_POSTING');

    postSpy.mockRestore();

    // Verify MongoDB transaction rolled back BOTH Trade and Position completely (zero orphans!)
    const tradesAfterRollback = await prisma.trade.findMany({
      where: { fillId: 'g1-tx-rollback-fill' },
    });
    expect(tradesAfterRollback).toHaveLength(0);

    const openPositionsAfterRollback = await prisma.position.findMany({
      where: { agentId: agent.id },
    });
    expect(openPositionsAfterRollback).toHaveLength(0);

    const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
    expect(await ledgerService.balanceOf(userCash.id)).toBe(1000000);

    // Invariant checker MUST be 100% green after the rolled-back failure
    const postRollbackReport = await assertLedgerInvariants(prisma);
    expect(postRollbackReport.passed).toBe(true);
  });
});
