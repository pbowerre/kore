import { FillSimulator, BookSnapshotInput, BookLevel } from './fill-simulator';

describe('FillSimulator (Phase 1.5 — Pure Matching Logic)', () => {
  const baseTime = new Date('2026-11-02T12:00:00.000Z');

  it('full fill across three levels: asserts exact VWAP, exact qtyMilli, exact slippage', () => {
    // Level 1: 1,000 cents at 40 cents
    // Level 2: 2,000 cents at 50 cents
    // Level 3: 3,000 cents at 60 cents
    const snapshot: BookSnapshotInput = {
      capturedAt: baseTime,
      staleAfterMs: 60000,
      asks: [
        { priceMinor: 40, sizeMinor: 1000 },
        { priceMinor: 50, sizeMinor: 2000 },
        { priceMinor: 60, sizeMinor: 3000 },
      ],
      bids: [
        { priceMinor: 35, sizeMinor: 5000 },
      ],
    };

    // Request 4,000 cents:
    // Consumes:
    // - 1,000 cents @ 40c -> qty = Math.round(1000 * 1000 / 40) = 25,000 milli
    // - 2,000 cents @ 50c -> qty = Math.round(2000 * 1000 / 50) = 40,000 milli
    // - 1,000 cents @ 60c -> qty = Math.round(1000 * 1000 / 60) = 16,667 milli
    // Total notional = 4,000 cents
    // Total qtyMilli = 25,000 + 40,000 + 16,667 = 81,667 milli
    // VWAP = (1000*40 + 2000*50 + 1000*60) / 4000 = (40000 + 100000 + 60000) / 4000 = 200000 / 4000 = 50 cents
    // Top-of-book ask = 40 cents
    // Slippage = 50 - 40 = 10 cents
    const result = FillSimulator.simulate(snapshot, 'BUY', 4000, {
      now: baseTime.getTime() + 1000,
    });

    expect(result.filledNotionalMinor).toBe(4000);
    expect(result.filledQtyMilli).toBe(81667);
    expect(result.fillVwapMinor).toBe(50);
    expect(result.slippageMinor).toBe(10);
    expect(result.partial).toBe(false);
    expect(result.levelsConsumed.length).toBe(3);
    expect(result.levelsConsumed[0]).toEqual({ priceMinor: 40, consumedNotionalMinor: 1000, qtyMilli: 25000 });
    expect(result.levelsConsumed[1]).toEqual({ priceMinor: 50, consumedNotionalMinor: 2000, qtyMilli: 40000 });
    expect(result.levelsConsumed[2]).toEqual({ priceMinor: 60, consumedNotionalMinor: 1000, qtyMilli: 16667 });
  });

  it('partial fill on a thin book: partial: true, filledNotionalMinor equals available depth exactly', () => {
    const snapshot: BookSnapshotInput = {
      capturedAt: baseTime,
      asks: [
        { priceMinor: 45, sizeMinor: 500 },
        { priceMinor: 55, sizeMinor: 1000 },
      ],
    };

    // Total available depth = 500 + 1000 = 1,500 cents
    // Requested notional = 5,000 cents
    const result = FillSimulator.simulate(snapshot, 'BUY', 5000, {
      now: baseTime.getTime() + 5000,
    });

    expect(result.partial).toBe(true);
    expect(result.filledNotionalMinor).toBe(1500);
    // Level 1: 500 * 1000 / 45 = 11111
    // Level 2: 1000 * 1000 / 55 = 18182
    expect(result.filledQtyMilli).toBe(11111 + 18182);
    // VWAP = (500*45 + 1000*55) / 1500 = (22500 + 55000) / 1500 = 77500 / 1500 = 51.67 -> 52 cents
    expect(result.fillVwapMinor).toBe(52);
    expect(result.slippageMinor).toBe(52 - 45); // 7 cents
  });

  it('zero-depth book: returns partial: true, zero filled', () => {
    const snapshot: BookSnapshotInput = {
      capturedAt: baseTime,
      asks: [],
      bids: [],
    };

    const result = FillSimulator.simulate(snapshot, 'BUY', 2000, {
      now: baseTime,
    });

    expect(result.partial).toBe(true);
    expect(result.filledNotionalMinor).toBe(0);
    expect(result.filledQtyMilli).toBe(0);
    expect(result.fillVwapMinor).toBe(0);
    expect(result.slippageMinor).toBe(0);
    expect(result.feeMinor).toBe(0);
    expect(result.levelsConsumed).toEqual([]);
  });

  it('stale snapshot rejects and crossed book rejects', () => {
    // 1. Stale snapshot: age 60,001ms with staleAfterMs=60,000ms
    const staleSnapshot: BookSnapshotInput = {
      capturedAt: baseTime,
      staleAfterMs: 60000,
      asks: [{ priceMinor: 50, sizeMinor: 1000 }],
    };

    expect(() =>
      FillSimulator.simulate(staleSnapshot, 'BUY', 1000, {
        now: baseTime.getTime() + 60001,
      }),
    ).toThrow(/Snapshot is stale/);

    // 2. Crossed book: best bid (60 cents) > best ask (55 cents)
    const crossedSnapshot: BookSnapshotInput = {
      capturedAt: baseTime,
      bids: [{ priceMinor: 60, sizeMinor: 1000 }],
      asks: [{ priceMinor: 55, sizeMinor: 1000 }],
    };

    expect(() =>
      FillSimulator.simulate(crossedSnapshot, 'BUY', 500, {
        now: baseTime.getTime() + 1000,
      }),
    ).toThrow(/Book is crossed/);
  });

  it('single-level book fills at that price with zero slippage', () => {
    const snapshot: BookSnapshotInput = {
      capturedAt: baseTime,
      asks: [{ priceMinor: 48, sizeMinor: 10000 }],
    };

    const result = FillSimulator.simulate(snapshot, 'BUY', 2500, {
      now: baseTime,
    });

    expect(result.filledNotionalMinor).toBe(2500);
    expect(result.fillVwapMinor).toBe(48);
    expect(result.slippageMinor).toBe(0);
    expect(result.partial).toBe(false);
    expect(result.filledQtyMilli).toBe(Math.round((2500 * 1000) / 48));
  });

  it('fee rounding: a 10 bps fee on 1 cent rounds to 1, not 0', () => {
    const snapshot: BookSnapshotInput = {
      capturedAt: baseTime,
      asks: [{ priceMinor: 50, sizeMinor: 1000 }],
    };

    // 10 bps fee on 1 cent (1 minor unit)
    const result = FillSimulator.simulate(snapshot, 'BUY', 1, {
      now: baseTime,
      feeBps: 10,
    });

    expect(result.filledNotionalMinor).toBe(1);
    expect(result.feeMinor).toBe(1);

    // 0 bps fee yields 0
    const zeroFeeResult = FillSimulator.simulate(snapshot, 'BUY', 1000, {
      now: baseTime,
      feeBps: 0,
    });
    expect(zeroFeeResult.feeMinor).toBe(0);
  });

  it('property test: sum(consumed notional per level) === filledNotionalMinor for 200 randomized books', () => {
    // Deterministic pseudo-random sequence for reproduciblity
    let seed = 42;
    function rand(min: number, max: number): number {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return Math.floor(min + (seed / 4294967296) * (max - min + 1));
    }

    let maxRoundingError = 0;
    for (let i = 0; i < 200; i++) {
      const numLevels = rand(1, 10);
      const side: 'BUY' | 'SELL' = rand(0, 1) === 0 ? 'BUY' : 'SELL';

      const levels: BookLevel[] = [];
      for (let j = 0; j < numLevels; j++) {
        levels.push({
          priceMinor: rand(1, 99),
          sizeMinor: rand(10, 5000),
        });
      }

      const totalAvailable = levels.reduce((s, l) => s + l.sizeMinor, 0);
      const requestedNotionalMinor = rand(1, totalAvailable + 2000);

      const snapshot: BookSnapshotInput = {
        capturedAt: baseTime,
        staleAfterMs: 60000,
        levels,
      };

      const result = FillSimulator.simulate(snapshot, side, requestedNotionalMinor, {
        now: baseTime.getTime() + 1000,
        feeBps: rand(0, 50),
      });

      // 1. Invariant: sum of consumed notional per level equals filledNotionalMinor
      const sumConsumed = result.levelsConsumed.reduce(
        (sum, l) => sum + l.consumedNotionalMinor,
        0,
      );
      expect(sumConsumed).toBe(result.filledNotionalMinor);

      // 2. Invariant: sum(qtyMilli per level) equals the returned filledQtyMilli exactly
      const sumQtyMilli = result.levelsConsumed.reduce(
        (sum, l) => sum + l.qtyMilli,
        0,
      );
      expect(sumQtyMilli).toBe(result.filledQtyMilli);

      // 3. Invariant: per level |consumedNotional - round(qtyMilli * priceMinor / 1000)| <= 1
      for (const level of result.levelsConsumed) {
        const notionalBack = Math.round((level.qtyMilli * level.priceMinor) / 1000);
        const roundingError = Math.abs(level.consumedNotionalMinor - notionalBack);
        if (roundingError > maxRoundingError) {
          maxRoundingError = roundingError;
        }
        expect(roundingError).toBeLessThanOrEqual(1);
      }

      // 4. Invariant: filledNotionalMinor never exceeds requested
      expect(result.filledNotionalMinor).toBeLessThanOrEqual(requestedNotionalMinor);

      // 5. Invariant: filledNotionalMinor never exceeds total depth available
      expect(result.filledNotionalMinor).toBeLessThanOrEqual(totalAvailable);

      // 6. Invariant: partial flag matches depth exhaustion
      if (requestedNotionalMinor <= totalAvailable) {
        expect(result.partial).toBe(false);
        expect(result.filledNotionalMinor).toBe(requestedNotionalMinor);
      } else {
        expect(result.partial).toBe(true);
        expect(result.filledNotionalMinor).toBe(totalAvailable);
      }
    }

    console.log(`[Property Test 1.5a] Max per-level rounding error observed across 200 randomized books: ${maxRoundingError} cents`);
    expect(maxRoundingError).toBeLessThanOrEqual(1);
  });

  it('1.5a: confirms BookLevel has a side field and both BookSnapshot relations are @relation-named (bids do not appear in asks)', async () => {
    const { withTestDb } = await import('../../test/test-db');
    await withTestDb(async ({ prisma }) => {
      // 1. Create market
      const market = await prisma.market.create({
        data: {
          title: 'Relation Test Market',
          category: 'CRYPTO',
          source: 'POLYMARKET',
          yesPriceMinor: 50,
          noPriceMinor: 50,
          volumeUsd: 1000,
          liquidityUsd: 500,
          status: 'ACTIVE',
        },
      });

      // 2. Create snapshot with 1 bid level and 1 ask level via named relations
      const snapshot = await prisma.bookSnapshot.create({
        data: {
          marketId: market.id,
          staleAfterMs: 60000,
          bids: {
            create: [
              {
                side: 'BID',
                priceMinor: 48,
                sizeMinor: 1000,
                qtyMilli: 20833,
              },
            ],
          },
          asks: {
            create: [
              {
                side: 'ASK',
                priceMinor: 52,
                sizeMinor: 1500,
                qtyMilli: 28846,
              },
            ],
          },
        },
        include: { bids: true, asks: true },
      });

      expect(snapshot.bids.length).toBe(1);
      expect(snapshot.bids[0].side).toBe('BID');
      expect(snapshot.asks.length).toBe(1);
      expect(snapshot.asks[0].side).toBe('ASK');

      // Assert a level assigned to bids does not appear in asks
      const bidId = snapshot.bids[0].id;
      const askIds = snapshot.asks.map((a) => a.id);
      expect(askIds).not.toContain(bidId);
    });
  });
});
