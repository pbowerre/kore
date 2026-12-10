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
const hardened_fetch_1 = require("../common/hardened-fetch");
const circuit_breaker_1 = require("../common/circuit-breaker");
let MarketsService = MarketsService_1 = class MarketsService {
    prisma;
    logger = new common_1.Logger(MarketsService_1.name);
    lastLoggedColdStartMs = 0;
    coldStartCooldownMs = 60_000;
    constructor(prisma) {
        this.prisma = prisma;
    }
    logColdStartBreakerOpen() {
        const now = Date.now();
        if (now - this.lastLoggedColdStartMs >= this.coldStartCooldownMs) {
            this.logger.warn('UPSTREAM_UNAVAILABLE');
            this.lastLoggedColdStartMs = now;
        }
    }
    async findAll() {
        const count = await this.prisma.market.count();
        if (count === 0) {
            if (circuit_breaker_1.defaultHostCircuitBreaker.isHostOpen('gamma-api.polymarket.com')) {
                this.logColdStartBreakerOpen();
            }
            else {
                try {
                    await this.syncLivePolymarketMarkets();
                }
                catch (err) {
                    if (err instanceof hardened_fetch_1.CircuitBreakerOpenError ||
                        err.name === 'CircuitBreakerOpenError' ||
                        (err instanceof common_1.HttpException && err.getStatus() === common_1.HttpStatus.SERVICE_UNAVAILABLE)) {
                        this.logColdStartBreakerOpen();
                    }
                    else {
                        throw err;
                    }
                }
            }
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
            this.logger.log('Fetching live crypto & active prediction markets from Polymarket Gamma API...');
            const [cryptoRes, generalRes] = await Promise.allSettled([
                (0, hardened_fetch_1.hardenedFetch)('https://gamma-api.polymarket.com/markets?limit=25&active=true&closed=false&tag_slug=crypto&order=volume24hr&ascending=false', undefined, { host: 'gamma-api.polymarket.com' }),
                (0, hardened_fetch_1.hardenedFetch)('https://gamma-api.polymarket.com/markets?limit=25&active=true&closed=false&order=volume24hr&ascending=false', undefined, { host: 'gamma-api.polymarket.com' }),
            ]);
            const merged = [];
            const seenQuestions = new Set();
            const appendFromResponse = async (settled, isCryptoTag) => {
                if (settled.status !== 'fulfilled' || !settled.value.ok)
                    return;
                const json = await settled.value.json().catch(() => []);
                if (!Array.isArray(json))
                    return;
                for (const item of json) {
                    if (!item?.question || seenQuestions.has(item.question))
                        continue;
                    seenQuestions.add(item.question);
                    merged.push({ item, isCryptoTag });
                }
            };
            await appendFromResponse(cryptoRes, true);
            await appendFromResponse(generalRes, false);
            if (merged.length === 0) {
                return { count: 0, message: 'No active markets returned by Polymarket' };
            }
            let count = 0;
            for (const { item, isCryptoTag } of merged) {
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
                let tokens = [];
                if (Array.isArray(item.clobTokenIds)) {
                    tokens = item.clobTokenIds;
                }
                else if (typeof item.clobTokenIds === 'string') {
                    try {
                        tokens = JSON.parse(item.clobTokenIds);
                    }
                    catch {
                        tokens = [];
                    }
                }
                const yesTokenId = typeof tokens[0] === 'string' && tokens[0].trim().length > 0 ? tokens[0].trim() : undefined;
                const noTokenId = typeof tokens[1] === 'string' && tokens[1].trim().length > 0 ? tokens[1].trim() : undefined;
                if (!yesTokenId || !noTokenId) {
                    this.logger.warn(`Rejected market "${item.question}" at ingestion: missing yesTokenId or noTokenId`);
                    continue;
                }
                const looksCrypto = isCryptoTag ||
                    /\b(bitcoin|btc|ethereum|eth|solana|sol|crypto|xrp|doge|bnb|ada|avax|sui|ton|token|defi)\b/i.test(item.question);
                const category = looksCrypto
                    ? 'Crypto'
                    : item.events?.[0]?.category || item.groupItemTitle || 'Macro';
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
                            category,
                            endDate,
                            yesPriceMillis: (0, money_1.toMillis)(yesPrice),
                            noPriceMillis: (0, money_1.toMillis)(noPrice),
                            volumeUsd: (0, money_1.toUsd)(volume),
                            liquidityUsd: (0, money_1.toUsd)(liquidity),
                            yesTokenId,
                            noTokenId,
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
                            yesPriceMillis: (0, money_1.toMillis)(yesPrice),
                            noPriceMillis: (0, money_1.toMillis)(noPrice),
                            volumeUsd: (0, money_1.toUsd)(volume),
                            liquidityUsd: (0, money_1.toUsd)(liquidity),
                            yesTokenId,
                            noTokenId,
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
            if (err instanceof hardened_fetch_1.CircuitBreakerOpenError || err.name === 'CircuitBreakerOpenError') {
                throw new common_1.HttpException('UPSTREAM_UNAVAILABLE', common_1.HttpStatus.SERVICE_UNAVAILABLE);
            }
            this.logger.error(`Polymarket sync error: ${err.message}`);
            return { count: 0, error: err.message };
        }
    }
    async sync() {
        return this.syncLivePolymarketMarkets();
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