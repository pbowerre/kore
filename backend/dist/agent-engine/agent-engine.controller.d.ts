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
}
