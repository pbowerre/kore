import { PrismaService } from '../prisma/prisma.service';
import { Agent, AgentRiskConfig, TradeProposal } from '@prisma/client';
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
export declare class RiskService {
    private prisma;
    constructor(prisma: PrismaService);
    evaluateProposal(proposal: TradeProposal, agent: Agent & {
        riskConfig: AgentRiskConfig | null;
        currentDrawdownPct?: number;
    }): Promise<RiskEvaluationResult>;
}
