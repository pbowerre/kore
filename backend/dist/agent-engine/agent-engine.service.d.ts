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
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        id: string;
        status: string;
        createdAt: Date;
        updatedAt: Date;
        agentId: string;
        marketId: string;
        userId: string | null;
        size: number;
        sizeMinor: number | null;
        outcome: string;
        averageEntryPrice: number;
        averageEntryPriceMinor: number | null;
        currentPrice: number;
        currentPriceMinor: number | null;
        unrealizedPnL: number;
        unrealizedPnLMinor: number | null;
        realizedPnL: number;
        realizedPnLMinor: number | null;
    })[]>;
    getTrades(userId?: string): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        id: string;
        status: string;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        agentId: string;
        marketId: string;
        action: string;
        userId: string | null;
        size: number;
        sizeMinor: number | null;
        price: number;
        priceMinor: number | null;
        pnl: number | null;
        pnlMinor: number | null;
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
