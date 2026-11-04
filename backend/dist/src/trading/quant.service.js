"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuantService = void 0;
const common_1 = require("@nestjs/common");
let QuantService = class QuantService {
    computeEdge(modelProbability, snapshot, action) {
        let marketPriceProb = 0.5;
        if (action === 'BUY_YES' || action === 'SELL_YES') {
            if (snapshot.asks && snapshot.asks.length > 0) {
                marketPriceProb = Math.min(...snapshot.asks.map((a) => a.priceMinor)) / 100;
            }
            else if (snapshot.bids && snapshot.bids.length > 0) {
                marketPriceProb = Math.max(...snapshot.bids.map((b) => b.priceMinor)) / 100;
            }
        }
        else {
            if (snapshot.asks && snapshot.asks.length > 0) {
                marketPriceProb = 1.0 - Math.min(...snapshot.asks.map((a) => a.priceMinor)) / 100;
            }
            else if (snapshot.bids && snapshot.bids.length > 0) {
                marketPriceProb = 1.0 - Math.max(...snapshot.bids.map((b) => b.priceMinor)) / 100;
            }
        }
        return Math.round(Math.abs(modelProbability - marketPriceProb) * 10000) / 100;
    }
};
exports.QuantService = QuantService;
exports.QuantService = QuantService = __decorate([
    (0, common_1.Injectable)()
], QuantService);
//# sourceMappingURL=quant.service.js.map