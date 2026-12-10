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
exports.RiskService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const money_1 = require("../common/money");
const tiers_1 = require("../config/tiers");
let RiskService = class RiskService {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    clampToTierMaxPosition(configuredMinor, plan) {
        const tier = (0, tiers_1.getTierLimits)(plan);
        return Math.min(configuredMinor, tier.maxPositionMinor);
    }
    async evaluateProposal(proposal, agent, userId) {
        const checks = [];
        const reasons = [];
        if (agent.status !== 'ACTIVE' && agent.status !== 'PAPER_TRADING') {
            checks.push({ rule: 'agentStatus', passed: false, message: `Agent is not active (Status: ${agent.status})` });
            return {
                approved: false,
                failureCode: 'RISK_POSITION_LIMIT',
                failureRule: 'agentStatus',
                reasons: ['Agent is paused or stopped'],
                checks,
            };
        }
        if (!agent.riskConfig) {
            return {
                approved: false,
                failureCode: 'RISK_POSITION_LIMIT',
                failureRule: 'missingRiskConfig',
                reasons: ['Missing risk configuration'],
                checks,
            };
        }
        const currentDrawdown = agent.currentDrawdownPct ?? 0;
        if (agent.riskConfig.maxDrawdown && currentDrawdown >= agent.riskConfig.maxDrawdown) {
            checks.push({
                rule: 'maxDrawdown',
                passed: false,
                message: `Current drawdown ${currentDrawdown}% exceeds limit ${agent.riskConfig.maxDrawdown}%`,
            });
            return {
                approved: false,
                failureCode: 'RISK_DRAWDOWN',
                failureRule: 'maxDrawdown',
                reasons: ['Max drawdown limit exceeded'],
                checks,
            };
        }
        let ownerPlan = agent.owner?.plan;
        const planUserId = userId || agent.ownerId;
        if (!ownerPlan && planUserId) {
            const owner = await this.prisma.user.findUnique({
                where: { id: planUserId },
                select: { plan: true },
            });
            ownerPlan = owner?.plan;
        }
        const tier = (0, tiers_1.getTierLimits)(ownerPlan);
        const effectiveLimitMinor = Math.min(agent.riskConfig.maxPositionSizeMinor, tier.maxPositionMinor);
        if (proposal.suggestedSizeMinor > effectiveLimitMinor) {
            checks.push({
                rule: 'maxPositionSizeMinor',
                passed: false,
                message: `Suggested size $${(0, money_1.fromMinor)(proposal.suggestedSizeMinor)} exceeds effective limit $${(0, money_1.fromMinor)(effectiveLimitMinor)} (tier cap $${(0, money_1.fromMinor)(tier.maxPositionMinor)})`,
            });
            return {
                approved: false,
                failureCode: 'RISK_POSITION_LIMIT',
                failureRule: 'maxPositionSizeMinor',
                reasons: ['Position limit exceeded (hard cap from owner tier)'],
                checks,
            };
        }
        const openPositionsCount = await this.prisma.position.count({
            where: {
                agentId: agent.id,
                status: 'OPEN',
                ...(userId ? { userId } : {}),
            },
        });
        if (openPositionsCount >= agent.riskConfig.maxOpenPositions) {
            checks.push({
                rule: 'maxOpenPositions',
                passed: false,
                message: `Agent already has ${openPositionsCount} open positions (limit: ${agent.riskConfig.maxOpenPositions})`,
            });
            return {
                approved: false,
                failureCode: 'RISK_OPEN_LIMIT',
                failureRule: 'maxOpenPositions',
                reasons: ['Max open positions reached'],
                checks,
            };
        }
        return { approved: true, reasons: [], checks };
    }
};
exports.RiskService = RiskService;
exports.RiskService = RiskService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], RiskService);
//# sourceMappingURL=risk.service.js.map