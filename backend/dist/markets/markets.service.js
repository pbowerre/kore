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
Object.defineProperty(exports, "__esModule", { value: true });
exports.MarketsService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
let MarketsService = class MarketsService {
    constructor(prisma) {
        this.prisma = prisma;
    }
    async findAll() {
        return this.prisma.market.findMany({
            orderBy: { liquidity: 'desc' }
        });
    }
    async findOne(id) {
        const market = await this.prisma.market.findUnique({
            where: { id },
            include: { snapshots: { take: 10, orderBy: { timestamp: 'desc' } } }
        });
        if (!market) {
            throw new common_1.NotFoundException(`Market with ID ${id} not found`);
        }
        return market;
    }
    async seedMockMarkets() {
        const count = await this.prisma.market.count();
        if (count > 0)
            return { message: 'Markets already seeded' };
        await this.prisma.market.createMany({
            data: [
                {
                    title: 'BTC above $100k by December?',
                    description: 'Will Bitcoin cross $100,000 USD before Dec 31st?',
                    category: 'Crypto',
                    status: 'ACTIVE',
                    yesPrice: 0.54,
                    noPrice: 0.46,
                    volume: 2500000,
                    liquidity: 500000,
                    source: 'MockProvider'
                },
                {
                    title: 'ETH ETF Approval?',
                    description: 'Will a Spot ETH ETF be fully approved next month?',
                    category: 'Crypto',
                    status: 'ACTIVE',
                    yesPrice: 0.61,
                    noPrice: 0.39,
                    volume: 1200000,
                    liquidity: 300000,
                    source: 'MockProvider'
                },
                {
                    title: 'Federal Reserve rate cut in September?',
                    description: 'Will the Fed cut interest rates by at least 25 bps?',
                    category: 'Finance',
                    status: 'ACTIVE',
                    yesPrice: 0.85,
                    noPrice: 0.15,
                    volume: 8500000,
                    liquidity: 1500000,
                    source: 'MockProvider'
                }
            ]
        });
        return { message: 'Mock markets seeded' };
    }
};
exports.MarketsService = MarketsService;
exports.MarketsService = MarketsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], MarketsService);
//# sourceMappingURL=markets.service.js.map