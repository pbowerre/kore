/**
 * Offline Fetch Mock & Fixture Loader
 * 
 * Ensures tests run 100% offline. Any unstubbed external network call throws immediately.
 */

export const MOCK_POLYMARKET_MARKETS = [
  {
    id: 'poly-1',
    question: 'Will Bitcoin exceed $100k before December 31, 2026?',
    description: 'Resolves YES if BTC touches $100,000 on major exchanges.',
    outcomePrices: '["0.72", "0.28"]',
    volume: '15400000',
    liquidity: '4200000',
    active: true,
    category: 'Crypto',
  },
  {
    id: 'poly-2',
    question: 'Federal Reserve rate cut at upcoming meeting?',
    description: 'Resolves YES if the target rate is lowered.',
    outcomePrices: '["0.84", "0.16"]',
    volume: '22800000',
    liquidity: '6100000',
    active: true,
    category: 'Macro',
  },
];

export function setupOfflineFetchMock(): void {
  // If global.fetch is already stubbed with this check, don't duplicate
  if ((global.fetch as any)?._isOfflineMock) {
    return;
  }

  const mockFn = jest.fn().mockImplementation((input: unknown, init?: unknown) => {
    const urlStr =
      typeof input === 'string'
        ? input
        : typeof (input as any)?.url === 'string'
          ? (input as any).url
          : String(input);

    // Fixture for Polymarket Gamma API
    if (urlStr.includes('gamma-api.polymarket.com')) {
      return Promise.resolve(
        new Response(JSON.stringify(MOCK_POLYMARKET_MARKETS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }

    // Fixture for NOWPayments Sandbox API
    if (urlStr.includes('nowpayments.io')) {
      const initObj = (init as any) || {};
      let parsedBody: any = {};
      try {
        if (typeof initObj.body === 'string') {
          parsedBody = JSON.parse(initObj.body);
        } else if (initObj.body) {
          parsedBody = initObj.body;
        }
      } catch {
        parsedBody = {};
      }

      const invoiceId = `now_inv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: invoiceId,
            order_id: parsedBody.order_id || 'test_order',
            order_description: parsedBody.order_description || 'Subscription',
            price_amount: parsedBody.price_amount || 40,
            price_currency: parsedBody.price_currency || 'usd',
            pay_currency: parsedBody.pay_currency || 'usdc',
            ipn_callback_url: parsedBody.ipn_callback_url,
            invoice_url: `https://api-sandbox.nowpayments.io/v1/invoice/${invoiceId}`,
            created_at: new Date().toISOString(),
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    }

    // Explicit rejection for any unstubbed outbound call
    throw new Error(
      `OFFLINE TEST VIOLATION: Unstubbed outbound network call to "${urlStr}". ` +
      `All tests must run fully offline without live external API dependencies.`,
    );
  });

  (mockFn as any)._isOfflineMock = true;
  global.fetch = mockFn as unknown as typeof fetch;
}
