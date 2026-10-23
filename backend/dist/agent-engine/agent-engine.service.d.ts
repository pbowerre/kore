import { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RiskService } from '../risk/risk.service';
import { AgentsService } from '../agents/agents.service';
import { MarketsService } from '../markets/markets.service';
export declare class AgentEngineService implements OnModuleInit, OnModuleDestroy {
    private prisma;
    private riskService;
    private agentsService;
    private marketsService;
    private readonly logger;
    private backgroundTimeout;
    private isCycleRunning;
    private reasoningCache;
    constructor(prisma: PrismaService, riskService: RiskService, agentsService: AgentsService, marketsService: MarketsService);
    onModuleInit(): Promise<void>;
    onModuleDestroy(): void;
    private startBackgroundTradingLoop;
    private scheduleNextCycle;
    private withRetry;
    seedMarketsAndAgentsIfEmpty(): Promise<void>;
    runAllActiveCycles(): Promise<void>;
    runAgentCycle(agentId: string, userId?: string, customSize?: number): Promise<{
        success: boolean;
        role: string;
    } | {
        success: boolean;
        role?: undefined;
    } | undefined>;
    getPositions(userId?: string): Promise<({
        agent: {
            role: string;
            name: string;
            slug: string;
            specialty: string;
        };
    } & {
        id: string;
        agentId: string;
        marketId: string;
        userId: string | null;
        outcome: string;
        size: number;
        averageEntryPrice: number;
        currentPrice: number;
        unrealizedPnL: number;
        realizedPnL: number;
        status: string;
        createdAt: Date;
        updatedAt: Date;
    })[]>;
    getTrades(userId?: string): Promise<({
        agent: {
            role: string;
            name: string;
            slug: string;
            specialty: string;
        };
    } & {
        id: string;
        agentId: string;
        marketId: string;
        userId: string | null;
        size: number;
        status: string;
        createdAt: Date;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        action: string;
        price: number;
        pnl: number | null;
    })[]>;
    getPlatformSummary(): Promise<{
        totalAgents: number;
        activeTradingAgents: number;
        systemAnalysts: number;
        totalTrades: number;
        openPositions: number;
        systemStatus: string;
        platformHealthScore: number;
        avgWinRate: number;
        detectedArbitrageSpreads24h: number;
    }>;
    deployAgent(agentId: string, data: {
        userId?: string;
        allocatedCapital: number;
        maxPositionSize?: number;
        executionMode?: 'PAPER' | 'LIVE';
    }): Promise<{
        success: boolean;
        message: string;
        cycleResult: {
            success: boolean;
            role: string;
        } | {
            success: boolean;
            role?: undefined;
        } | undefined;
    }>;
    generateAgentReasoningWithLLM(agentName: string, specialty: string, marketTitle: string, yesPrice: number, action: string, edge: number): Promise<string>;
}
