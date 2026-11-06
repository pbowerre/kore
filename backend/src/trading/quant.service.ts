import { Injectable } from '@nestjs/common';
import { BookSnapshotInput } from './fill-simulator';

@Injectable()
export class QuantService {
  /**
   * Computes the probability edge from model probability and market prices in the snapshot.
   * Pure deterministic calculation. No randomness.
   * Buy prices off best ask, sell prices off best bid.
   * Edge is returned in percentage points (e.g. 5.0 for +5.0%, -1.0 for -1.0%).
   */
  computeEdge(
    modelProbability: number,
    snapshot: BookSnapshotInput,
    action: 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO',
  ): number {
    const asks = snapshot.asks ?? [];
    const bids = snapshot.bids ?? [];

    const bestAskMillis = asks.length > 0 ? Math.min(...asks.map((a) => a.priceMillis)) : null;
    const bestBidMillis = bids.length > 0 ? Math.max(...bids.map((b) => b.priceMillis)) : null;

    let edge = 0;

    switch (action) {
      case 'BUY_YES': {
        if (bestAskMillis === null) return -100;
        const buyPrice = bestAskMillis / 1000;
        edge = (modelProbability - buyPrice) * 100;
        break;
      }
      case 'SELL_YES': {
        if (bestBidMillis === null) return -100;
        const sellPrice = bestBidMillis / 1000;
        edge = (sellPrice - modelProbability) * 100;
        break;
      }
      case 'BUY_NO': {
        if (bestBidMillis === null) return -100;
        // Cost of acquiring NO on YES orderbook crosses YES bids at (1 - bestBid)
        const buyPriceNo = (1000 - bestBidMillis) / 1000;
        const probNo = 1.0 - modelProbability;
        edge = (probNo - buyPriceNo) * 100;
        break;
      }
      case 'SELL_NO': {
        if (bestAskMillis === null) return -100;
        // Proceeds of selling NO on YES orderbook crosses YES asks at (1 - bestAsk)
        const sellPriceNo = (1000 - bestAskMillis) / 1000;
        const probNo = 1.0 - modelProbability;
        edge = (sellPriceNo - probNo) * 100;
        break;
      }
    }

    return Math.round(edge * 100) / 100;
  }

  /**
   * Computes Expected Value (EV) per unit wagered based on snapshot and true model probability.
   */
  computeEV(
    modelProbability: number,
    snapshot: BookSnapshotInput,
    action: 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO',
  ): number {
    const asks = snapshot.asks ?? [];
    const bids = snapshot.bids ?? [];
    const bestAskMillis = asks.length > 0 ? Math.min(...asks.map((a) => a.priceMillis)) : null;
    const bestBidMillis = bids.length > 0 ? Math.max(...bids.map((b) => b.priceMillis)) : null;

    if (action === 'BUY_YES') {
      if (bestAskMillis === null) return -1.0;
      const p = bestAskMillis / 1000;
      return Math.round((modelProbability - p) * 1000) / 1000;
    } else if (action === 'BUY_NO') {
      if (bestBidMillis === null) return -1.0;
      const pNo = (1000 - bestBidMillis) / 1000;
      return Math.round(((1.0 - modelProbability) - pNo) * 1000) / 1000;
    } else if (action === 'SELL_YES') {
      if (bestBidMillis === null) return -1.0;
      const p = bestBidMillis / 1000;
      return Math.round((p - modelProbability) * 1000) / 1000;
    } else {
      if (bestAskMillis === null) return -1.0;
      const pNo = (1000 - bestAskMillis) / 1000;
      return Math.round((pNo - (1.0 - modelProbability)) * 1000) / 1000;
    }
  }

  /**
   * Computes Kelly criterion fraction f* = (bp - q) / b
   * Clamped between 0.0 and 1.0.
   */
  computeKelly(
    modelProbability: number,
    snapshot: BookSnapshotInput,
    action: 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO',
  ): number {
    const asks = snapshot.asks ?? [];
    const bids = snapshot.bids ?? [];
    const bestAskMillis = asks.length > 0 ? Math.min(...asks.map((a) => a.priceMillis)) : null;
    const bestBidMillis = bids.length > 0 ? Math.max(...bids.map((b) => b.priceMillis)) : null;

    let pPrice = 0;
    let winProb = 0;

    if (action === 'BUY_YES') {
      if (bestAskMillis === null) return 0;
      pPrice = bestAskMillis / 1000;
      winProb = modelProbability;
    } else if (action === 'BUY_NO') {
      if (bestBidMillis === null) return 0;
      pPrice = (1000 - bestBidMillis) / 1000;
      winProb = 1.0 - modelProbability;
    } else {
      return 0;
    }

    if (pPrice <= 0 || pPrice >= 1 || winProb <= pPrice) return 0;

    // Kelly fraction f* = (p_win - p_price) / (1 - p_price)
    const kelly = (winProb - pPrice) / (1.0 - pPrice);
    return Math.max(0, Math.min(1.0, Math.round(kelly * 1000) / 1000));
  }

  /**
   * Checks if the model's claimed or implied edge drifts more than maxDriftPoints (default 2.0)
   * from the deterministic snapshot recomputation.
   */
  checkEdgeDrift(
    modelClaimedEdge: number,
    recomputedEdge: number,
    maxDriftPoints = 2.0,
  ): { isDrift: boolean; drift: number } {
    const drift = Math.abs(modelClaimedEdge - recomputedEdge);
    return {
      isDrift: drift > maxDriftPoints,
      drift: Math.round(drift * 100) / 100,
    };
  }
}
