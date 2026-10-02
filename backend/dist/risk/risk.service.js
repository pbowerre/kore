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
let RiskService = class RiskService {
    constructor(prisma) {
        this.prisma = prisma;
    }
    async evaluateProposal(proposal, agent) {
        const checks = [];
        let approved = true;
        const reasons = [];
        if (agent.status !== 'ACTIVE' && agent.status !== 'PAPER_TRADING') {
            checks.push({ rule: 'AGENT_STATUS', passed: false, message: `Agent is not active (Status: ${agent.status})` });
            approved = false;
            reasons.push('Agent is paused or stopped');
        }
        else {
            checks.push({ rule: 'AGENT_STATUS', passed: true, message: 'Agent is active' });
        }
        if (!agent.riskConfig) {
            return { approved: false, reasons: ['Missing risk configuration'], checks };
        }
        if (proposal.suggestedSize > agent.riskConfig.maxPositionSize) {
            checks.push({ rule: 'POSITION_LIMIT', passed: false, message: `Suggested size $${proposal.suggestedSize} exceeds limit $${agent.riskConfig.maxPositionSize}` });
            approved = false;
            reasons.push('Position limit exceeded');
        }
        else {
            checks.push({ rule: 'POSITION_LIMIT', passed: true, message: 'Position size within limits' });
        }
        const openPositionsCount = await this.prisma.position.count({
            where: { agentId: agent.id, status: 'OPEN' }
        });
        if (openPositionsCount >= agent.riskConfig.maxOpenPositions) {
            checks.push({ rule: 'MAX_POSITIONS', passed: false, message: `Agent already has ${openPositionsCount} open positions` });
            approved = false;
            reasons.push('Max open positions reached');
        }
        else {
            checks.push({ rule: 'MAX_POSITIONS', passed: true, message: 'Open positions within limits' });
        }
        return { approved, reasons, checks };
    }
};
exports.RiskService = RiskService;
exports.RiskService = RiskService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], RiskService);
//# sourceMappingURL=risk.service.js.map