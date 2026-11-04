import { AgentEngineService } from './agent-engine.service';
export declare class AgentEngineController {
    private readonly agentEngineService;
    constructor(agentEngineService: AgentEngineService);
    simulate(id: string, userId?: string): Promise<{
        success: boolean;
        message: string;
    }>;
    deploy(id: string, body: {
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
    runAllCycles(): Promise<{
        success: boolean;
        message: string;
    }>;
    getSystemSummary(): Promise<{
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
}
