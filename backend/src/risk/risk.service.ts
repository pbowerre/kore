import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Agent, AgentRiskConfig, TradeProposal } from '@prisma/client';
import { fromMinor } from '../common/money';

export interface RiskCheck {
  rule: string;
  passed: boolean;
  message: string;
}

export interface RiskEvaluationResult {
  approved: boolean;
  reasons: string[];
  checks: RiskCheck[];
}

@Injectable()
export class RiskService {
  constructor(private prisma: PrismaService) {}

  async evaluateProposal(
    proposal: TradeProposal, 
    agent: Agent & { riskConfig: AgentRiskConfig | null }
  ): Promise<RiskEvaluationResult> {
    const checks: RiskCheck[] = [];
    let approved = true;
    const reasons: string[] = [];

    // 1. Agent Status Check
    if (agent.status !== 'ACTIVE' && agent.status !== 'PAPER_TRADING') {
      checks.push({ rule: 'AGENT_STATUS', passed: false, message: `Agent is not active (Status: ${agent.status})` });
      approved = false;
      reasons.push('Agent is paused or stopped');
    } else {
      checks.push({ rule: 'AGENT_STATUS', passed: true, message: 'Agent is active' });
    }

    if (!agent.riskConfig) {
      return { approved: false, reasons: ['Missing risk configuration'], checks };
    }

    // 2. Maximum Position Size
    if (proposal.suggestedSizeMinor > agent.riskConfig.maxPositionSizeMinor) {
      checks.push({
        rule: 'POSITION_LIMIT',
        passed: false,
        message: `Suggested size $${fromMinor(proposal.suggestedSizeMinor)} exceeds limit $${fromMinor(agent.riskConfig.maxPositionSizeMinor)}`,
      });
      approved = false;
      reasons.push('Position limit exceeded');
    } else {
      checks.push({ rule: 'POSITION_LIMIT', passed: true, message: 'Position size within limits' });
    }

    // 3. Maximum Open Positions
    const openPositionsCount = await this.prisma.position.count({
      where: { agentId: agent.id, status: 'OPEN' }
    });
    
    if (openPositionsCount >= agent.riskConfig.maxOpenPositions) {
      checks.push({ rule: 'MAX_POSITIONS', passed: false, message: `Agent already has ${openPositionsCount} open positions` });
      approved = false;
      reasons.push('Max open positions reached');
    } else {
      checks.push({ rule: 'MAX_POSITIONS', passed: true, message: 'Open positions within limits' });
    }

    return { approved, reasons, checks };
  }
}
