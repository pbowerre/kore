import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Agent, AgentRiskConfig, TradeProposal } from '@prisma/client';
import { fromMinor } from '../common/money';
import { getTierLimits } from '../config/tiers';

export interface RiskCheck {
  rule: string;
  passed: boolean;
  message: string;
}

export interface RiskEvaluationResult {
  approved: boolean;
  failureCode?: string;
  failureRule?: string;
  reasons: string[];
  checks: RiskCheck[];
}

@Injectable()
export class RiskService {
  constructor(private prisma: PrismaService) {}

  clampToTierMaxPosition(configuredMinor: number, plan?: string | null): number {
    const tier = getTierLimits(plan);
    return Math.min(configuredMinor, tier.maxPositionMinor);
  }

  async evaluateProposal(
    proposal: TradeProposal,
    agent: Agent & { riskConfig: AgentRiskConfig | null; currentDrawdownPct?: number; owner?: { plan?: string } | null },
    userId?: string,
  ): Promise<RiskEvaluationResult> {
    const checks: RiskCheck[] = [];
    const reasons: string[] = [];

    // 1. Agent Status Check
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

    // 2. Maximum Drawdown Check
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

    // 3. Maximum Position Size — hard cap from owner's (or executing user's) tier
    let ownerPlan = agent.owner?.plan;
    const planUserId = userId || agent.ownerId;
    if (!ownerPlan && planUserId) {
      const owner = await this.prisma.user.findUnique({
        where: { id: planUserId },
        select: { plan: true },
      });
      ownerPlan = owner?.plan;
    }
    const tier = getTierLimits(ownerPlan);
    const effectiveLimitMinor = Math.min(
      agent.riskConfig.maxPositionSizeMinor,
      tier.maxPositionMinor,
    );

    if (proposal.suggestedSizeMinor > effectiveLimitMinor) {
      checks.push({
        rule: 'maxPositionSizeMinor',
        passed: false,
        message: `Suggested size $${fromMinor(proposal.suggestedSizeMinor)} exceeds effective limit $${fromMinor(effectiveLimitMinor)} (tier cap $${fromMinor(tier.maxPositionMinor)})`,
      });
      return {
        approved: false,
        failureCode: 'RISK_POSITION_LIMIT',
        failureRule: 'maxPositionSizeMinor',
        reasons: ['Position limit exceeded (hard cap from owner tier)'],
        checks,
      };
    }

    // 4. Maximum Open Positions (scoped to userId when provided so shared system agents don't block across users)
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
}
