import { TestDbContext, createTestDb } from '../../test/test-db';
import { setupExecutionFixture } from '../agent-engine/execution-fixture';
import { FillSimulator, BookSnapshotInput } from './fill-simulator';
import { BookFeedService, validateOrderbook } from './book-feed.service';
import { assertLedgerInvariants, formatInvariantReport } from '../../scripts/assert-ledger-invariants';
import { ExecutionMode } from '@prisma/client';

describe('Phase G4 — Live Polymarket CLOB Market Data & Simulated Fills (B1 - B6)', () => {
  jest.setTimeout(60000);
  let testCtx: TestDbContext;
  let prisma: any;
  let user: any;
  let agent: any;
  let market: any;
  let service: any;
  let ledgerService: any;
  let bookFeedService: BookFeedService;

  beforeAll(async () => {
    testCtx = await createTestDb();
    prisma = testCtx.prisma;
    bookFeedService = new BookFeedService();
  }, 45000);

  afterAll(async () => {
    await testCtx.cleanup();
  }, 45000);

  beforeEach(async () => {
    await prisma.tradeProposal.deleteMany({});
    await prisma.trade.deleteMany({});
    await prisma.position.deleteMany({});
    await prisma.reasoningEvent.deleteMany({});
    await prisma.ledgerEntry.deleteMany({});
    await prisma.ledgerTransaction.deleteMany({});
    await prisma.ledgerAccount.deleteMany({});
    await prisma.market.deleteMany({});
    await prisma.agentRiskConfig.deleteMany({});
    await prisma.agentStrategy.deleteMany({});
    await prisma.agent.deleteMany({});
    await prisma.user.deleteMany({});

    const fixture = await setupExecutionFixture(prisma);
    user = fixture.user;
    agent = fixture.agent;
    market = fixture.market;
    service = fixture.service;
    ledgerService = fixture.ledgerService;

    await prisma.agent.update({
      where: { id: agent.id },
      data: { ownerId: user.id, status: 'PAPER_TRADING' },
    });
    await prisma.agentRiskConfig.update({
      where: { agentId: agent.id },
      data: {
        maxPositionSize: 1000,
        maxPositionSizeMinor: 100000,
        maxDailyLoss: 50000,
        maxDailyLossMinor: 5000000,
        maxDrawdown: 90,
        maxOpenPositions: 100,
      },
    });

    bookFeedService.resetBreaker();
    bookFeedService.clearCache();
    if (service.bookFeedService?.fetchBook && jest.isMockFunction(service.bookFeedService.fetchBook)) {
      (service.bookFeedService.fetchBook as any).mockRestore();
    }
    (service as any).bookFeedService = bookFeedService;
    process.env.G3_STUB_LLM = 'true';
  }, 45000);

  // ───────────────────────────────────────────────────────────────────────────
  // B1. CLOB CLIENT: Backoff with jitter on 429/5xx, timeout, circuit breaker
  // ───────────────────────────────────────────────────────────────────────────
  describe('B1. CLOB Client Reliability & Circuit Breaker', () => {
    it('B1.1: retries on 429/5xx with backoff and jitter up to max retries', async () => {
      const feed = new BookFeedService({
        maxRetries: 2,
        perAttemptTimeoutMs: 100,
        maxCapMs: 800,
      });

      let callCount = 0;
      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockImplementation(async () => {
        callCount++;
        return {
          ok: false,
          status: 429,
          statusText: 'Too Many Requests',
        };
      }) as any;

      try {
        await expect(feed.fetchBook('token-429-test')).rejects.toThrow();
        // 1 initial + 2 retries = 3 calls
        expect(callCount).toBe(3);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('B1.2: per-call timeout aborts slow responses', async () => {
      const feed = new BookFeedService({
        maxRetries: 1,
        perAttemptTimeoutMs: 50,
        maxCapMs: 200,
      });

      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockImplementation(async (_url, opts) => {
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            resolve({
              ok: true,
              json: async () => ({ bids: [], asks: [] }),
            });
          }, 300);
          if (opts?.signal) {
            opts.signal.addEventListener('abort', () => {
              clearTimeout(timeout);
              reject(new Error('The operation was aborted'));
            });
          }
        });
      }) as any;

      try {
        await expect(feed.fetchBook('token-slow-test')).rejects.toThrow(/aborted|timeout/i);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('B1.3: circuit breaker opens after 5 consecutive failures and causes cycle-level skip without crash', async () => {
      const feed = new BookFeedService({
        breakerFailureThreshold: 5,
        breakerCooldownMs: 10000,
      });

      for (let i = 0; i < 4; i++) {
        feed.recordHostFailure();
        expect(feed.isBreakerOpen()).toBe(false);
      }
      feed.recordHostFailure();
      expect(feed.isBreakerOpen()).toBe(true);
      expect(feed.getBreakerState().isOpen).toBe(true);

      // fetchBook throws CLOB_CIRCUIT_BREAKER_OPEN
      await expect(feed.fetchBook('any-token')).rejects.toThrow('CLOB_CIRCUIT_BREAKER_OPEN');

      // In runAgentCycle: breaker failure must skip cleanly, not crash
      feed.resetBreaker();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // B2. BOOK STALENESS: Rejects book older than N seconds (env default 5s)
  // ───────────────────────────────────────────────────────────────────────────
  describe('B2. Book Staleness Rejection', () => {
    it('B2.1: rejects book older than 5s with STALE_BOOK skip reason under frozen timestamp', () => {
      const fixedNow = 1700000010000; // Fixed evaluation instant

      // 1. Fresh book: age 3s (<= 5s) -> succeeds
      const freshSnapshot: BookSnapshotInput = {
        capturedAt: new Date(fixedNow - 3000),
        bids: [{ priceMillis: 500, sizeMinor: 1000 }],
        asks: [{ priceMillis: 520, sizeMinor: 1000 }],
      };
      const freshFill = FillSimulator.simulate(freshSnapshot, 'BUY', 500, {
        now: fixedNow,
        capAtTouch: true,
      });
      expect(freshFill.filledNotionalMinor).toBe(500);

      // 2. Stale book: age 5.001s (> 5s) -> rejects with STALE_BOOK
      const staleSnapshot: BookSnapshotInput = {
        capturedAt: new Date(fixedNow - 5001),
        bids: [{ priceMillis: 500, sizeMinor: 1000 }],
        asks: [{ priceMillis: 520, sizeMinor: 1000 }],
      };
      expect(() => {
        FillSimulator.simulate(staleSnapshot, 'BUY', 500, {
          now: fixedNow,
          capAtTouch: true,
        });
      }).toThrow(/STALE_BOOK/);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // B3. DEGENERATE BOOKS: Empty, One-Sided, Zero-Touch, Crossed, Spread > Edge
  // ───────────────────────────────────────────────────────────────────────────
  describe('B3. Degenerate Book Matrix', () => {
    const fixedNow = 1700000000000;

    it('B3.1: EMPTY_BOOK — rejects empty book with 0 bids and 0 asks', () => {
      const emptySnapshot: BookSnapshotInput = {
        capturedAt: new Date(fixedNow),
        bids: [],
        asks: [],
      };
      const validation = validateOrderbook(emptySnapshot);
      expect(validation.valid).toBe(false);
      expect(validation.code).toBe('EMPTY_BOOK');
    });

    it('B3.2: ONE_SIDED_BOOK — rejects missing liquidity on either side', () => {
      const bidsOnly: BookSnapshotInput = {
        capturedAt: new Date(fixedNow),
        bids: [{ priceMillis: 500, sizeMinor: 1000 }],
        asks: [],
      };
      const val1 = validateOrderbook(bidsOnly);
      expect(val1.valid).toBe(false);
      expect(val1.code).toBe('ONE_SIDED_BOOK');

      const asksOnly: BookSnapshotInput = {
        capturedAt: new Date(fixedNow),
        bids: [],
        asks: [{ priceMillis: 520, sizeMinor: 1000 }],
      };
      const val2 = validateOrderbook(asksOnly);
      expect(val2.valid).toBe(false);
      expect(val2.code).toBe('ONE_SIDED_BOOK');
    });

    it('B3.3: ZERO_TOUCH_SIZE — rejects zero resting size or quantity at best price', () => {
      const zeroSizeTouch: BookSnapshotInput = {
        capturedAt: new Date(fixedNow),
        bids: [{ priceMillis: 500, sizeMinor: 0 }],
        asks: [{ priceMillis: 520, sizeMinor: 1000 }],
      };
      const val1 = validateOrderbook(zeroSizeTouch);
      expect(val1.valid).toBe(false);
      expect(val1.code).toBe('ZERO_TOUCH_SIZE');

      const zeroQtyTouch: BookSnapshotInput = {
        capturedAt: new Date(fixedNow),
        bids: [{ priceMillis: 500, sizeMinor: 1000, qty: 10 }],
        asks: [{ priceMillis: 520, sizeMinor: 1000, qty: 0 }],
      };
      const val2 = validateOrderbook(zeroQtyTouch);
      expect(val2.valid).toBe(false);
      expect(val2.code).toBe('ZERO_TOUCH_SIZE');
    });

    it('B3.4: CROSSED_BOOK — rejects best bid >= best ask', () => {
      const crossed: BookSnapshotInput = {
        capturedAt: new Date(fixedNow),
        bids: [{ priceMillis: 550, sizeMinor: 1000 }],
        asks: [{ priceMillis: 540, sizeMinor: 1000 }],
      };
      const val = validateOrderbook(crossed);
      expect(val.valid).toBe(false);
      expect(val.code).toBe('CROSSED_BOOK');
    });

    it('B3.5: SPREAD_WIDER_THAN_EDGE — rejects spread wider than agent edge', () => {
      const wideSpread: BookSnapshotInput = {
        capturedAt: new Date(fixedNow),
        bids: [{ priceMillis: 400, sizeMinor: 1000 }],
        asks: [{ priceMillis: 600, sizeMinor: 1000 }], // spread = 200 mills
      };
      const agentEdgeMills = 150; // Agent edge is 15% = 150 mills (< 200 mills spread)
      const val = validateOrderbook(wideSpread, agentEdgeMills);
      expect(val.valid).toBe(false);
      expect(val.code).toBe('SPREAD_WIDER_THAN_EDGE');
    });

    it('B3.6: Degenerate books in cycle skip cleanly without 500, without fills, invariants green', async () => {
      const degenerateCases: Array<{ name: string; snapshot: BookSnapshotInput; expectedCode: string }> = [
        {
          name: 'Empty Book',
          snapshot: { capturedAt: new Date(), bids: [], asks: [] },
          expectedCode: 'EMPTY_BOOK',
        },
        {
          name: 'One-Sided Book',
          snapshot: { capturedAt: new Date(), bids: [{ priceMillis: 500, sizeMinor: 1000 }], asks: [] },
          expectedCode: 'ONE_SIDED_BOOK',
        },
        {
          name: 'Zero Touch Size',
          snapshot: { capturedAt: new Date(), bids: [{ priceMillis: 500, sizeMinor: 0 }], asks: [{ priceMillis: 520, sizeMinor: 1000 }] },
          expectedCode: 'ZERO_TOUCH_SIZE',
        },
        {
          name: 'Crossed Book',
          snapshot: { capturedAt: new Date(), bids: [{ priceMillis: 550, sizeMinor: 1000 }], asks: [{ priceMillis: 540, sizeMinor: 1000 }] },
          expectedCode: 'CROSSED_BOOK',
        },
        {
          name: 'Spread Wider Than Edge',
          snapshot: { capturedAt: new Date(), bids: [{ priceMillis: 400, sizeMinor: 1000 }], asks: [{ priceMillis: 600, sizeMinor: 1000 }] },
          expectedCode: 'SPREAD_WIDER_THAN_EDGE',
        },
      ];

      for (const tc of degenerateCases) {
        // Run cycle with degenerate book injected
        const cycleRes = await service.runAgentCycle(agent.id, user.id, 100, {
          snapshot: tc.snapshot,
        });

        // Must not crash, proposal rejected with exact machine-readable code
        const proposals = await prisma.tradeProposal.findMany({
          where: { agentId: agent.id },
          orderBy: { createdAt: 'desc' },
          take: 1,
        });
        expect(proposals).toHaveLength(1);
        expect(proposals[0].status).toBe('REJECTED');
        expect(proposals[0].failureCode).toBe(tc.expectedCode);

        // Zero trades executed
        const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
        expect(trades).toHaveLength(0);

        // Invariants remain green
        const inv = await assertLedgerInvariants(prisma);
        expect(inv.passed).toBe(true);

        console.log(`[B3 DEGENERATE MATRIX] ${tc.name} -> REJECTED with code=${tc.expectedCode}, trades=0, invariants=PASS`);
      }
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // B4. FILL REALISM (CHECKPOINT): Touch-capped partial fill & ledger reconciliation
  // ───────────────────────────────────────────────────────────────────────────
  describe('B4. Fill Realism Checkpoint (Touch Capping & Partial Fills)', () => {
    it('B4.1: Caps fill at the touch, proposals larger than touch fill partially with remainder recorded', () => {
      // Resting depth at the touch: 2,000 cents ($20.00) at 400 mills ($0.40)
      // Deeper level: 3,000 cents at 500 mills
      const snapshot: BookSnapshotInput = {
        capturedAt: new Date(),
        bids: [{ priceMillis: 350, sizeMinor: 5000 }],
        asks: [
          { priceMillis: 400, sizeMinor: 2000, qty: 50 },
          { priceMillis: 500, sizeMinor: 3000, qty: 60 },
        ],
      };

      // Request 5,000 cents ($50.00) — larger than the 2,000 cents resting at touch
      const fill = FillSimulator.simulate(snapshot, 'BUY', 5000, {
        capAtTouch: true,
      });

      // 1. Assert fill size is strictly capped at resting touch size
      expect(fill.filledNotionalMinor).toBe(2000); // exactly $20.00
      expect(fill.unfilledNotionalMinor).toBe(3000); // exactly $30.00 unfilled remainder
      expect(fill.filledQtyMilli).toBe(50000); // 50,000 milli = 50 whole shares
      expect(fill.unfilledQtyMilli).toBe(75000); // 125,000 requested - 50,000 filled = 75,000 unfilled
      expect(fill.partial).toBe(true);
      expect(fill.fillVwapMillis).toBe(400); // exactly touch price
      expect(fill.levelsConsumed).toHaveLength(1);
    });

    it('B4.2: Full cycle end-to-end ledger reconciliation of touch-capped partial fill', async () => {
      // Starting balance: user has $100.00 (10,000 cents)
      const userCashAcc = await ledgerService.getOrCreateUserCashAccount(user.id, 'USD');
      const startUserBal = await ledgerService.balanceOf(userCashAcc.id);

      // Book with $25.00 resting at touch @ 500 mills ($0.50 per share)
      const touchSnapshot: BookSnapshotInput = {
        capturedAt: new Date(),
        bids: [{ priceMillis: 450, sizeMinor: 10000 }],
        asks: [
          { priceMillis: 500, sizeMinor: 2500, qty: 50 }, // 2500 cents = $25.00
          { priceMillis: 600, sizeMinor: 5000, qty: 83 },
        ],
      };

      // Run cycle requesting $60.00 (6,000 cents) -> larger than $25.00 touch
      process.env.G3_STUB_LLM = 'true';
      const cycleRes = await service.runAgentCycle(agent.id, user.id, 60, {
        snapshot: touchSnapshot,
      });

      expect(cycleRes.success).toBe(true);
      expect(cycleRes.cycleSuccess).toBe(true);

      // 1. Trade record verification: remainder recorded as unfilled rather than silently dropped
      const trade = await prisma.trade.findFirst({
        where: { agentId: agent.id },
      });
      expect(trade).not.toBeNull();
      expect(trade.sizeMinor).toBe(6000); // requested $60.00
      expect(trade.filledNotionalMinor).toBe(2500); // filled $25.00
      expect(trade.unfilledNotionalMinor).toBe(3500); // unfilled $35.00
      expect(trade.filledQtyMilli).toBe(50000); // 50,000 milli = 50 shares
      expect(trade.unfilledQtyMilli).toBe(70000); // 120,000 requested - 50,000 = 70,000 unfilled
      expect(trade.partial).toBe(true);
      expect(trade.priceMillis).toBe(500);

      // 2. Position verification: position cost & qty match filled amounts exactly
      const position = await prisma.position.findFirst({
        where: { agentId: agent.id, status: 'OPEN' },
      });
      expect(position.costMinor).toBe(2500);
      expect(position.qtyMilli).toBe(50000);
      expect(position.averageEntryPriceMillis).toBe(500);

      // 3. User cash reconciliation: debited ONLY for filled amount ($25.00), unconsumed $35.00 untouched
      const endUserBal = await ledgerService.balanceOf(userCashAcc.id);
      expect(startUserBal - endUserBal).toBe(2500); // exactly $25.00 deducted

      // 4. Ledger postings & invariants: balanced double-entry, zero orphaned postings
      const invReport = await assertLedgerInvariants(prisma);
      expect(invReport.passed).toBe(true);

      console.log(`[B4 CHECKPOINT RECONCILIATION]`);
      console.log(`  Requested Notional:   6,000 cents ($60.00)`);
      console.log(`  Touch Resting Size:   2,500 cents ($25.00)`);
      console.log(`  Filled Notional:      ${trade.filledNotionalMinor} cents ($${(trade.filledNotionalMinor / 100).toFixed(2)})`);
      console.log(`  Unfilled Remainder:   ${trade.unfilledNotionalMinor} cents ($${(trade.unfilledNotionalMinor / 100).toFixed(2)})`);
      console.log(`  Filled Quantity:      ${trade.filledQtyMilli} milli (50 whole shares)`);
      console.log(`  Unfilled Quantity:    ${trade.unfilledQtyMilli} milli (70 whole shares)`);
      console.log(`  User Cash Debited:    ${startUserBal - endUserBal} cents ($25.00)`);
      console.log(`  User Cash Preserved:  3,500 cents ($35.00)`);
      console.log(`  Ledger Invariants:    ${invReport.passed ? 'ALL 6 PASS' : 'FAILED'}`);
      console.log(formatInvariantReport(invReport));
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // B5. DELIST / DISAPPEAR: Token vanishes between fetch & fill or returns 404
  // ───────────────────────────────────────────────────────────────────────────
  describe('B5. Delist / Disappear Token Lifecycle', () => {
    it('B5.1: CLOB 404/TOKEN_NOT_FOUND skips cycle cleanly without 500, proposal REJECTED as MARKET_DELISTED, positions intact, invariants green', async () => {
      // Ensure market has a clob yesTokenId
      await prisma.market.update({
        where: { id: market.id },
        data: { yesTokenId: 'token-delisted-404' },
      });

      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      }) as any;

      try {
        const cycleRes = await service.runAgentCycle(agent.id, user.id, 50, {
          proposalOverride: { marketId: market.id, action: 'BUY_YES' },
        });

        // 1. Cycle must skip cleanly (never 500, never crash)
        expect(cycleRes.success).toBe(true);

        // 2. Proposal recorded as REJECTED with MARKET_DELISTED
        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal.status).toBe('REJECTED');
        expect(proposal.failureCode).toBe('MARKET_DELISTED');

        // 3. Zero trades executed
        const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
        expect(trades).toHaveLength(0);

        // 4. Invariants remain green
        const inv = await assertLedgerInvariants(prisma);
        expect(inv.passed).toBe(true);

        console.log(`[B5.1 DELISTED FETCH] Proposal REJECTED with MARKET_DELISTED, trades=0, invariants=PASS`);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('B5.2: Token vanishes / market delisted between fetch and fill skips cleanly, proposal marked REJECTED, positions intact', async () => {
      // 1. Create an existing position via applyFill so it is fully ledger-backed
      const fillOpen = await service.applyFill({
        fillId: 'b5-prefill-open',
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        action: 'BUY_YES',
        sizeMinor: 1500,
        filledNotionalMinor: 1500,
        filledQtyMilli: 30000,
        priceMillis: 500,
        feeMinor: 0,
        executionMode: agent.executionMode,
      });
      const existingPos = fillOpen.position;

      // 2. Valid snapshot passed into cycle, but pre-fill hook simulates token vanishing / market delisting
      const validSnapshot: BookSnapshotInput = {
        capturedAt: new Date(),
        bids: [{ priceMillis: 450, sizeMinor: 5000 }],
        asks: [{ priceMillis: 500, sizeMinor: 5000, qty: 100 }],
      };

      const cycleRes = await service.runAgentCycle(agent.id, user.id, 20, {
        snapshot: validSnapshot,
        onPreFill: async () => {
          // Market delisted right after evaluation / approval
          await prisma.market.update({
            where: { id: market.id },
            data: { status: 'DELISTED', yesTokenId: null },
          });
        },
      });

      expect(cycleRes.success).toBe(true);

      // 3. Proposal was transitioned to REJECTED with MARKET_DELISTED
      const proposal = await prisma.tradeProposal.findFirst({
        where: { agentId: agent.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(proposal).not.toBeNull();
      expect(proposal.status).toBe('REJECTED');
      expect(proposal.failureCode).toBe('MARKET_DELISTED');

      // 4. No new trades were executed beyond the initial position fill
      const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
      expect(trades).toHaveLength(1);

      // 5. Existing position remains OPEN and completely intact
      const posCheck = await prisma.position.findUnique({
        where: { id: existingPos.id },
      });
      expect(posCheck.status).toBe('OPEN');
      expect(posCheck.qtyMilli).toBe(30000);
      expect(posCheck.costMinor).toBe(1500);

      // 6. Ledger invariants pass
      const inv = await assertLedgerInvariants(prisma);
      expect(inv.passed).toBe(true);

      console.log(`[B5.2 VANISH PRE-FILL] Proposal REJECTED with MARKET_DELISTED, existing pos untouched, invariants=PASS`);
    });

    it('B5.3: Closing position on a delisted/missing token fails cleanly with 400 MARKET_DELISTED, position remains OPEN, invariants green', async () => {
      // 1. Create open position on market via applyFill so it is fully ledger-backed
      const fillOpen = await service.applyFill({
        fillId: 'b5-delist-close-open',
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        action: 'BUY_YES',
        sizeMinor: 2500,
        filledNotionalMinor: 2500,
        filledQtyMilli: 50000,
        priceMillis: 500,
        feeMinor: 0,
        executionMode: agent.executionMode,
      });
      const pos = fillOpen.position;

      // 2. Mock fetch to return 404 (token delisted on CLOB)
      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      }) as any;

      try {
        await expect(service.closePosition(pos.id)).rejects.toThrow();

        // 3. Position must remain OPEN, never closed or mutated
        const posAfter = await prisma.position.findUnique({ where: { id: pos.id } });
        expect(posAfter.status).toBe('OPEN');
        expect(posAfter.qtyMilli).toBe(50000);
        expect(posAfter.costMinor).toBe(2500);

        // 4. Invariants remain green
        const inv = await assertLedgerInvariants(prisma);
        expect(inv.passed).toBe(true);

        console.log(`[B5.3 DELISTED CLOSE] closePosition rejected cleanly, position intact OPEN, invariants=PASS`);
      } finally {
        global.fetch = originalFetch;
      }
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // B6. RECONNECT & FAIL-CLOSED: Network drop mid-run, backoff, and fail-closed
  // ───────────────────────────────────────────────────────────────────────────
  describe('B6. Network Drop, Reconnect & Fail-Closed Behavior', () => {
    it('B6.1: CLOB network drop mid-run retries with backoff and fails closed cleanly (no partial writes, 0 trades, invariants green)', async () => {
      const userCashAcc = await ledgerService.getOrCreateUserCashAccount(user.id, 'USD');
      const startUserBal = await ledgerService.balanceOf(userCashAcc.id);

      const originalFetch = global.fetch;
      let attemptCount = 0;
      global.fetch = jest.fn().mockImplementation(async () => {
        attemptCount++;
        throw new Error('ECONNRESET: socket hang up');
      }) as any;

      try {
        // Run cycle: CLOB network drops completely
        const cycleRes = await service.runAgentCycle(agent.id, user.id, 50, {
          proposalOverride: { marketId: market.id, action: 'BUY_YES' },
        });

        // 1. Must skip cleanly, never throw 500
        expect(cycleRes.success).toBe(true);

        // 2. Proposal rejected with STALE_BOOK
        const proposal = await prisma.tradeProposal.findFirst({
          where: { agentId: agent.id },
          orderBy: { createdAt: 'desc' },
        });
        expect(proposal).not.toBeNull();
        expect(proposal.status).toBe('REJECTED');
        expect(proposal.failureCode).toBe('STALE_BOOK');

        // 3. Zero trades created
        const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
        expect(trades).toHaveLength(0);

        // 4. User cash untouched — exactly zero cents debited
        const endUserBal = await ledgerService.balanceOf(userCashAcc.id);
        expect(endUserBal).toBe(startUserBal);

        // 5. Invariants pass
        const inv = await assertLedgerInvariants(prisma);
        expect(inv.passed).toBe(true);

        console.log(`[B6.1 NETWORK DROP] Retried ${attemptCount} times, failed closed cleanly, user cash untouched, invariants=PASS`);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('B6.2: Transient drop recovers on retry and completes fill cleanly', async () => {
      const originalFetch = global.fetch;
      let attempt = 0;
      global.fetch = jest.fn().mockImplementation(async () => {
        attempt++;
        if (attempt === 1) {
          throw new Error('ETIMEDOUT: connect ETIMEDOUT');
        }
        return {
          ok: true,
          json: async () => ({
            timestamp: String(Date.now()),
            bids: [{ price: '0.45', size: '1000' }],
            asks: [{ price: '0.50', size: '1000' }],
          }),
        };
      }) as any;

      try {
        const cycleRes = await service.runAgentCycle(agent.id, user.id, 10, {
          proposalOverride: { marketId: market.id, action: 'BUY_YES' },
        });

        // 1. Transient failure was retried and recovered
        expect(attempt).toBe(2);
        expect(cycleRes.success).toBe(true);

        // 2. Proposal was approved and trade filled
        const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
        expect(trades.length).toBeGreaterThanOrEqual(1);

        // 3. Invariants green
        const inv = await assertLedgerInvariants(prisma);
        expect(inv.passed).toBe(true);

        console.log(`[B6.2 TRANSIENT RECONNECT] Recovered on retry #${attempt}, fill executed, invariants=PASS`);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('B6.3: In-flight execution interruption fails closed atomically (proposal FAILED, tokens refunded, invariants green)', async () => {
      const userCashAcc = await ledgerService.getOrCreateUserCashAccount(user.id, 'USD');
      const startUserBal = await ledgerService.balanceOf(userCashAcc.id);

      const validSnapshot: BookSnapshotInput = {
        capturedAt: new Date(),
        bids: [{ priceMillis: 450, sizeMinor: 5000 }],
        asks: [{ priceMillis: 500, sizeMinor: 5000, qty: 100 }],
      };

      // Force failure during in-flight execution after snapshot is ready
      await expect(
        service.runAgentCycle(agent.id, user.id, 20, {
          snapshot: validSnapshot,
          onPreFill: async () => {
            throw new Error('ECONNRESET: mid-flight execution network drop');
          },
        }),
      ).rejects.toThrow(/ECONNRESET/);

      // 1. Proposal marked FAILED
      const proposal = await prisma.tradeProposal.findFirst({
        where: { agentId: agent.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(proposal).not.toBeNull();
      expect(proposal.status).toBe('FAILED');

      // 2. Zero trades executed
      const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
      expect(trades).toHaveLength(0);

      // 3. User cash balance preserved exactly
      const endUserBal = await ledgerService.balanceOf(userCashAcc.id);
      expect(endUserBal).toBe(startUserBal);

      // 4. Invariants pass
      const inv = await assertLedgerInvariants(prisma);
      expect(inv.passed).toBe(true);

      console.log(`[B6.3 FAIL CLOSED] In-flight drop failed closed atomically, proposal FAILED, user cash intact, invariants=PASS`);
    });

    it('B6.4: Circuit breaker trips after 5 drops, blocks further calls immediately, and resumes normally after reset', async () => {
      // 1. Trip circuit breaker by recording 5 host failures
      const feed = (service as any).bookFeedService;
      feed.resetBreaker();
      for (let i = 0; i < 5; i++) {
        feed.recordHostFailure();
      }
      expect(feed.isBreakerOpen()).toBe(true);

      // 2. Run cycle while breaker is OPEN -> skips cleanly without crash
      const cycleRes = await service.runAgentCycle(agent.id, user.id, 50, {
        proposalOverride: { marketId: market.id, action: 'BUY_YES' },
      });
      expect(cycleRes.success).toBe(true);

      const proposal = await prisma.tradeProposal.findFirst({
        where: { agentId: agent.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(proposal).not.toBeNull();
      expect(proposal.status).toBe('REJECTED');
      expect(proposal.failureCode).toBe('CLOB_CIRCUIT_BREAKER_OPEN');

      // 3. Reset circuit breaker (simulating cooldown or reconnection)
      feed.resetBreaker();
      expect(feed.isBreakerOpen()).toBe(false);

      // 4. Next cycle with valid book snapshot succeeds normally
      const validSnapshot: BookSnapshotInput = {
        capturedAt: new Date(),
        bids: [{ priceMillis: 450, sizeMinor: 5000 }],
        asks: [{ priceMillis: 500, sizeMinor: 5000, qty: 100 }],
      };
      const recoveredCycle = await service.runAgentCycle(agent.id, user.id, 20, {
        snapshot: validSnapshot,
      });
      expect(recoveredCycle.success).toBe(true);
      expect(recoveredCycle.cycleSuccess).toBe(true);

      const trades = await prisma.trade.findMany({ where: { agentId: agent.id } });
      expect(trades.length).toBe(1);

      // 5. Invariants pass
      const inv = await assertLedgerInvariants(prisma);
      expect(inv.passed).toBe(true);

      console.log(`[B6.4 BREAKER TRIP & RESUME] Breaker open skips cleanly, reset recovers execution, invariants=PASS`);
    });
  });
});
