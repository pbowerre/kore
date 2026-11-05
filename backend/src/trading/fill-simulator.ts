export interface BookLevel {
  priceMillis: number; // Price per contract in mills (e.g. 500 = $0.50, 610 = $0.61, 1 = $0.001)
  sizeMinor: number;   // Available notional depth at this level in cents (e.g. 1000 = $10.00)
  qty?: number | null; // Quantity in whole shares
}

export interface BookSnapshotInput {
  id?: string;
  marketId?: string;
  side?: string | null;
  levels?: BookLevel[];
  bids?: BookLevel[];
  asks?: BookLevel[];
  staleAfterMs?: number;
  checksum?: string | null;
  capturedAt: Date | string | number;
}

export type OrderSide = 'BUY' | 'SELL';

export interface SimulateFillOptions {
  feeBps?: number;               // Basis points fee (1 bps = 0.01% = 0.0001). Default: 0.
  now?: Date | string | number;  // Evaluation timestamp for pure staleness checks.
}

export interface ConsumedLevel {
  priceMillis: number;
  consumedNotionalMinor: number;
  qtyMilli: number;
}

export interface FillResult {
  filledNotionalMinor: number;
  filledQtyMilli: number;
  fillVwapMillis: number;
  slippageMinor: number;
  feeMinor: number;
  partial: boolean;
  levelsConsumed: ConsumedLevel[];
}

export class FillSimulator {
  /**
   * Pure simulation function for order book matching.
   * Walks order book levels in price order, consuming depth until requested notional
   * is filled or depth is exhausted.
   *
   * @param snapshot BookSnapshot containing bids, asks, or levels
   * @param side 'BUY' (matches against asks) or 'SELL' (matches against bids)
   * @param requestedNotionalMinor Requested notional to fill in minor units (cents)
   * @param options Fee in bps and pure execution timestamp
   */
  static simulate(
    snapshot: BookSnapshotInput,
    side: OrderSide,
    requestedNotionalMinor: number,
    options?: SimulateFillOptions,
  ): FillResult {
    // 1. Validate snapshot age (staleness check)
    const nowMs =
      options?.now !== undefined
        ? new Date(options.now).getTime()
        : new Date().getTime();
    const capturedAtMs = new Date(snapshot.capturedAt).getTime();
    const staleAfterMs = snapshot.staleAfterMs ?? 60000;

    if (nowMs - capturedAtMs > staleAfterMs) {
      throw new Error(
        `Snapshot is stale: age ${nowMs - capturedAtMs}ms exceeds staleAfterMs=${staleAfterMs}ms.`,
      );
    }

    // 2. Validate book integrity (crossed book check)
    const bids = snapshot.bids ?? [];
    const asks = snapshot.asks ?? [];
    if (bids.length > 0 && asks.length > 0) {
      const bestBid = Math.max(...bids.map((b) => b.priceMillis));
      const bestAsk = Math.min(...asks.map((a) => a.priceMillis));
      if (bestBid > bestAsk) {
        throw new Error(
          `Book is crossed: best bid (${bestBid} mills) exceeds best ask (${bestAsk} mills).`,
        );
      }
    }

    // 3. Determine levels to walk based on order side
    // BUY matches against ASKS (lowest price first)
    // SELL matches against BIDS (highest price first)
    let candidateLevels: BookLevel[] = [];
    if (side === 'BUY') {
      candidateLevels = asks.length > 0 ? asks : snapshot.levels ?? [];
    } else {
      candidateLevels = bids.length > 0 ? bids : snapshot.levels ?? [];
    }

    // Filter valid levels with positive size and price
    // Defensive sorting: sorts defensively so a bad/un-sorted caller cannot poison execution
    const levelsToWalk = candidateLevels
      .filter((l) => l.sizeMinor > 0 && l.priceMillis > 0)
      .sort((a, b) => (side === 'BUY' ? a.priceMillis - b.priceMillis : b.priceMillis - a.priceMillis));

    // 4. Handle zero-depth book
    if (levelsToWalk.length === 0 || requestedNotionalMinor <= 0) {
      return {
        filledNotionalMinor: 0,
        filledQtyMilli: 0,
        fillVwapMillis: 0,
        slippageMinor: 0,
        feeMinor: 0,
        partial: true,
        levelsConsumed: [],
      };
    }

    const topOfBookPrice = levelsToWalk[0].priceMillis;
    let remainingNotional = requestedNotionalMinor;
    let filledNotionalMinor = 0;
    let filledQtyMilli = 0;
    let weightedPriceSum = 0;
    const levelsConsumed: ConsumedLevel[] = [];

    // 5. Walk levels in price order consuming notional
    for (const level of levelsToWalk) {
      if (remainingNotional <= 0) {
        break;
      }

      const consumed = Math.min(remainingNotional, level.sizeMinor);
      if (consumed <= 0) {
        continue;
      }

      // qty in milli-contracts: (consumed_cents * 10_mills_per_cent / priceMillis) * 1000 = (consumed * 10000) / priceMillis
      const levelQtyMilli = Math.round((consumed * 10000) / level.priceMillis);

      filledNotionalMinor += consumed;
      filledQtyMilli += levelQtyMilli;
      weightedPriceSum += consumed * level.priceMillis;
      remainingNotional -= consumed;

      levelsConsumed.push({
        priceMillis: level.priceMillis,
        consumedNotionalMinor: consumed,
        qtyMilli: levelQtyMilli,
      });
    }

    // 6. Compute VWAP (notional-weighted, in mills)
    const fillVwapMillis =
      filledNotionalMinor > 0 ? Math.round(weightedPriceSum / filledNotionalMinor) : 0;

    // 7. Slippage (VWAP minus top-of-book, converted from mills to cents)
    const slippageMillis =
      filledNotionalMinor > 0
        ? side === 'BUY'
          ? fillVwapMillis - topOfBookPrice
          : topOfBookPrice - fillVwapMillis
        : 0;
    const slippageMinor = Math.round(slippageMillis / 10);

    // 8. Fee calculation (bps parameter, rounded up)
    const feeBps = options?.feeBps ?? 0;
    const feeMinor =
      feeBps > 0 && filledNotionalMinor > 0
        ? Math.ceil((filledNotionalMinor * feeBps) / 10000)
        : 0;

    // 9. Partial execution flag: true if available depth was exhausted before filling requested
    const partial = filledNotionalMinor < requestedNotionalMinor;

    return {
      filledNotionalMinor,
      filledQtyMilli,
      fillVwapMillis,
      slippageMinor,
      feeMinor,
      partial,
      levelsConsumed,
    };
  }
}
