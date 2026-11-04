"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var MarketsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.MarketsService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const money_1 = require("../common/money");
let MarketsService = MarketsService_1 = class MarketsService {
    constructor(prisma) {
        this.prisma = prisma;
        this.logger = new common_1.Logger(MarketsService_1.name);
    }
    async findAll() {
        const count = await this.prisma.market.count();
        if (count === 0) {
            await this.syncLivePolymarketMarkets();
        }
        return this.prisma.market.findMany({
            orderBy: { volumeUsd: 'desc' },
        });
    }
    async findOne(id) {
        const market = await this.prisma.market.findUnique({
            where: { id },
            include: { snapshots: { take: 10, orderBy: { timestamp: 'desc' } } },
        });
        if (!market) {
            throw new common_1.NotFoundException(`Market with ID ${id} not found`);
        }
        return market;
    }
    async syncLivePolymarketMarkets() {
        try {
            this.logger.log('Fetching live prediction markets from Polymarket Gamma API...');
            const response = await fetch('https://gamma-api.polymarket.com/markets?limit=15&active=true&closed=false');
            if (!response.ok) {
                throw new Error(`Polymarket API returned status ${response.status}`);
            }
            const data = await response.json();
            if (!Array.isArray(data) || data.length === 0) {
                return { count: 0, message: 'No active markets returned by Polymarket' };
            }
            let count = 0;
            for (const item of data) {
                if (!item.question)
                    continue;
                let yesPrice = 0.5;
                let noPrice = 0.5;
                try {
                    if (typeof item.outcomePrices === 'string') {
                        const parsed = JSON.parse(item.outcomePrices);
                        yesPrice = parseFloat(parsed[0]) || 0.5;
                        noPrice = parseFloat(parsed[1]) || +(1 - yesPrice).toFixed(4);
                    }
                    else if (Array.isArray(item.outcomePrices)) {
                        yesPrice = parseFloat(item.outcomePrices[0]) || 0.5;
                        noPrice = parseFloat(item.outcomePrices[1]) || +(1 - yesPrice).toFixed(4);
                    }
                }
                catch {
                    yesPrice = 0.5;
                    noPrice = 0.5;
                }
                const category = item.events?.[0]?.category || item.groupItemTitle || 'Macro';
                const volume = parseFloat(item.volume) || parseFloat(item.volumeNum) || 0;
                const liquidity = parseFloat(item.liquidity) || parseFloat(item.liquidityNum) || 0;
                const title = item.question;
                const description = item.description || item.question;
                const endDate = item.endDate ? new Date(item.endDate) : undefined;
                const existing = await this.prisma.market.findFirst({
                    where: { title },
                });
                if (existing) {
                    await this.prisma.market.update({
                        where: { id: existing.id },
                        data: {
                            yesPriceMinor: (0, money_1.toMinor)(yesPrice),
                            noPriceMinor: (0, money_1.toMinor)(noPrice),
                            volumeUsd: (0, money_1.toUsd)(volume),
                            liquidityUsd: (0, money_1.toUsd)(liquidity),
                            status: item.active ? 'ACTIVE' : 'RESOLVED',
                            source: 'Polymarket Live',
                        },
                    });
                }
                else {
                    await this.prisma.market.create({
                        data: {
                            title,
                            description,
                            category,
                            status: 'ACTIVE',
                            yesPriceMinor: (0, money_1.toMinor)(yesPrice),
                            noPriceMinor: (0, money_1.toMinor)(noPrice),
                            volumeUsd: (0, money_1.toUsd)(volume),
                            liquidityUsd: (0, money_1.toUsd)(liquidity),
                            endDate,
                            source: 'Polymarket Live',
                        },
                    });
                }
                count++;
            }
            this.logger.log(`Successfully synced ${count} live markets from Polymarket.`);
            return { count, message: `Synced ${count} live markets from Polymarket Gamma API` };
        }
        catch (err) {
            this.logger.error(`Polymarket sync error: ${err.message}`);
            return { count: 0, error: err.message };
        }
    }
    async seedMockMarkets() {
        return this.syncLivePolymarketMarkets();
    }
};
exports.MarketsService = MarketsService;
exports.MarketsService = MarketsService = MarketsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], MarketsService);
//# sourceMappingURL=markets.service.js.map