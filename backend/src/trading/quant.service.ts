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
}
