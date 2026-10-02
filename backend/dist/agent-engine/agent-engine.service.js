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
var AgentEngineService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentEngineService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const risk_service_1 = require("../risk/risk.service");
const agents_service_1 = require("../agents/agents.service");
let AgentEngineService = AgentEngineService_1 = class AgentEngineService {
    constructor(prisma, riskService, agentsService) {
        this.prisma = prisma;
        this.riskService = riskService;
        this.agentsService = agentsService;
        this.logger = new common_1.Logger(AgentEngineService_1.name);
    }
    async mockAIReasoning(agent, market) {
        const agentEstimate = market.yesPrice + (Math.random() * 0.1 - 0.05);
        const edge = Math.abs(agentEstimate - market.yesPrice) * 100;
        let decision = 'NO_TRADE';
        let reasoning = 'Insufficient edge.';
        if (edge >= (agent.strategy?.minProbabilityEdge || 0)) {
            decision = agentEstimate > market.yesPrice ? 'BUY_YES' : 'BUY_NO';
            reasoning = `Market pricing appears ${decision === 'BUY_YES' ? 'lower' : 'higher'} than the agent's estimated probability based on signals.`;
        }
        return {
            decision,
            estimatedProbability: agentEstimate,
            marketProbability: market.yesPrice,
            edge,
            confidence: 80 + Math.random() * 15,
            suggestedSize: (agent.riskConfig?.maxPositionSize || 50) * 0.8,
            reasoning
        };
    }
    async runAgentCycle(agentId) {
        const agent = await this.agentsService.findOne(agentId);
        await this.prisma.reasoningEvent.create({
            data: { agentId, type: 'MARKET_SCANNED', message: `Scanning markets for ${agent.name}` }
        });
        const markets = await this.prisma.market.findMany({ where: { status: 'ACTIVE' }, take: 3 });
        for (const market of markets) {
            const aiResponse = await this.mockAIReasoning(agent, market);
            if (aiResponse.decision === 'NO_TRADE') {
                await this.prisma.reasoningEvent.create({
                    data: {
                        agentId,
                        marketId: market.id,
                        type: 'NO_TRADE',
                        message: `Market: ${market.title}. Reason: ${aiResponse.reasoning}`,
                        metadata: aiResponse
                    }
                });
                continue;
            }
            const proposal = await this.prisma.tradeProposal.create({
                data: {
                    agentId,
                    marketId: market.id,
                    action: aiResponse.decision,
                    estimatedProbability: aiResponse.estimatedProbability,
                    marketProbability: aiResponse.marketProbability,
                    edge: aiResponse.edge,
                    confidence: aiResponse.confidence,
                    suggestedSize: aiResponse.suggestedSize,
                    reasoning: aiResponse.reasoning,
                }
            });
            await this.prisma.reasoningEvent.create({
                data: { agentId, marketId: market.id, type: 'TRADE_PROPOSED', message: `Proposed ${aiResponse.decision} for ${market.title}` }
            });
            const riskResult = await this.riskService.evaluateProposal(proposal, agent);
            await this.prisma.reasoningEvent.create({
                data: { agentId, marketId: market.id, type: 'RISK_CHECK', message: `Risk checks: ${riskResult.approved ? 'PASSED' : 'FAILED'}`, metadata: riskResult }
            });
            if (!riskResult.approved) {
                await this.prisma.tradeProposal.update({
                    where: { id: proposal.id },
                    data: { status: 'REJECTED' }
                });
                continue;
            }
            await this.prisma.tradeProposal.update({
                where: { id: proposal.id },
                data: { status: 'APPROVED' }
            });
            await this.prisma.trade.create({
                data: {
                    agentId,
                    marketId: market.id,
                    action: aiResponse.decision,
                    size: aiResponse.suggestedSize,
                    price: market.yesPrice,
                    status: 'EXECUTED',
                    executionMode: agent.executionMode
                }
            });
            await this.prisma.reasoningEvent.create({
                data: { agentId, marketId: market.id, type: 'TRADE_EXECUTED', message: `Executed ${aiResponse.decision} for ${aiResponse.suggestedSize}` }
            });
        }
    }
};
exports.AgentEngineService = AgentEngineService;
exports.AgentEngineService = AgentEngineService = AgentEngineService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        risk_service_1.RiskService,
        agents_service_1.AgentsService])
], AgentEngineService);
//# sourceMappingURL=agent-engine.service.js.map