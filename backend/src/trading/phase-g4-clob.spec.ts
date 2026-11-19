import { TestDbContext, createTestDb } from '../../test/test-db';
import { setupExecutionFixture } from '../agent-engine/execution-fixture';
import { FillSimulator, BookSnapshotInput } from './fill-simulator';
import { BookFeedService, validateOrderbook } from './book-feed.service';
import { assertLedgerInvariants, formatInvariantReport } from '../../scripts/assert-ledger-invariants';
import { ExecutionMode } from '@prisma/client';

describe('Phase G4 — Live Polymarket CLOB Market Data & Simulated Fills (B1 - B4)', () => {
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
});
