import * as fs from 'fs';
import * as path from 'path';
import { BookFeedService } from './book-feed.service';
import { withTestDb } from '../../test/test-db';
import { setupExecutionFixture } from '../agent-engine/execution-fixture';
import { FillSimulator } from './fill-simulator';
import { QuantService } from './quant.service';

describe('BookFeedService & Phase 3.1 / 3.1a Requirements', () => {
  let feedService: BookFeedService;

  beforeEach(() => {
    feedService = new BookFeedService({
      cacheTtlMs: 10_000,
      perAttemptTimeoutMs: 100,
      maxCapMs: 400,
      maxRetries: 2,
      breakerFailureThreshold: 5,
      breakerCooldownMs: 30_000,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('Requirement 4 (3.1): Two calls inside 10s hit the feed once (spy)', async () => {
    const mockBookPayload = {
      market: '0x123',
      asset_id: 'token-abc',
      bids: [{ price: '0.64', size: '1000' }],
      asks: [{ price: '0.65', size: '1000' }],
    };

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async () => {
      return {
        ok: true,
        json: async () => mockBookPayload,
      } as any;
    });

    const book1 = await feedService.fetchBook('token-abc');
    expect(book1.bids[0].priceMillis).toBe(640);
    expect(book1.asks[0].priceMillis).toBe(650);
    expect(book1.bids[0].qty).toBe(1000);
    expect(book1.asks[0].qty).toBe(1000);

    // Second call within 10s
    const book2 = await feedService.fetchBook('token-abc');
    expect(book2).toEqual(book1);

    // Spy confirms network feed was called exactly once!
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('Requirement 1 (3.1): Timeout -> retries -> breaker opens at 5 -> STALE_BOOK persisted', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service } = await setupExecutionFixture(prisma);
      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Quant reasoning');

      // Make feedService fail with timeouts
      const customFeedService = new BookFeedService({
        cacheTtlMs: 10_000,
        perAttemptTimeoutMs: 10,
        maxCapMs: 50,
        maxRetries: 1,
        breakerFailureThreshold: 5,
      });

      jest.spyOn(global, 'fetch').mockImplementation(async () => {
        throw new Error('Timeout fetching CLOB book');
      });

      // Fail 4 times — breaker should still be closed
      for (let i = 0; i < 4; i++) {
        await expect(customFeedService.fetchBook('token-fail')).rejects.toThrow('STALE_BOOK');
        expect(customFeedService.isBreakerOpen()).toBe(false);
      }

      // 5th failure — breaker opens!
      await expect(customFeedService.fetchBook('token-fail')).rejects.toThrow('STALE_BOOK');
      expect(customFeedService.isBreakerOpen()).toBe(true);

      // Now attach this breaker-opened service to the agent engine service
      (service as any).bookFeedService = customFeedService;

      // Run cycle — should catch open breaker and persist STALE_BOOK rejection
      await service.runAgentCycle(agent.id, user.id, 100);

      const proposal = await prisma.tradeProposal.findFirst({
        where: { agentId: agent.id, marketId: market.id },
        orderBy: { createdAt: 'desc' },
      });

      expect(proposal).not.toBeNull();
      expect(proposal!.status).toBe('REJECTED');
      expect(['STALE_BOOK', 'CLOB_CIRCUIT_BREAKER_OPEN']).toContain(proposal!.failureCode);
      expect(['staleAfterMs', 'circuitBreaker']).toContain(proposal!.failureRule);
    });
  }, 25000);

  it('Requirement 2 (3.1): Real thin book yields partial: true with no fixture', () => {
    // Thin book: asking for $100 notional (10,000 cents), but ask side only has 20 contracts at 500 mills = $10.00 (1,000 cents)
    const thinBook = {
      capturedAt: new Date(),
      staleAfterMs: 60000,
      bids: [{ priceMillis: 480, sizeMinor: 5000, qty: 104 }],
      asks: [
        { priceMillis: 500, sizeMinor: 1000, qty: 20 }, // Only $10 depth
      ],
    };

    const fillResult = FillSimulator.simulate(thinBook, 'BUY', 10000); // Request $100 notional

    expect(fillResult.partial).toBe(true);
    expect(fillResult.filledNotionalMinor).toBe(1000);
    expect(fillResult.filledQtyMilli).toBe(20000);
    expect(fillResult.fillVwapMillis).toBe(500);
  });

  it('Requirement 3 (3.1): Missing token ID rejected at ingestion', async () => {
    await withTestDb(async ({ prisma }) => {
      const { MarketsService } = require('../markets/markets.service');
      const marketsService = new MarketsService(prisma);

      // Mock Gamma API response with 1 valid market and 2 invalid markets (missing token IDs)
      const mockGammaData = [
        {
          question: 'Valid Market With Both Tokens',
          active: true,
          outcomePrices: '["0.60", "0.40"]',
          clobTokenIds: '["yes-tok-123", "no-tok-456"]',
          volume: '50000',
          liquidity: '25000',
        },
        {
          question: 'Invalid Market Missing Tokens Array',
          active: true,
          outcomePrices: '["0.50", "0.50"]',
          clobTokenIds: null, // missing!
          volume: '10000',
        },
        {
          question: 'Invalid Market Missing NO Token',
          active: true,
          outcomePrices: '["0.50", "0.50"]',
          clobTokenIds: '["yes-only-tok"]', // only 1 token!
          volume: '10000',
        },
      ];

      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => mockGammaData,
      } as any);

      const loggerWarnSpy = jest.spyOn((marketsService as any).logger, 'warn');

      const result = await marketsService.syncLivePolymarketMarkets();
      expect(result.count).toBe(1);

      // Verify rejection was logged for both invalid markets
      expect(loggerWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Rejected market "Invalid Market Missing Tokens Array" at ingestion'),
      );
      expect(loggerWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Rejected market "Invalid Market Missing NO Token" at ingestion'),
      );

      // Verify only valid market exists in DB
      const validMarket = await prisma.market.findFirst({
        where: { title: 'Valid Market With Both Tokens' },
      });
      expect(validMarket).not.toBeNull();
      expect(validMarket!.yesTokenId).toBe('yes-tok-123');
      expect(validMarket!.noTokenId).toBe('no-tok-456');

      const invalidMarket1 = await prisma.market.findFirst({
        where: { title: 'Invalid Market Missing Tokens Array' },
      });
      expect(invalidMarket1).toBeNull();
    });
  });

  it('Requirement 5 (3.1): LLM_UNAVAILABLE (breaker open on all models) still trades off deterministic quant with a fresh book — assert it does not produce STALE_BOOK', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service } = await setupExecutionFixture(prisma);

      // Trip breakers on all LLM models
      service.circuitBreaker.recordFailure('groq', 'qwen/qwen3.8-27b');
      service.circuitBreaker.recordFailure('groq', 'qwen/qwen3.8-27b');
      service.circuitBreaker.recordFailure('groq', 'qwen/qwen3.8-27b');

      service.circuitBreaker.recordFailure('google', 'gemini-3.5-flash');
      service.circuitBreaker.recordFailure('google', 'gemini-3.5-flash');
      service.circuitBreaker.recordFailure('google', 'gemini-3.5-flash');

      service.circuitBreaker.recordFailure('groq', 'openai/gpt-oss-20b');
      service.circuitBreaker.recordFailure('groq', 'openai/gpt-oss-20b');
      service.circuitBreaker.recordFailure('groq', 'openai/gpt-oss-20b');

      expect(service.circuitBreaker.isModelOpen('qwen/qwen3.8-27b')).toBe(true);
      expect(service.circuitBreaker.isModelOpen('gemini-3.5-flash')).toBe(true);
      expect(service.circuitBreaker.isModelOpen('openai/gpt-oss-20b')).toBe(true);

      // Fresh book feed
      const freshFeedService = new BookFeedService();
      jest.spyOn(freshFeedService, 'fetchBook').mockResolvedValue({
        tokenId: 'fixture-yes-token-id',
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ side: 'BID', priceMillis: 640, sizeMinor: 50000, qty: 781 }],
        asks: [{ side: 'ASK', priceMillis: 650, sizeMinor: 50000, qty: 769 }],
      });
      (service as any).bookFeedService = freshFeedService;

      // Run cycle with fresh book and open LLM breakers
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

      // Assert trade was approved and did NOT produce STALE_BOOK
      expect(proposal).not.toBeNull();
      expect(proposal!.status).toBe('APPROVED');
      expect(proposal!.failureCode).toBeNull();
      expect(proposal!.reasoning).toContain('ARBITRAGE pattern confirmed: BUY_YES edge of +20.0% exceeds threshold');

      const trade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(trade).not.toBeNull();
      expect(trade!.status).toBe('EXECUTED');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Phase 3.1a Requirements
  // ─────────────────────────────────────────────────────────────────────────────

  it('3.1a Requirement 4: Mapper sorts asks ascending by priceMillis and bids descending with exact live array', async () => {
    const fixturePath = path.resolve(__dirname, '../../../docs/probes/2026-11-05/book-sample.json');
    const liveSample = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => liveSample,
    } as any);

    const book = await feedService.fetchBook('live-token-sample');

    // 1. Asks must be sorted ascending by priceMillis
    expect(book.asks.length).toBeGreaterThan(0);
    for (let i = 1; i < book.asks.length; i++) {
      expect(book.asks[i].priceMillis).toBeGreaterThanOrEqual(book.asks[i - 1].priceMillis);
    }
    // In live sample, lowest ask is 0.61 -> 610 mills
    expect(book.asks[0].priceMillis).toBe(610);
    expect(book.asks[0].side).toBe('ASK');
    // Highest ask is 0.999 -> 999 mills
    expect(book.asks[book.asks.length - 1].priceMillis).toBe(999);

    // 2. Bids must be sorted descending by priceMillis
    expect(book.bids.length).toBeGreaterThan(0);
    for (let i = 1; i < book.bids.length; i++) {
      expect(book.bids[i].priceMillis).toBeLessThanOrEqual(book.bids[i - 1].priceMillis);
    }
    // In live sample, highest bid is 0.018 -> 18 mills
    expect(book.bids[0].priceMillis).toBe(18);
    expect(book.bids[0].side).toBe('BID');
    // Lowest bid is 0.001 -> 1 mill
    expect(book.bids[book.bids.length - 1].priceMillis).toBe(1);
  });

  it('3.1a Requirement 5: Simulator sorts defensively too, so a bad caller cannot poison it', () => {
    // Bad caller provides asks in REVERSED order (highest ask 999 first, lowest ask 610 last)
    const poisonedBook = {
      capturedAt: new Date(),
      staleAfterMs: 60000,
      asks: [
        { priceMillis: 999, sizeMinor: 50000, qty: 500 },
        { priceMillis: 800, sizeMinor: 50000, qty: 625 },
        { priceMillis: 610, sizeMinor: 50000, qty: 819 }, // Best ask is last!
      ],
      bids: [
        { priceMillis: 10, sizeMinor: 50000, qty: 50000 },
        { priceMillis: 50, sizeMinor: 50000, qty: 10000 }, // Best bid is last!
      ],
    };

    // BUY should consume 610 ask first, NOT 999
    const buyResult = FillSimulator.simulate(poisonedBook, 'BUY', 1000);
    expect(buyResult.levelsConsumed[0].priceMillis).toBe(610);
    expect(buyResult.fillVwapMillis).toBe(610);

    // SELL should consume 50 bid first, NOT 10
    const sellResult = FillSimulator.simulate(poisonedBook, 'SELL', 1000);
    expect(sellResult.levelsConsumed[0].priceMillis).toBe(50);
    expect(sellResult.fillVwapMillis).toBe(50);
  });

  it('3.1a Requirement 6 & 7: Test against fixture — $100 buy on real book consumes 0.61 ask first, fillVwapMillis is 610, no overflow', async () => {
    const fixturePath = path.resolve(__dirname, '../../../docs/probes/2026-11-05/book-sample.json');
    expect(fs.existsSync(fixturePath)).toBe(true);

    const liveSample = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => liveSample,
    } as any);

    const mappedBook = await feedService.fetchBook(liveSample.asset_id);

    // $100 buy = 10,000 cents (minor)
    const fillResult = FillSimulator.simulate(mappedBook, 'BUY', 10000, { now: mappedBook.capturedAt });

    // Consumes 0.61 ask first
    expect(fillResult.levelsConsumed.length).toBe(1);
    expect(fillResult.levelsConsumed[0].priceMillis).toBe(610);
    expect(fillResult.levelsConsumed[0].consumedNotionalMinor).toBe(10000);

    // VWAP is 610 mills
    expect(fillResult.fillVwapMillis).toBe(610);
    expect(fillResult.partial).toBe(false);

    // Qty: 10,000 cents * 10,000 / 610 = 163,934 milli-shares (~163.934 shares)
    expect(fillResult.filledQtyMilli).toBe(163934);

    // No overflow: integer, positive, within 32-bit signed range
    expect(Number.isSafeInteger(fillResult.filledQtyMilli)).toBe(true);
    expect(fillResult.filledQtyMilli).toBeGreaterThan(0);
    expect(fillResult.filledQtyMilli).toBeLessThan(2147483647);
  });

  it('3.1a Requirement 8: 0.001 bid level round-trips to priceMillis: 1 and a non-zero sizeMinor', async () => {
    const liveSampleWith001Bid = {
      asset_id: 'token-low-bid',
      bids: [{ price: '0.001', size: '10306596.63' }],
      asks: [{ price: '0.999', size: '1000' }],
    };

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => liveSampleWith001Bid,
    } as any);

    const book = await feedService.fetchBook('token-low-bid');
    const bidLevel = book.bids.find((b) => b.priceMillis === 1);

    expect(bidLevel).toBeDefined();
    expect(bidLevel!.priceMillis).toBe(1);
    expect(bidLevel!.qty).toBe(10306597);
    // sizeMinor = Math.round(10306597 * 1 / 10) = 1030660 cents ($10,306.60)
    expect(bidLevel!.sizeMinor).toBe(1030660);
    expect(bidLevel!.sizeMinor).toBeGreaterThan(0);
    expect(Number.isInteger(bidLevel!.sizeMinor)).toBe(true);
  });

  it('3.1a Requirement 9: 10,000,000-share level does not overflow', async () => {
    const tenMillionSharePayload = {
      asset_id: 'token-large-depth',
      bids: [{ price: '0.50', size: '10000000' }],
      asks: [{ price: '0.50', size: '10000000' }],
    };

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => tenMillionSharePayload,
    } as any);

    const book = await feedService.fetchBook('token-large-depth');
    const ask = book.asks[0];

    expect(ask.priceMillis).toBe(500);
    expect(ask.qty).toBe(10000000);
    // sizeMinor = Math.round(10,000,000 * 500 / 10) = 500,000,000 cents ($5,000,000)
    expect(ask.sizeMinor).toBe(500000000);
    expect(Number.isSafeInteger(ask.sizeMinor)).toBe(true);
    expect(ask.sizeMinor).toBeLessThan(2147483647); // Fits in MongoDB 32-bit signed Int

    // Simulate large fill: buy 5,000,000 shares ($2,500,000 = 250,000,000 cents)
    const fillResult = FillSimulator.simulate(book, 'BUY', 250000000);
    expect(fillResult.partial).toBe(false);
    expect(fillResult.filledNotionalMinor).toBe(250000000);
    expect(fillResult.fillVwapMillis).toBe(500);
    expect(fillResult.filledQtyMilli).toBe(5000000000); // 5 billion milli-shares = 5M shares
    expect(Number.isSafeInteger(fillResult.filledQtyMilli)).toBe(true);
    expect(Number.isNaN(fillResult.filledQtyMilli)).toBe(false);
  });

  it('3.1a Requirement 3: QuantService.computeEdge takes snapshot — buy prices off best ask (0.61), edge is negative or small into 59-point spread, not large and positive', async () => {
    const fixturePath = path.resolve(__dirname, '../../../docs/probes/2026-11-05/book-sample.json');
    const liveSample = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => liveSample,
    } as any);

    const book = await feedService.fetchBook(liveSample.asset_id);
    const quantService = new QuantService();

    // Spread in real fixture: best ask 0.61 (610 mills) vs best bid 0.018 (18 mills) -> 59.2 point spread
    // 1. Model thinks prob is 60.0% (0.60)
    // Buy prices off best ask (0.61): edge = (0.60 - 0.61) * 100 = -1.0% (NEGATIVE!)
    const edgeNegative = quantService.computeEdge(0.60, book, 'BUY_YES');
    expect(edgeNegative).toBe(-1.0);
    expect(edgeNegative).toBeLessThan(0); // MUST be negative, not large positive

    // 2. Model thinks prob is 62.0% (0.62)
    // Buy prices off best ask (0.61): edge = (0.62 - 0.61) * 100 = +1.0% (SMALL!)
    const edgeSmall = quantService.computeEdge(0.62, book, 'BUY_YES');
    expect(edgeSmall).toBe(1.0);
    expect(edgeSmall).toBeLessThan(5.0); // Small, not huge +60.2%

    // 3. Selling prices off best bid (0.018)
    const edgeSell = quantService.computeEdge(0.60, book, 'SELL_YES');
    expect(edgeSell).toBe(-58.2); // (0.018 - 0.60) * 100
  });

  it('3.1a Requirement 4: Staleness validates against payload timestamp, not local capture time', async () => {
    const now = Date.now();
    const stalePayloadTimestamp = String(now - 120_000); // 120 seconds old payload

    const staleResponse = {
      asset_id: 'token-stale-payload',
      timestamp: stalePayloadTimestamp,
      bids: [{ price: '0.40', size: '1000' }],
      asks: [{ price: '0.60', size: '1000' }],
    };

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => staleResponse,
    } as any);

    const book = await feedService.fetchBook('token-stale-payload');
    // capturedAt must be initialized from the payload timestamp, NOT local new Date()
    expect(book.capturedAt.getTime()).toBe(Number(stalePayloadTimestamp));

    // Fill simulator validates against this payload timestamp
    expect(() => {
      FillSimulator.simulate(book, 'BUY', 1000, { now });
    }).toThrow(/Snapshot is stale: age 120000ms exceeds staleAfterMs=60000ms/);
  });
});

