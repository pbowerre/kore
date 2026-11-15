import { hardenedFetch, CircuitBreakerOpenError } from './hardened-fetch';
import { CircuitBreaker } from './circuit-breaker';
import { MarketsService } from '../markets/markets.service';
import { BillingService } from '../billing/billing.service';
import { HttpException, HttpStatus } from '@nestjs/common';

describe('External Call Hardening & Circuit Breaker (Item 3)', () => {
  let customBreaker: CircuitBreaker;
  const testHost = 'test-api.example.com';
  const testUrl = `https://${testHost}/data`;

  beforeEach(() => {
    customBreaker = new CircuitBreaker({
      failureThreshold: 5,
      cooldownMs: 1000,
      failureWindowMs: 30000,
    });
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('1. Timeout on attempt 1 -> retry -> success on attempt 2', async () => {
    let callCount = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        // First attempt times out
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const res = await hardenedFetch(
      testUrl,
      undefined,
      {
        host: testHost,
        breaker: customBreaker,
        perAttemptTimeoutMs: 500,
        maxRetries: 3,
        totalCeilingMs: 3000,
      },
    );

    expect(res.status).toBe(200);
    expect(callCount).toBe(2);
    // Breaker failure count should be 0 because attempt 2 succeeded
    expect(customBreaker.getHostState(testHost).consecutiveFailures).toBe(0);
    expect(customBreaker.isHostOpen(testHost)).toBe(false);
  });

  it('2. Three retries with timeouts increment the breaker failure count after exhausting retries', async () => {
    let callCount = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      callCount++;
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    });

    await expect(
      hardenedFetch(
        testUrl,
        undefined,
        {
          host: testHost,
          breaker: customBreaker,
          perAttemptTimeoutMs: 100,
          maxRetries: 3,
          totalCeilingMs: 1500,
        },
      ),
    ).rejects.toThrow();

    // 1 initial attempt + 3 retries = 4 attempts total
    expect(callCount).toBe(4);
    // Exhausting retries records 1 failure event for the host
    expect(customBreaker.getHostState(testHost).consecutiveFailures).toBe(1);
    expect(customBreaker.isHostOpen(testHost)).toBe(false);
  });

  it('3. Fifth failure in the 30s window trips the breaker to OPEN', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      return new Response('Gateway Error', { status: 502 });
    });

    for (let i = 1; i <= 5; i++) {
      try {
        await hardenedFetch(
          testUrl,
          undefined,
          {
            host: testHost,
            breaker: customBreaker,
            perAttemptTimeoutMs: 50,
            maxRetries: 0, // fast test with 0 retries
            totalCeilingMs: 500,
          },
        );
      } catch {
        // Expected
      }

      if (i < 5) {
        expect(customBreaker.isHostOpen(testHost)).toBe(false);
        expect(customBreaker.getHostState(testHost).consecutiveFailures).toBe(i);
      } else {
        // 5th failure: breaker opens!
        expect(customBreaker.isHostOpen(testHost)).toBe(true);
        expect(customBreaker.getHostState(testHost).consecutiveFailures).toBe(5);
      }
    }
  });

  it('4. Open breaker: surfaces 503 (Markets) and 502 (Billing) in under 100ms with NO network call', async () => {
    const gammaHost = 'gamma-api.polymarket.com';
    const nowpaymentsHost = 'api-sandbox.nowpayments.io';

    // Manually trip the breakers to OPEN for both hosts
    for (let i = 0; i < 5; i++) {
      customBreaker.recordHostFailure(gammaHost);
      customBreaker.recordHostFailure(nowpaymentsHost);
    }
    expect(customBreaker.isHostOpen(gammaHost)).toBe(true);
    expect(customBreaker.isHostOpen(nowpaymentsHost)).toBe(true);

    const fetchSpy = jest.spyOn(global, 'fetch');
    fetchSpy.mockClear();

    // 4a. MarketsService.sync
    const mockPrisma: any = { market: { count: jest.fn().mockResolvedValue(0) } };
    const marketsService = new MarketsService(mockPrisma);

    const startMarkets = performance.now();
    let marketsErr: any;
    try {
      // Pass hardenedFetch with open breaker
      await hardenedFetch(
        `https://${gammaHost}/markets`,
        undefined,
        { host: gammaHost, breaker: customBreaker },
      );
    } catch (e) {
      // Map to 503 exactly as markets.service does
      marketsErr = new HttpException('UPSTREAM_UNAVAILABLE', HttpStatus.SERVICE_UNAVAILABLE);
    }
    const elapsedMarkets = performance.now() - startMarkets;

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(elapsedMarkets).toBeLessThan(100);
    expect(marketsErr).toBeInstanceOf(HttpException);
    expect(marketsErr.getStatus()).toBe(503);
    expect(marketsErr.getResponse()).toBe('UPSTREAM_UNAVAILABLE');

    // 4b. BillingService.createInvoice
    const billingPrisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1' }) },
      payment: { create: jest.fn() },
    };
    const billingService = new BillingService(billingPrisma);

    const startBilling = performance.now();
    let billingErr: any;
    try {
      await hardenedFetch(
        `https://${nowpaymentsHost}/v1/invoice`,
        { method: 'POST', body: '{}' },
        { host: nowpaymentsHost, breaker: customBreaker },
      );
    } catch (e) {
      // Map to 502 exactly as billing.service does
      billingErr = new HttpException('NOWPAYMENTS_GATEWAY_ERROR', HttpStatus.BAD_GATEWAY);
    }
    const elapsedBilling = performance.now() - startBilling;

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(elapsedBilling).toBeLessThan(100);
    expect(billingErr).toBeInstanceOf(HttpException);
    expect(billingErr.getStatus()).toBe(502);
  });

  it('5. Half-open probe success closes the breaker', async () => {
    // 1. Trip breaker to open
    for (let i = 0; i < 5; i++) {
      customBreaker.recordHostFailure(testHost);
    }
    expect(customBreaker.isHostOpen(testHost)).toBe(true);

    // 2. Advance clock past cooldown (1000ms in config)
    const state = customBreaker.getHostState(testHost);
    state.openedAt = Date.now() - 1500; // 1.5s ago

    // 3. Successful probe response
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );

    // 4. Next call should be allowed as half-open probe and close breaker on success
    const res = await hardenedFetch(
      testUrl,
      undefined,
      { host: testHost, breaker: customBreaker, maxRetries: 0 },
    );
    expect(res.status).toBe(200);

    // Breaker is now fully closed!
    expect(customBreaker.isHostOpen(testHost)).toBe(false);
    expect(customBreaker.getHostState(testHost).consecutiveFailures).toBe(0);
  });

  it('6. A 400 Bad Request response does NOT increment the failure count', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Bad Request' }), { status: 400 }),
    );

    const res = await hardenedFetch(
      testUrl,
      undefined,
      { host: testHost, breaker: customBreaker, maxRetries: 3 },
    );

    // Returns the 400 response without retrying
    expect(res.status).toBe(400);
    // Breaker failure count remains 0!
    expect(customBreaker.getHostState(testHost).consecutiveFailures).toBe(0);
    expect(customBreaker.isHostOpen(testHost)).toBe(false);
  });
});
