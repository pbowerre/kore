import { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RiskService } from '../risk/risk.service';
import { AgentsService } from '../agents/agents.service';
import { MarketsService } from '../markets/markets.service';
import { QuantService } from '../trading/quant.service';
import { LedgerService } from '../ledger/ledger.service';
import { BookSnapshotInput, FillResult } from '../trading/fill-simulator';
export declare class AgentEngineService implements OnModuleInit, OnModuleDestroy {
    private prisma;
    private riskService;
    private agentsService;
    private marketsService;
    private quantService?;
    private ledgerService?;
    private readonly logger;
    private backgroundTimeout;
    private isCycleRunning;
    private reasoningCache;
    constructor(prisma: PrismaService, riskService: RiskService, agentsService: AgentsService, marketsService: MarketsService, quantService?: QuantService | undefined, ledgerService?: LedgerService | undefined);
    onModuleInit(): Promise<void>;
    onModuleDestroy(): void;
    private startBackgroundTradingLoop;
    private scheduleNextCycle;
    private withRetry;
    seedMarketsAndAgentsIfEmpty(): Promise<void>;
    runAllActiveCycles(): Promise<void>;
    captureAndPersistBookSnapshot(marketId: string, options?: {
        bids?: Array<{
            priceMinor: number;
            sizeMinor: number;
        }>;
        asks?: Array<{
            priceMinor: number;
            sizeMinor: number;
        }>;
        staleAfterMs?: number;
        capturedAt?: Date;
    }): Promise<{
        bids: {
            id: string;
            qtyMilli: number;
            sizeMinor: number;
            priceMinor: number;
            side: string;
            snapshotAskId: string | null;
            snapshotBidId: string | null;
        }[];
        asks: {
            id: string;
            qtyMilli: number;
            sizeMinor: number;
            priceMinor: number;
            side: string;
            snapshotAskId: string | null;
            snapshotBidId: string | null;
        }[];
    } & {
        id: string;
        marketId: string;
        side: string | null;
        staleAfterMs: number;
        checksum: string | null;
        capturedAt: Date;
    }>;
    runAgentCycle(agentId: string, userId?: string, customSize?: number, options?: {
        proposalOverride?: {
            marketId?: string;
            action?: 'BUY_YES' | 'BUY_NO';
            estimatedProbability?: number;
            confidence?: number;
            suggestedSizeMinor?: number;
            snapshotInput?: BookSnapshotInput;
        };
        now?: Date | number;
    }): Promise<{
        success: boolean;
        role: string;
    } | {
        success: boolean;
        role?: undefined;
    } | undefined>;
    closePosition(positionId: string, options?: {
        now?: Date | number;
        snapshot?: BookSnapshotInput;
        feeBps?: number;
    }): Promise<{
        success: boolean;
        closedPosition: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            userId: string | null;
            status: string;
            agentId: string;
            marketId: string;
            outcome: string;
            qtyMilli: number;
            costMinor: number;
            size: number;
            sizeMinor: number;
            averageEntryPrice: number;
            averageEntryPriceMinor: number;
            currentPrice: number;
            currentPriceMinor: number;
            unrealizedPnL: number;
            unrealizedPnLMinor: number;
            realizedPnL: number;
            realizedPnLMinor: number;
        };
        fillResult: FillResult;
        proceedsMinor: number;
        feeMinor: number;
        costBasisMinor: number;
        realizedPnLMinor: number;
    }>;
    markToMarket(positionId: string, currentBestBidMinor: number): Promise<{
        position: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            userId: string | null;
            status: string;
            agentId: string;
            marketId: string;
            outcome: string;
            qtyMilli: number;
            costMinor: number;
            size: number;
            sizeMinor: number;
            averageEntryPrice: number;
            averageEntryPriceMinor: number;
            currentPrice: number;
            currentPriceMinor: number;
            unrealizedPnL: number;
            unrealizedPnLMinor: number;
            realizedPnL: number;
            realizedPnLMinor: number;
        };
        unrealizedPnLMinor: number;
        currentBestBidMinor: number;
    }>;
    getPositions(userId?: string): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string | null;
        status: string;
        agentId: string;
        marketId: string;
        outcome: string;
        qtyMilli: number;
        costMinor: number;
        size: number;
        sizeMinor: number;
        averageEntryPrice: number;
        averageEntryPriceMinor: number;
        currentPrice: number;
        currentPriceMinor: number;
        unrealizedPnL: number;
        unrealizedPnLMinor: number;
        realizedPnL: number;
        realizedPnLMinor: number;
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
        createdAt: Date;
        userId: string | null;
        status: string;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        agentId: string;
        marketId: string;
        size: number;
        sizeMinor: number;
        action: string;
        filledNotionalMinor: number;
        price: number;
        priceMinor: number;
        pnl: number | null;
        pnlMinor: number | null;
        filledQtyMilli: number | null;
        fillVwapMinor: number | null;
        feeMinor: number | null;
        slippageMinor: number | null;
        partial: boolean;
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
