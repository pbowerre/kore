"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FillSimulator = void 0;
class FillSimulator {
    static simulate(snapshot, side, requestedNotionalMinor, options) {
        const nowMs = options?.now !== undefined
            ? new Date(options.now).getTime()
            : new Date().getTime();
        const capturedAtMs = new Date(snapshot.capturedAt).getTime();
        const staleAfterMs = snapshot.staleAfterMs ?? 60000;
        if (nowMs - capturedAtMs > staleAfterMs) {
            throw new Error(`Snapshot is stale: age ${nowMs - capturedAtMs}ms exceeds staleAfterMs=${staleAfterMs}ms.`);
        }
        const bids = snapshot.bids ?? [];
        const asks = snapshot.asks ?? [];
        if (bids.length > 0 && asks.length > 0) {
            const bestBid = Math.max(...bids.map((b) => b.priceMinor));
            const bestAsk = Math.min(...asks.map((a) => a.priceMinor));
            if (bestBid > bestAsk) {
                throw new Error(`Book is crossed: best bid (${bestBid} cents) exceeds best ask (${bestAsk} cents).`);
            }
        }
        let candidateLevels = [];
        if (side === 'BUY') {
            candidateLevels = asks.length > 0 ? asks : snapshot.levels ?? [];
        }
        else {
            candidateLevels = bids.length > 0 ? bids : snapshot.levels ?? [];
        }
        const levelsToWalk = candidateLevels
            .filter((l) => l.sizeMinor > 0 && l.priceMinor > 0)
            .sort((a, b) => (side === 'BUY' ? a.priceMinor - b.priceMinor : b.priceMinor - a.priceMinor));
        if (levelsToWalk.length === 0 || requestedNotionalMinor <= 0) {
            return {
                filledNotionalMinor: 0,
                filledQtyMilli: 0,
                fillVwapMinor: 0,
                slippageMinor: 0,
                feeMinor: 0,
                partial: true,
                levelsConsumed: [],
            };
        }
        const topOfBookPrice = levelsToWalk[0].priceMinor;
        let remainingNotional = requestedNotionalMinor;
        let filledNotionalMinor = 0;
        let filledQtyMilli = 0;
        let weightedPriceSum = 0;
        const levelsConsumed = [];
        for (const level of levelsToWalk) {
            if (remainingNotional <= 0) {
                break;
            }
            const consumed = Math.min(remainingNotional, level.sizeMinor);
            if (consumed <= 0) {
                continue;
            }
            const levelQtyMilli = Math.round((consumed * 1000) / level.priceMinor);
            filledNotionalMinor += consumed;
            filledQtyMilli += levelQtyMilli;
            weightedPriceSum += consumed * level.priceMinor;
            remainingNotional -= consumed;
            levelsConsumed.push({
                priceMinor: level.priceMinor,
                consumedNotionalMinor: consumed,
                qtyMilli: levelQtyMilli,
            });
        }
        const fillVwapMinor = filledNotionalMinor > 0 ? Math.round(weightedPriceSum / filledNotionalMinor) : 0;
        const slippageMinor = filledNotionalMinor > 0
            ? side === 'BUY'
                ? fillVwapMinor - topOfBookPrice
                : topOfBookPrice - fillVwapMinor
            : 0;
        const feeBps = options?.feeBps ?? 0;
        const feeMinor = feeBps > 0 && filledNotionalMinor > 0
            ? Math.ceil((filledNotionalMinor * feeBps) / 10000)
            : 0;
        const partial = filledNotionalMinor < requestedNotionalMinor;
        return {
            filledNotionalMinor,
            filledQtyMilli,
            fillVwapMinor,
            slippageMinor,
            feeMinor,
            partial,
            levelsConsumed,
        };
    }
}
exports.FillSimulator = FillSimulator;
//# sourceMappingURL=fill-simulator.js.map