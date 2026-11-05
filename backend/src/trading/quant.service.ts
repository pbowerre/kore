import { Injectable } from '@nestjs/common';
import { BookSnapshotInput } from './fill-simulator';

@Injectable()
export class QuantService {
  /**
   * Recomputes the probability edge from model probability and market prices in the snapshot.
   * Pure deterministic calculation. No randomness.
   * Edge is returned in percentage points (e.g. 15.0 for 15.0%).
   */
  computeEdge(
    modelProbability: number,
    snapshot: BookSnapshotInput,
    action: 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO',
  ): number {
    let marketPriceProb = 0.5;

    if (action === 'BUY_YES' || action === 'SELL_YES') {
      if (snapshot.asks && snapshot.asks.length > 0) {
        marketPriceProb = Math.min(...snapshot.asks.map((a) => a.priceMillis)) / 1000;
      } else if (snapshot.bids && snapshot.bids.length > 0) {
        marketPriceProb = Math.max(...snapshot.bids.map((b) => b.priceMillis)) / 1000;
      }
    } else {
      // BUY_NO or SELL_NO
      if (snapshot.asks && snapshot.asks.length > 0) {
        marketPriceProb = 1.0 - Math.min(...snapshot.asks.map((a) => a.priceMillis)) / 1000;
      } else if (snapshot.bids && snapshot.bids.length > 0) {
        marketPriceProb = 1.0 - Math.max(...snapshot.bids.map((b) => b.priceMillis)) / 1000;
      }
    }

    return Math.round(Math.abs(modelProbability - marketPriceProb) * 10000) / 100;
  }
}
