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
}
