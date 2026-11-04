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
exports.AgentsService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const money_1 = require("../common/money");
let AgentsService = class AgentsService {
    constructor(prisma) {
        this.prisma = prisma;
    }
    async create(createAgentDto, userId) {
        const { name, slug, description, role = 'TRADING', specialty = 'ARBITRAGE', marketCategories = ['Crypto'], minProbabilityEdge = 15, minConfidence = 70, liquidityPreference = 'High', maxPositionSize = 100, maxDailyLoss = 200, maxDrawdown = 15, maxOpenPositions = 5, } = createAgentDto;
        const safeSlug = slug || (name ? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : `agent-${Date.now()}`);
        return this.prisma.agent.create({
            data: {
                name,
                slug: safeSlug,
                description: description || '',
                ownerId: userId || undefined,
                role,
                specialty,
                status: 'ACTIVE',
                isSystemAgent: false,
                winRate: 65.0,
                strategy: {
                    create: {
                        marketCategories: Array.isArray(marketCategories) ? marketCategories : [marketCategories],
                        minProbabilityEdge: Number(minProbabilityEdge) || 12,
                        minConfidence: Number(minConfidence) || 75,
                        liquidityPreference: String(liquidityPreference) || 'High',
                    },
                },
                riskConfig: {
                    create: {
                        maxPositionSizeMinor: (0, money_1.toMinor)(Number(maxPositionSize) || 100),
                        maxDailyLossMinor: (0, money_1.toMinor)(Number(maxDailyLoss) || 200),
                        maxDrawdown: Number(maxDrawdown) || 15,
                        maxOpenPositions: Number(maxOpenPositions) || 5,
                    },
                },
            },
            include: {
                strategy: true,
                riskConfig: true,
            },
        });
    }
    async findAll(role) {
        const where = {};
        if (role && role !== 'ALL') {
            where.role = role;
        }
        return this.prisma.agent.findMany({
            where,
            include: {
                strategy: true,
                riskConfig: true,
            },
            orderBy: { createdAt: 'asc' },
        });
    }
    async findOne(id) {
        const agent = await this.prisma.agent.findUnique({
            where: { id },
            include: {
                strategy: true,
                riskConfig: true,
            },
        });
        if (!agent) {
            throw new common_1.NotFoundException(`Agent with ID ${id} not found`);
        }
        return agent;
    }
    async updateStatus(id, status) {
        return this.prisma.agent.update({
            where: { id },
            data: { status },
        });
    }
    async getReasoningFeed(id) {
        return this.prisma.reasoningEvent.findMany({
            where: { agentId: id },
            orderBy: { createdAt: 'desc' },
            take: 50,
            include: {
                agent: { select: { name: true, slug: true, role: true, specialty: true } },
            },
        });
    }
    async getGlobalReasoningFeed() {
        return this.prisma.reasoningEvent.findMany({
            orderBy: { createdAt: 'desc' },
            take: 100,
            include: {
                agent: { select: { name: true, slug: true, role: true, specialty: true } },
            },
        });
    }
};
exports.AgentsService = AgentsService;
exports.AgentsService = AgentsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AgentsService);
//# sourceMappingURL=agents.service.js.map