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
var AgentsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentsService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const money_1 = require("../common/money");
const tiers_1 = require("../config/tiers");
let AgentsService = AgentsService_1 = class AgentsService {
    prisma;
    logger = new common_1.Logger(AgentsService_1.name);
    constructor(prisma) {
        this.prisma = prisma;
    }
    async create(createAgentDto, userId) {
        const specialty = createAgentDto.specialty || 'ARBITRAGE';
        let tier = tiers_1.TIERS.FREE;
        let plan = 'FREE';
        if (userId) {
            const user = await this.prisma.user.findUnique({
                where: { id: userId },
                select: { plan: true },
            });
            plan = (user?.plan || 'FREE');
            tier = (0, tiers_1.getTierLimits)(plan);
            if (tier.allowedSpecialties && !tier.allowedSpecialties.includes(specialty)) {
                throw new common_1.HttpException({ statusCode: 402, message: 'CUSTOM_AGENT_LIMIT', error: 'Payment Required' }, common_1.HttpStatus.PAYMENT_REQUIRED);
            }
            const hasCustomRisk = createAgentDto.maxDrawdown !== undefined ||
                createAgentDto.maxDailyLoss !== undefined ||
                createAgentDto.maxOpenPositions !== undefined;
            if (hasCustomRisk && !tier.advancedRisk) {
                throw new common_1.HttpException({ statusCode: 402, message: 'ADVANCED_RISK_LIMIT', error: 'Payment Required' }, common_1.HttpStatus.PAYMENT_REQUIRED);
            }
            const existingCustomAgents = await this.prisma.agent.count({
                where: {
                    ownerId: userId,
                    isPlatform: false,
                    isSystemAgent: false,
                },
            });
            if (existingCustomAgents >= tier.customAgents) {
                throw new common_1.HttpException({ statusCode: 402, message: 'CUSTOM_AGENT_LIMIT', error: 'Payment Required' }, common_1.HttpStatus.PAYMENT_REQUIRED);
            }
        }
        const { name, slug, description, role = 'TRADING', marketCategories = ['Crypto'], minProbabilityEdge = 15, minConfidence = 70, liquidityPreference = 'High', maxPositionSize = (0, money_1.fromMinor)(tier.maxPositionMinor), maxDailyLoss = 200, maxDrawdown = 15, maxOpenPositions = 5, } = createAgentDto;
        const requestedMaxPosMinor = (0, money_1.toMinor)(Number(maxPositionSize) || (0, money_1.fromMinor)(tier.maxPositionMinor));
        if (userId && requestedMaxPosMinor > tier.maxPositionMinor) {
            throw new common_1.BadRequestException({
                statusCode: 400,
                error: 'POSITION_ABOVE_TIER',
                message: `Requested maxPositionSize exceeds ${plan} tier limit of $${(0, money_1.fromMinor)(tier.maxPositionMinor)}.`,
                maxAllowedMinor: tier.maxPositionMinor,
                maxAllowedUsd: (0, money_1.fromMinor)(tier.maxPositionMinor),
            });
        }
        const effectiveMaxPosMinor = requestedMaxPosMinor;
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
                        maxPositionSizeMinor: effectiveMaxPosMinor,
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
exports.AgentsService = AgentsService = AgentsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AgentsService);
//# sourceMappingURL=agents.service.js.map