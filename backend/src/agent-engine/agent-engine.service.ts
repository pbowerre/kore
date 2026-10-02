import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RiskService } from '../risk/risk.service';
import { AgentsService } from '../agents/agents.service';

@Injectable()
export class AgentEngineService {
  private readonly logger = new Logger(AgentEngineService.name);

  constructor(
    private prisma: PrismaService,
    private riskService: RiskService,
    private agentsService: AgentsService
  ) {}

  // Mock AI Reasoning Engine output
  private async mockAIReasoning(agent: any, market: any) {
    // Determine action based on random math for mockup purposes, respecting strategy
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

  async runAgentCycle(agentId: string) {
    const agent = await this.agentsService.findOne(agentId);
    
    // Log scanning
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

      // Create trade proposal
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

      // Pass to Deterministic Risk Engine
      const riskResult = await this.riskService.evaluateProposal(proposal, agent);

      await this.prisma.reasoningEvent.create({
        data: { agentId, marketId: market.id, type: 'RISK_CHECK', message: `Risk checks: ${riskResult.approved ? 'PASSED' : 'FAILED'}`, metadata: riskResult as any }
      });

      if (!riskResult.approved) {
        await this.prisma.tradeProposal.update({
          where: { id: proposal.id },
          data: { status: 'REJECTED' }
        });
        continue;
      }

      // If approved, mock execution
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
}
